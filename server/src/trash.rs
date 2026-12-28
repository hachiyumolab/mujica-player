// 削除の取り消し。消すときに、関係する行を JSON にして残し、30 日のあいだは同じ ID のまま戻せるようにする。
// 消した行は元の表から無くなるので、一覧や検索の側は、消したものを気にしなくてよい。
use axum::{extract::{Path, State}, http::StatusCode, routing::post, Router};
use rusqlite::{params, params_from_iter, types::{Value as Sql, ValueRef}, Connection, OptionalExtension, TransactionBehavior};
use serde_json::{json, Map, Value};

use crate::{api::AppState, database, error::ApiError};

type Row = Map<String, Value>;

pub fn router() -> Router<AppState> {
    Router::new().route("/api/v1/trash/{id}/restore", post(restore_deleted))
}

fn failed(e: rusqlite::Error) -> ApiError {
    ApiError::internal(format!("削除したものを読み書きできません: {e}"))
}

// 表が無ければ作る（足すだけで、今あるデータは変えない）
fn ensure(connection: &Connection) -> Result<(), ApiError> {
    connection
        .execute_batch(
            "CREATE TABLE IF NOT EXISTS trash (
                 id TEXT PRIMARY KEY NOT NULL,
                 data TEXT NOT NULL,
                 cover BLOB,
                 deleted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
             );",
        )
        .map_err(failed)
}

fn read_rows(connection: &Connection, table: &str, column: &str, id: &str) -> Result<Vec<Row>, ApiError> {
    let mut statement = connection.prepare(&format!("SELECT * FROM {table} WHERE {column} = ?1 ORDER BY rowid")).map_err(failed)?;
    let names: Vec<String> = statement.column_names().iter().map(|name| name.to_string()).collect();
    let rows = statement
        .query_map([id], |row| {
            names
                .iter()
                .enumerate()
                .map(|(i, name)| {
                    let value = match row.get_ref(i)? {
                        ValueRef::Null => Value::Null,
                        ValueRef::Integer(n) => json!(n),
                        ValueRef::Real(n) => json!(n),
                        ValueRef::Text(text) => json!(String::from_utf8_lossy(text)),
                        ValueRef::Blob(_) => return Err(rusqlite::Error::InvalidColumnType(i, name.clone(), rusqlite::types::Type::Blob)),
                    };
                    Ok((name.clone(), value))
                })
                .collect::<rusqlite::Result<Row>>()
        })
        .map_err(failed)?;
    rows.collect::<rusqlite::Result<_>>().map_err(failed)
}

fn write_row(connection: &Connection, table: &str, row: &Row) -> rusqlite::Result<usize> {
    let columns = row.keys().map(|name| format!("\"{name}\"")).collect::<Vec<_>>().join(", ");
    let marks = vec!["?"; row.len()].join(", ");
    let values = row.values().map(|value| match value {
        Value::Null => Sql::Null,
        Value::Number(n) => n.as_i64().map_or_else(|| Sql::Real(n.as_f64().unwrap_or_default()), Sql::Integer),
        Value::String(text) => Sql::Text(text.clone()),
        other => Sql::Text(other.to_string()),
    });
    connection.execute(&format!("INSERT INTO {table}({columns}) VALUES ({marks})"), params_from_iter(values))
}

// 本体の表と、ID で指している表（表の名前, 列の名前）
const PLAYLIST: (&str, &[(&str, &str)]) = ("playlists", &[("playlist_entries", "playlist_id"), ("playlist_versions", "playlist_id")]);
const TRACK: (&str, &[(&str, &str)]) = ("tracks", &[("playlist_entries", "track_id"), ("playback_history", "track_id"), ("track_lyrics", "track_id")]);

pub fn delete_playlist(connection: &mut Connection, id: &str) -> Result<bool, ApiError> {
    delete(connection, PLAYLIST, id)
}

pub fn delete_track(connection: &mut Connection, id: &str) -> Result<bool, ApiError> {
    delete(connection, TRACK, id)
}

fn delete(connection: &mut Connection, (table, children): (&str, &[(&str, &str)]), id: &str) -> Result<bool, ApiError> {
    ensure(connection)?;
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate).map_err(failed)?;
    let Some(row) = read_rows(&transaction, table, "id", id)?.pop() else { return Ok(false) };
    let cover: Option<Vec<u8>> = match row.get("cover_hash").and_then(Value::as_str) {
        Some(hash) => transaction.query_row("SELECT data FROM covers WHERE hash = ?1", [hash], |row| row.get(0)).optional().map_err(failed)?,
        None => None,
    };
    let mut data = json!({ "table": table, "row": row });
    for (child, column) in children {
        data[child] = json!(read_rows(&transaction, child, column, id)?);
    }
    transaction.execute("DELETE FROM trash WHERE deleted_at < datetime('now', '-30 days')", []).map_err(failed)?;
    transaction
        .execute("INSERT OR REPLACE INTO trash(id, data, cover) VALUES (?1, ?2, ?3)", params![id, data.to_string(), cover])
        .map_err(failed)?;
    transaction.execute(&format!("DELETE FROM {table} WHERE id = ?1"), [id]).map_err(failed)?;
    transaction.commit().map_err(failed)?;
    Ok(true)
}

pub fn restore(connection: &mut Connection, id: &str) -> Result<(), ApiError> {
    ensure(connection)?;
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate).map_err(failed)?;
    let (data, cover): (String, Option<Vec<u8>>) = transaction
        .query_row("SELECT data, cover FROM trash WHERE id = ?1", [id], |row| Ok((row.get(0)?, row.get(1)?)))
        .optional()
        .map_err(failed)?
        .ok_or_else(|| ApiError::not_found("元に戻せるものが見つかりません"))?;
    let data: Value = serde_json::from_str(&data).map_err(|e| ApiError::internal(format!("削除したものを読めません: {e}")))?;
    let rows = |name: &str| data[name].as_array().into_iter().flatten().filter_map(Value::as_object);
    let (Some(table), Some(row)) = (data["table"].as_str(), data["row"].as_object()) else {
        return Err(ApiError::internal("削除したものを読めません"));
    };
    if let (Some(cover), Some(hash)) = (cover, row.get("cover_hash").and_then(Value::as_str)) {
        transaction.execute("INSERT OR IGNORE INTO covers(hash, data) VALUES (?1, ?2)", params![hash, cover]).map_err(failed)?;
    }
    write_row(&transaction, table, row).map_err(|e| match e.sqlite_error_code() {
        // 同じファイルが、もう登録し直されている
        Some(rusqlite::ErrorCode::ConstraintViolation) => ApiError::new(StatusCode::CONFLICT, "already_exists", "同じものがすでに登録されています"),
        _ => failed(e),
    })?;
    for entry in rows("playlist_entries") {
        put_entry(&transaction, entry)?;
    }
    for name in ["playlist_versions", "playback_history", "track_lyrics"] {
        for row in rows(name) {
            write_row(&transaction, name, row).map_err(failed)?;
        }
    }
    transaction.execute("DELETE FROM trash WHERE id = ?1", [id]).map_err(failed)?;
    transaction.commit().map_err(failed)
}

// プレイリストの元の位置に曲を戻す。その後に消えた曲・プレイリストの分は飛ばし、位置がふさがっていれば間に入れる
fn put_entry(connection: &Connection, entry: &Row) -> Result<(), ApiError> {
    let (Some(playlist), Some(track), Some(position)) =
        (entry["playlist_id"].as_str(), entry["track_id"].as_str(), entry["position"].as_i64())
    else {
        return Ok(());
    };
    let exists: bool = connection
        .query_row(
            "SELECT EXISTS (SELECT 1 FROM playlists WHERE id = ?1) AND EXISTS (SELECT 1 FROM tracks WHERE id = ?2)",
            [playlist, track],
            |row| row.get(0),
        )
        .map_err(failed)?;
    if !exists {
        return Ok(());
    }
    let taken: bool = connection
        .query_row("SELECT EXISTS (SELECT 1 FROM playlist_entries WHERE playlist_id = ?1 AND position = ?2)", params![playlist, position], |row| row.get(0))
        .map_err(failed)?;
    if taken {
        // 後ろの曲を 1 つずつずらす。途中で番号が重ならないように、いったん負の番号にする
        for step in ["position = -position - 2", "position = -position - 1"] {
            let which = if step.ends_with("- 2") { "position >= ?2" } else { "position < 0 AND ?2 = ?2" };
            connection
                .execute(&format!("UPDATE playlist_entries SET {step} WHERE playlist_id = ?1 AND {which}"), params![playlist, position])
                .map_err(failed)?;
        }
    }
    write_row(connection, "playlist_entries", entry).map_err(failed)?;
    Ok(())
}

async fn restore_deleted(State(state): State<AppState>, Path(id): Path<String>) -> Result<StatusCode, ApiError> {
    let path = state.database_path.clone();
    tokio::task::spawn_blocking(move || restore(&mut database::open(&path)?, &id))
        .await
        .map_err(|e| ApiError::internal(format!("元に戻す処理が中断されました: {e}")))??;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("t.sqlite3");
        database::initialize(&path).unwrap();
        let c = database::open(&path).unwrap();
        c.execute_batch(
            "INSERT INTO covers(hash, data) VALUES ('h', x'0102');
             INSERT INTO tracks(id, source_path, duration_ms, format, file_size, cover_hash) VALUES
                 ('a', 'a.flac', 1, 'flac', 1, NULL), ('b', 'b.flac', 1, 'flac', 1, 'h'), ('c', 'c.flac', 1, 'flac', 1, NULL);
             INSERT INTO playlists(id, name, sort_order) VALUES ('p', '朝', 0), ('q', '夜', 1);
             INSERT INTO playlist_entries(playlist_id, position, track_id) VALUES ('p', 0, 'a'), ('p', 1, 'b'), ('p', 2, 'c'), ('p', 3, 'b');
             INSERT INTO playlist_versions(playlist_id, name, track_ids) VALUES ('p', '前', '[\"a\"]');
             INSERT INTO playback_history(track_id, played_at) VALUES ('b', '2026-01-01 00:00:00'), ('a', '2026-01-02 00:00:00');
             INSERT INTO track_lyrics(track_id, text) VALUES ('b', '[00:01.00]一行目');",
        )
        .unwrap();
        (dir, c)
    }

    // 表の中身を、そのまま文字にして比べる
    fn dump(c: &Connection) -> String {
        let all = |table: &str| {
            let column = if ["playback_history", "track_lyrics"].contains(&table) { "track_id" } else if table.starts_with("playlist_") { "playlist_id" } else { "id" };
            let ids: Vec<String> = c
                .prepare(&format!("SELECT DISTINCT {column} FROM {table} ORDER BY 1"))
                .unwrap()
                .query_map([], |row| row.get(0))
                .unwrap()
                .map(Result::unwrap)
                .collect();
            ids.iter().map(|id| {
                let mut rows: Vec<String> = read_rows(c, table, column, id).unwrap().iter().map(|r| json!(r).to_string()).collect();
                rows.sort();
                rows.join("\n")
            }).collect::<Vec<_>>().join("\n")
        };
        let covers: i64 = c.query_row("SELECT COUNT(*) FROM covers", [], |row| row.get(0)).unwrap();
        format!("{}|{}|{}|{}|{}|{}|{covers}", all("tracks"), all("playlists"), all("playlist_entries"), all("playlist_versions"), all("playback_history"), all("track_lyrics"))
    }

    fn order(c: &Connection) -> Vec<String> {
        c.prepare("SELECT track_id FROM playlist_entries WHERE playlist_id = 'p' ORDER BY position").unwrap()
            .query_map([], |row| row.get(0)).unwrap().map(Result::unwrap).collect()
    }

    #[test]
    fn 消したプレイリストと曲は_そのままの形で戻る() {
        let (_dir, mut c) = db();
        let before = dump(&c);
        assert!(delete_playlist(&mut c, "p").unwrap());
        assert_ne!(dump(&c), before);
        restore(&mut c, "p").unwrap();
        assert_eq!(dump(&c), before);
        assert!(delete_track(&mut c, "b").unwrap());
        assert_eq!(order(&c), ["a", "c"]);
        assert_eq!(c.query_row("SELECT COUNT(*) FROM covers", [], |row| row.get::<_, i64>(0)).unwrap(), 0);
        restore(&mut c, "b").unwrap();
        assert_eq!(dump(&c), before);
        assert_eq!(restore(&mut c, "b").unwrap_err().code(), "not_found");
        assert!(!delete_track(&mut c, "無い").unwrap());
    }

    #[test]
    fn 消したあとに変わっていても_間に入れて戻す() {
        let (_dir, mut c) = db();
        delete_track(&mut c, "b").unwrap();
        c.execute_batch("DELETE FROM playlist_entries; INSERT INTO playlist_entries(playlist_id, position, track_id) VALUES ('p', 0, 'c'), ('p', 1, 'a');").unwrap();
        restore(&mut c, "b").unwrap();
        assert_eq!(order(&c), ["c", "b", "a", "b"]);
    }

    #[test]
    fn 登録し直した曲とぶつかるときは_何も変えずに断る() {
        let (_dir, mut c) = db();
        delete_track(&mut c, "b").unwrap();
        c.execute("INSERT INTO tracks(id, source_path, duration_ms, format, file_size) VALUES ('b2', 'b.flac', 1, 'flac', 1)", []).unwrap();
        let before = dump(&c);
        assert_eq!(restore(&mut c, "b").unwrap_err().code(), "already_exists");
        assert_eq!(dump(&c), before);
    }

    #[test]
    fn 三十日を過ぎたものは消える() {
        let (_dir, mut c) = db();
        delete_track(&mut c, "a").unwrap();
        c.execute("UPDATE trash SET deleted_at = datetime('now', '-31 days')", []).unwrap();
        delete_track(&mut c, "c").unwrap();
        assert!(restore(&mut c, "a").is_err());
        assert!(restore(&mut c, "c").is_ok());
    }
}

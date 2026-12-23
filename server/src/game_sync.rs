// ゲーム（クイズ）の記録を、端末の間で合わせる（F25）。
// 記録は「どの一覧か（board。形式・難易度・アーティスト）」と「出した時刻（at）」で見分け、足し合わせるだけで消さない。
// 順位の決め方は端末側が持つので、サーバーは中身を解釈しない。
//
// 記録を消す（リセット）ときは、サーバーの記録を全部消して、「世代」の印を新しくする。
// 端末は、同期のたびに、知っている世代を一緒に送る。世代が違う端末（リセットを知らない端末）の記録は、
// 受け取らない。その端末は、返事の世代を見て、自分の記録を捨て、サーバーの状態に合わせる。
// こうしないと、ほかの端末が持っている古い記録が、リセットのあとにまたサーバーへ戻ってしまう。
use crate::{api::AppState, database, error::ApiError};
use axum::{extract::State, routing::post, Json, Router};
use uuid::Uuid;
use rusqlite::{params, Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};

const MAX_RECORDS: usize = 1000;

#[derive(Deserialize, Serialize, Debug, Clone, PartialEq)]
pub struct GameRecord {
    pub board: String,
    pub at: i64,
    pub correct: i64,
    pub answered: i64,
    pub planned: i64,
    pub total_sec: f64,
    pub cleared: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speed: Option<f64>,
}

#[derive(Deserialize, Serialize)]
pub struct GameSync {
    #[serde(default)]
    pub records: Vec<GameRecord>,
    // 端末が知っている世代。無いとき（初めて同期する端末・前のバージョンのアプリ）は、そのまま受け取る
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub epoch: Option<String>,
}

pub fn router() -> Router<AppState> {
    Router::new().route("/api/v1/sync/game", post(sync)).route("/api/v1/sync/game/reset", post(reset))
}

// 端末の記録を足して、サーバーにある記録を全部返す
async fn sync(State(state): State<AppState>, Json(request): Json<GameSync>) -> Result<Json<GameSync>, ApiError> {
    if request.records.len() > MAX_RECORDS {
        return Err(ApiError::bad_request("invalid_record", "一度に送れる記録は 1000 件までです"));
    }
    let path = state.database_path.clone();
    let records = tokio::task::spawn_blocking(move || {
        let mut connection = database::open(&path)?;
        let epoch = add_if_current(&mut connection, request.epoch.as_deref(), &request.records)?;
        Ok::<_, ApiError>((all(&connection)?, epoch))
    })
    .await
    .map_err(|e| ApiError::internal(format!("同期が中断されました: {e}")))??;
    Ok(Json(GameSync { records: records.0, epoch: Some(records.1) }))
}

// 端末の記録を受け取ってよいか。世代を知らない端末（初めて・前のバージョン）は受け取り、知っている端末は、いまの世代と同じときだけ受け取る
pub fn accepts(known: Option<&str>, current: &str) -> bool {
    known.is_none_or(|known| known == current)
}

// 記録を全部消して、世代を新しくする。ほかの端末は、次の同期で、世代が変わったことを知る
async fn reset(State(state): State<AppState>) -> Result<Json<GameSync>, ApiError> {
    let path = state.database_path.clone();
    let epoch = tokio::task::spawn_blocking(move || {
        let mut connection = database::open(&path)?;
        reset_records(&mut connection)
    })
    .await
    .map_err(|e| ApiError::internal(format!("リセットが中断されました: {e}")))??;
    Ok(Json(GameSync { records: Vec::new(), epoch: Some(epoch) }))
}

// 世代の印を入れる表。無ければ作る（表を足すだけで、今あるデータは変えない）
fn ensure_meta(connection: &Connection) -> Result<(), ApiError> {
    connection
        .execute_batch("CREATE TABLE IF NOT EXISTS game_meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);")
        .map_err(failed)
}

// いまの世代。まだ一度もリセットしていなければ "0"
pub fn current_epoch(connection: &Connection) -> Result<String, ApiError> {
    ensure_meta(connection)?;
    let found: rusqlite::Result<String> = connection.query_row("SELECT value FROM game_meta WHERE key = 'epoch'", [], |row| row.get(0));
    match found {
        Ok(epoch) => Ok(epoch),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok("0".to_string()),
        Err(e) => Err(failed(e)),
    }
}

// 記録を全部消して、新しい世代を返す。消すのと世代を変えるのは、同時に行う
pub fn reset_records(connection: &mut Connection) -> Result<String, ApiError> {
    ensure_meta(connection)?;
    let epoch = Uuid::new_v4().to_string();
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate).map_err(failed)?;
    transaction.execute("DELETE FROM game_records", []).map_err(failed)?;
    transaction
        .execute("INSERT INTO game_meta(key, value) VALUES ('epoch', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value", params![epoch])
        .map_err(failed)?;
    transaction.commit().map_err(failed)?;
    Ok(epoch)
}

fn failed(e: rusqlite::Error) -> ApiError {
    ApiError::internal(format!("ゲームの記録を読み書きできません: {e}"))
}

// 記録の形の検査
pub fn validate(records: &[GameRecord]) -> Result<(), ApiError> {
    let bad = records.iter().any(|r| {
        r.board.is_empty()
            || r.board.len() > 512
            || r.at < 0
            || r.correct < 0
            || r.answered < r.correct
            || r.planned < 0
            || !(r.total_sec.is_finite() && r.total_sec >= 0.0)
            || r.speed.is_some_and(|s| !(s.is_finite() && s >= 0.0))
    });
    if bad {
        return Err(ApiError::bad_request("invalid_record", "ゲームの記録の形が正しくありません"));
    }
    Ok(())
}

// 記録を足す。同じ記録（一覧と時刻が同じ）があれば、そのままにする（何度送っても増えない）
pub fn add(connection: &mut Connection, records: &[GameRecord]) -> Result<(), ApiError> {
    validate(records)?;
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate).map_err(failed)?;
    insert(&transaction, records)?;
    transaction.commit().map_err(failed)
}

// 端末の記録を、世代が合うときだけ足して、いまの世代を返す。世代が違う端末は、リセットを知らないので受け取らない。
// 世代を確かめるのと足すのを 1 つのトランザクションで行う（間にリセットが入って、消した記録が戻らないように）
fn add_if_current(connection: &mut Connection, known: Option<&str>, records: &[GameRecord]) -> Result<String, ApiError> {
    validate(records)?;
    ensure_meta(connection)?;
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate).map_err(failed)?;
    let epoch = current_epoch(&transaction)?;
    if accepts(known, &epoch) {
        insert(&transaction, records)?;
    }
    transaction.commit().map_err(failed)?;
    Ok(epoch)
}

// 呼び出し側のトランザクションの中で使う
pub fn insert(connection: &Connection, records: &[GameRecord]) -> Result<(), ApiError> {
    for r in records {
        connection
            .execute(
                "INSERT OR IGNORE INTO game_records(board, at, correct, answered, planned, total_sec, cleared, speed)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![r.board, r.at, r.correct, r.answered, r.planned, r.total_sec, r.cleared, r.speed],
            )
            .map_err(failed)?;
    }
    Ok(())
}

pub fn all(connection: &Connection) -> Result<Vec<GameRecord>, ApiError> {
    let mut statement = connection
        .prepare("SELECT board, at, correct, answered, planned, total_sec, cleared, speed FROM game_records ORDER BY board, at")
        .map_err(failed)?;
    let rows = statement
        .query_map([], |row| {
            Ok(GameRecord {
                board: row.get(0)?,
                at: row.get(1)?,
                correct: row.get(2)?,
                answered: row.get(3)?,
                planned: row.get(4)?,
                total_sec: row.get(5)?,
                cleared: row.get(6)?,
                speed: row.get(7)?,
            })
        })
        .map_err(failed)?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(failed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("catalog.sqlite");
        database::initialize(&path).unwrap();
        let connection = database::open(&path).unwrap();
        (dir, connection)
    }

    fn record(board: &str, at: i64, correct: i64) -> GameRecord {
        GameRecord { board: board.into(), at, correct, answered: 10, planned: 10, total_sec: 12.5, cleared: true, speed: None }
    }

    #[test]
    fn 別の端末の記録は足し合わせ_同じ記録は増えない() {
        let (_dir, mut c) = db();
        add(&mut c, &[record("a", 1, 5)]).unwrap();
        add(&mut c, &[record("a", 1, 5), record("a", 2, 7), record("b", 1, 3)]).unwrap();
        assert_eq!(all(&c).unwrap(), vec![record("a", 1, 5), record("a", 2, 7), record("b", 1, 3)]);
    }

    #[test]
    fn 世代は_リセットで変わり_消えるのは記録だけ() {
        let (_dir, mut c) = db();
        assert_eq!(current_epoch(&c).unwrap(), "0");
        add(&mut c, &[record("a", 1, 5), record("b", 2, 3)]).unwrap();
        let first = reset_records(&mut c).unwrap();
        assert!(all(&c).unwrap().is_empty());
        assert_eq!(current_epoch(&c).unwrap(), first);
        assert_ne!(first, "0");
        // もう一度リセットすると、また別の世代になる
        assert_ne!(reset_records(&mut c).unwrap(), first);
    }

    #[test]
    fn 世代を知らない端末と_同じ世代の端末の記録だけ受け取る() {
        assert!(accepts(None, "0"));
        assert!(accepts(None, "abc"));
        assert!(accepts(Some("abc"), "abc"));
        assert!(!accepts(Some("0"), "abc")); // リセットを知らない端末
        assert!(!accepts(Some("abc"), "0"));
    }

    #[test]
    fn リセットのあとは_足すのも読むのも_新しい世代で動く() {
        let (_dir, mut c) = db();
        add(&mut c, &[record("a", 1, 5)]).unwrap();
        let epoch = reset_records(&mut c).unwrap();
        add(&mut c, &[record("a", 9, 8)]).unwrap();
        assert_eq!(all(&c).unwrap(), vec![record("a", 9, 8)]);
        assert_eq!(current_epoch(&c).unwrap(), epoch);
    }

    #[test]
    fn 形がおかしい記録は_1件も書かずに断る() {
        let (_dir, mut c) = db();
        assert!(add(&mut c, &[record("a", 1, 5), record("", 2, 1)]).is_err());
        assert!(add(&mut c, &[record("a", 3, 11)]).is_err());
        assert!(all(&c).unwrap().is_empty());
    }

    #[test]
    fn 世代を確かめてから足す_違う世代の記録は書かない() {
        let (_dir, mut c) = db();
        let epoch = reset_records(&mut c).unwrap();
        assert_eq!(add_if_current(&mut c, Some("0"), &[record("a", 1, 5)]).unwrap(), epoch);
        assert!(all(&c).unwrap().is_empty(), "リセットを知らない端末の記録は書かない");
        add_if_current(&mut c, Some(&epoch), &[record("a", 2, 5)]).unwrap();
        add_if_current(&mut c, None, &[record("b", 3, 5)]).unwrap();
        assert_eq!(all(&c).unwrap(), vec![record("a", 2, 5), record("b", 3, 5)]);
        assert!(add_if_current(&mut c, Some(&epoch), &[record("", 4, 1)]).is_err(), "形がおかしい記録は断る");
    }
}

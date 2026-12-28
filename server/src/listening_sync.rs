// 端末の間で、曲の印・過去のリスト・再生の記録を合わせる。
// (種類, キー) ごとの最新の値を持つ。値が null のものは「外した」という記録。
// 端末は、自分の変更を送り、前回の続き（since）より後の変更を受け取る。
use crate::{api::AppState, backup::now_ms, database, error::ApiError};
use axum::{extract::State, routing::{get, post}, Json, Router};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

const MAX_CHANGES: usize = 1000;
const PAGE: i64 = 2000;
const KINDS: &[&str] = &["like", "dislike", "star", "order", "past", "since", "listen", "season", "rating"];
// 古いバージョンのアプリは、知らない種類の記録を「再生の記録」として取り込んでしまう。
// そこで、この種類は、受け取れると申告した端末（`accepts`）にだけ返す
const NEW_KINDS: &[&str] = &["season", "dislike", "rating"];

#[derive(Deserialize, Serialize, Debug, Clone, PartialEq)]
pub struct Record {
    pub kind: String,
    pub key: String,
    pub value: Option<Value>,
    pub at: i64, // 端末で操作した時刻（ミリ秒）。0 は、同期を始める前からあったもの
}

#[derive(Deserialize)]
pub struct SyncRequest {
    since: i64,
    #[serde(default)]
    changes: Vec<Record>,
    // この端末が受け取れる、新しい種類（NEW_KINDS）。申告のない端末には、その種類の記録を返さない
    #[serde(default)]
    accepts: Vec<String>,
}

fn dislike_record(record: &Record) -> bool {
    record.kind == "dislike" || (record.kind == "order" && record.key == "dislike")
}

// この端末に返してよい記録か（苦手の並び順も、対応した端末だけに返す）
fn visible(record: &Record, accepts: &[String]) -> bool {
    let kind = if dislike_record(record) { "dislike" } else { record.kind.as_str() };
    !NEW_KINDS.contains(&kind) || accepts.iter().any(|accepted| accepted == kind)
}

#[derive(Serialize)]
pub struct SyncResponse {
    seq: i64,
    more: bool,
    changes: Vec<Record>,
}

pub fn router() -> Router<AppState> {
    Router::new().route("/api/v1/sync/listening", post(sync)).route("/api/v1/library/marks", get(marks))
}

async fn sync(
    State(state): State<AppState>,
    Json(request): Json<SyncRequest>,
) -> Result<Json<SyncResponse>, ApiError> {
    let path = state.database_path.clone();
    let response = tokio::task::spawn_blocking(move || {
        let mut connection = database::open(&path)?;
        exchange(&mut connection, request)
    })
    .await
    .map_err(|e| ApiError::internal(format!("同期が中断されました: {e}")))??;
    Ok(Json(response))
}

/// いいね・お気に入りの曲の ID と、曲ごとの最後に聴いた時刻（ミリ秒）。同期の記録をすべては要らない画面（リズムゲーム）が使う
#[derive(Serialize, Default, Debug, PartialEq)]
pub struct Marks {
    like: Vec<String>,
    star: Vec<String>,
    heard: BTreeMap<String, i64>,
}

async fn marks(State(state): State<AppState>) -> Result<Json<Marks>, ApiError> {
    let path = state.database_path.clone();
    let marks = tokio::task::spawn_blocking(move || read_marks(&database::open(&path)?))
        .await
        .map_err(|e| ApiError::internal(format!("印の取得が中断されました: {e}")))??;
    Ok(Json(marks))
}

// 記録の曲は、中身のハッシュか ID で、今のライブラリの曲と結び付ける。聴いた時刻は、ちゃんと聴いた回だけを見る
fn read_marks(connection: &Connection) -> Result<Marks, ApiError> {
    let mut statement = connection
        .prepare(
            "WITH marks AS MATERIALIZED (
                 SELECT kind, json_extract(value, '$.startedAt') AS at,
                        coalesce(json_extract(value, '$.track.id'), json_extract(value, '$.id')) AS id,
                        coalesce(json_extract(value, '$.track.contentHash'), json_extract(value, '$.contentHash')) AS hash
                 FROM listening_sync
                 WHERE value IS NOT NULL AND (kind IN ('like', 'star') OR (kind = 'listen' AND json_extract(value, '$.counted')))
             )
             SELECT m.kind, t.id, max(coalesce(m.at, 0)) FROM marks m
             JOIN tracks t ON t.id = m.id OR t.content_hash = m.hash
             GROUP BY m.kind, t.id",
        )
        .map_err(failed)?;
    let rows = statement
        .query_map([], |row| Ok((row.get::<_, String>(0)?, row.get(1)?, row.get(2)?)))
        .map_err(failed)?;
    let mut marks = Marks::default();
    for row in rows {
        let (kind, id, at) = row.map_err(failed)?;
        match kind.as_str() {
            "like" => marks.like.push(id),
            "star" => marks.star.push(id),
            _ => {
                marks.heard.insert(id, at);
            }
        }
    }
    Ok(marks)
}

fn failed(e: rusqlite::Error) -> ApiError {
    ApiError::internal(format!("同期の記録を読み書きできません: {e}"))
}

fn counted(value: &Option<Value>) -> bool {
    value.as_ref().and_then(|v| v.get("counted")).and_then(Value::as_bool) == Some(true)
}

fn find(connection: &Connection, kind: &str, key: &str) -> rusqlite::Result<Option<Record>> {
    connection
        .query_row(
            "SELECT kind, key, value, updated_at FROM listening_sync WHERE kind = ?1 AND key = ?2",
            params![kind, key],
            read_record,
        )
        .optional()
}

// 比べる相手にする、今の値。未来の時刻で保存済みの記録は、いつの操作か分からないので、
// これから届く操作に必ず負けるようにする（届くまでに時間がかかった操作にも負けるように、今の時刻とは比べない）
fn find_current(connection: &Connection, kind: &str, key: &str, now: i64) -> rusqlite::Result<Option<Record>> {
    Ok(find(connection, kind, key)?.map(|record| Record { at: if record.at > now { 0 } else { record.at }, ..record }))
}

fn read_record(row: &rusqlite::Row<'_>) -> rusqlite::Result<Record> {
    let value: Option<String> = row.get(2)?;
    Ok(Record {
        kind: row.get(0)?,
        key: row.get(1)?,
        value: value.and_then(|text| serde_json::from_str(&text).ok()),
        at: row.get(3)?,
    })
}

// 送られた変更を取り込んだ後の値。今のままでよければ None
fn merged(current: Option<&Record>, incoming: &Record) -> Option<Record> {
    let Some(current) = current else { return Some(incoming.clone()) };
    let mut next = if incoming.at > current.at { incoming.clone() } else { current.clone() };
    // 再生の記録の「ちゃんと聴いた」は、一度付いたら、どちらが新しくても外れない
    if incoming.kind == "listen" && (counted(&current.value) || counted(&incoming.value)) {
        if let Some(Value::Object(object)) = next.value.as_mut() {
            object.insert("counted".into(), Value::Bool(true));
        }
    }
    (next != *current).then_some(next)
}

// いいねとイマイチは、どちらか一方だけ付く。お気に入り（star）は、どちらとも一緒に付けられる
fn opposite(kind: &str) -> Option<&'static str> {
    match kind {
        "like" => Some("dislike"),
        "dislike" => Some("like"),
        _ => None,
    }
}

// いいねかイマイチを付けたとき、同じ曲の反対の印を外す。競合したら新しい操作が勝ち、同時刻なら先に受理した操作を残す。
// 同期前の記録（at = 0）には手を加えない。
fn mark_records(connection: &Connection, next: Record, exclusive: bool, now: i64, kept: &mut Vec<(String, String)>) -> Result<Vec<Record>, ApiError> {
    let Some(other) = opposite(&next.kind).filter(|_| next.at > 0 && next.value.is_some()) else {
        return Ok(vec![next]);
    };
    let current = find_current(connection, other, &next.key, now).map_err(failed)?;
    let active = current.as_ref().filter(|record| record.value.is_some());
    // イマイチを知らない旧端末からの操作では、付いている印だけを外す
    if !exclusive && active.is_none() {
        return Ok(vec![next]);
    }
    if let Some(winner) = active.filter(|record| record.at >= next.at) {
        // 新しい印が既にあれば、古い付け直しを受け入れない。端末には勝った印も返す。
        kept.push((winner.kind.clone(), winner.key.clone()));
        return Ok(vec![Record { value: None, at: winner.at, ..next }]);
    }
    // まだ付けたことがない印も解除の記録を持たせ、圏外だった端末が古い操作を後から送っても復活させない。
    let released = current.is_some_and(|record| record.at > next.at || (record.at == next.at && record.value.is_none()));
    let removed = Record { kind: other.to_owned(), key: next.key.clone(), value: None, at: next.at };
    Ok(if released { vec![next] } else { vec![next, removed] })
}

/// 曲のファイルが変わってハッシュが変わったとき（タグの編集など）、その曲の記録を新しいハッシュに付け替える。
/// 端末には、古いキーを外す変更と、新しいキーの値として届く。
pub fn rename_hash(connection: &Connection, old: &str, new: &str) -> Result<(), ApiError> {
    // 再生の記録と過去のリストは、キーが曲ではない。端末は曲の ID でつなぐので、送り直さずに中身だけを直す
    connection
        .execute("UPDATE listening_sync SET value = replace(value, ?1, ?2) WHERE kind IN ('listen', 'past') AND instr(value, ?1)", [old, new])
        .map_err(failed)?;
    let records = connection
        .prepare(
            "SELECT kind, replace(key, ?1, ?2), replace(value, ?1, ?2), updated_at, key FROM listening_sync
             WHERE kind NOT IN ('listen', 'past') AND value IS NOT NULL AND (instr(key, ?1) OR instr(value, ?1)) ORDER BY seq",
        )
        .map_err(failed)?
        .query_map([old, new], |row| Ok((read_record(row)?, row.get::<_, String>(4)?)))
        .map_err(failed)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(failed)?;
    let mut seq = last_seq(connection)?;
    for (record, old_key) in records {
        let existing = find(connection, &record.kind, &record.key).map_err(failed)?;
        // 端末が新しいと分かるように、これまでのどちらの記録よりも後の時刻にする
        let at = record.at.max(existing.as_ref().map_or(0, |found| found.at)) + 1;
        let renamed = old_key != record.key;
        // 新しいハッシュに、あとから付けた値があれば、そちらを残す
        if !(renamed && existing.is_some_and(|found| found.value.is_some() && found.at > record.at)) {
            seq += 1;
            write(connection, &Record { at, ..record.clone() }, seq)?;
        }
        if renamed {
            seq += 1;
            write(connection, &Record { key: old_key, value: None, at, ..record }, seq)?;
        }
    }
    Ok(())
}

fn last_seq(connection: &Connection) -> Result<i64, ApiError> {
    connection.query_row("SELECT COALESCE(MAX(seq), 0) FROM listening_sync", [], |row| row.get(0)).map_err(failed)
}

fn write(connection: &Connection, record: &Record, seq: i64) -> Result<(), ApiError> {
    connection
        .execute(
            "INSERT INTO listening_sync(kind, key, value, updated_at, seq) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(kind, key) DO UPDATE SET value = ?3, updated_at = ?4, seq = ?5",
            params![record.kind, record.key, record.value.as_ref().map(|v| v.to_string()), record.at, seq],
        )
        .map_err(failed)?;
    Ok(())
}

// 記録の形の検査。種類が決まったものの 1 つで、キーが空でなく 512 バイト以内であること
pub fn validate_records(records: &[Record]) -> Result<(), ApiError> {
    if records.iter().any(|c| !KINDS.contains(&c.kind.as_str()) || c.key.is_empty() || c.key.len() > 512) {
        return Err(ApiError::bad_request("invalid_record", "同期する記録の形が正しくありません"));
    }
    Ok(())
}

// バックアップから、記録をまとめて戻す。ふだんの同期と同じ「新しい操作が勝つ」やり方で足し合わせるので、
// 今ある記録を消さず、同じバックアップを何度戻しても同じ結果になる。通し番号は新しく付くので、端末は次の同期で受け取る。
// 途中で失敗したら全部取り消せるように、呼び出し側のトランザクションの中で使う
pub fn restore_records(connection: &Connection, records: Vec<Record>) -> Result<usize, ApiError> {
    let total = records.len();
    for chunk in records.chunks(MAX_CHANGES) {
        apply(connection, SyncRequest { since: i64::MAX, changes: chunk.to_vec(), accepts: Vec::new() }, false)?;
    }
    Ok(total)
}

// 書き出し用。通し番号の順に、外した記録（値が null のもの）も含めて、すべて読む
pub fn all_records(connection: &Connection) -> Result<Vec<Record>, ApiError> {
    let mut statement = connection
        .prepare("SELECT kind, key, value, updated_at FROM listening_sync ORDER BY seq")
        .map_err(failed)?;
    let rows = statement.query_map([], read_record).map_err(failed)?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(failed)
}

pub fn exchange(connection: &mut Connection, request: SyncRequest) -> Result<SyncResponse, ApiError> {
    // 通し番号が重ならないように、書き込みの権利を先に取る
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate).map_err(failed)?;
    let response = apply(&transaction, request, true)?;
    transaction.commit().map_err(failed)?;
    Ok(response)
}

// 復元では既に保存されていた記録を時刻で足し合わせるだけで、新たな印の付け外しとして解釈しない。
fn apply(transaction: &Connection, request: SyncRequest, reconcile_marks: bool) -> Result<SyncResponse, ApiError> {
    if request.since < 0 || request.changes.len() > MAX_CHANGES {
        return Err(ApiError::bad_request("invalid_sync", "同期の指定が正しくありません"));
    }
    validate_records(&request.changes)?;
    let now = now_ms();
    let mut seq = last_seq(transaction)?;
    let mut kept = Vec::new(); // 受け取らなかった記録。端末に今の値を返す
    let exclusive = request.accepts.iter().any(|kind| kind == "dislike");
    for change in &request.changes {
        // 旧端末が前の版に戻ったときなど、知らない苦手の記録を削除扱いで送っても反映しない。
        if reconcile_marks && !exclusive && dislike_record(change) {
            continue;
        }
        // 時計が進んだ端末の操作は、受け付けた時刻のものとして扱う（ずっと優先されないように）
        let clamped = Record { at: if reconcile_marks { change.at.min(now) } else { change.at }, ..change.clone() };
        let change = &clamped;
        let current = find_current(transaction, &change.kind, &change.key, now).map_err(failed)?;
        let records = match merged(current.as_ref(), change) {
            Some(next) if reconcile_marks => mark_records(transaction, next, exclusive, now, &mut kept)?,
            Some(next) => vec![next],
            None => Vec::new(),
        };
        let stored = records.first().or(current.as_ref());
        if stored.is_some_and(|record| record.value != change.value) {
            kept.push((change.kind.clone(), change.key.clone()));
        }
        for next in records {
            seq += 1;
            write(transaction, &next, seq)?;
        }
    }
    let (mut changes, last) = {
        let mut statement = transaction
            .prepare("SELECT kind, key, value, updated_at, seq FROM listening_sync WHERE seq > ?1 ORDER BY seq LIMIT ?2")
            .map_err(failed)?;
        let rows = statement
            .query_map(params![request.since, PAGE], |row| Ok((read_record(row)?, row.get::<_, i64>(4)?)))
            .map_err(failed)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(failed)?;
        let last = rows.last().map(|(_, seq)| *seq);
        (rows.into_iter().map(|(record, _)| record).collect::<Vec<_>>(), last)
    };
    let more = changes.len() as i64 == PAGE;
    changes.retain(|record| visible(record, &request.accepts));
    for (kind, key) in kept {
        if changes.iter().any(|c| c.kind == kind && c.key == key) {
            continue;
        }
        if let Some(record) = find(transaction, &kind, &key).map_err(failed)?.filter(|record| visible(record, &request.accepts)) {
            changes.push(record);
        }
    }
    Ok(SyncResponse { seq: if more { last.unwrap_or(seq) } else { seq }, more, changes })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn db() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("catalog.sqlite");
        database::initialize(&path).unwrap();
        let connection = database::open(&path).unwrap();
        (dir, connection)
    }

    fn record(kind: &str, key: &str, value: Option<Value>, at: i64) -> Record {
        Record { kind: kind.into(), key: key.into(), value, at }
    }

    fn send(connection: &mut Connection, since: i64, changes: Vec<Record>) -> SyncResponse {
        exchange(connection, SyncRequest { since, changes, accepts: Vec::new() }).unwrap()
    }

    fn send_new(connection: &mut Connection, since: i64, changes: Vec<Record>) -> SyncResponse {
        exchange(connection, SyncRequest { since, changes, accepts: vec!["dislike".into()] }).unwrap()
    }

    #[test]
    fn 印と最後に聴いた時刻を_今のライブラリの曲で返す() {
        let (_dir, mut c) = db();
        for (id, hash) in [("a", "h1"), ("b", "h2")] {
            c.execute(
                "INSERT INTO tracks(id, source_path, duration_ms, format, file_size, content_hash) VALUES (?1, ?1, 1, 'mp3', 1, ?2)",
                params![id, hash],
            )
            .unwrap();
        }
        let listen = |track: Value, at: i64, counted: bool| Some(json!({"track": track, "startedAt": at, "counted": counted}));
        send(&mut c, 0, vec![
            record("like", "hash:h1", Some(json!({"id": "前のID", "contentHash": "h1"})), 1),
            record("like", "id:b", None, 1), // 外した印
            record("star", "id:b", Some(json!({"id": "b"})), 1),
            record("star", "id:消えた曲", Some(json!({"id": "消えた曲"})), 1),
            record("listen", "1", listen(json!({"id": "a"}), 100, true), 1),
            record("listen", "2", listen(json!({"id": "前のID", "contentHash": "h1"}), 300, true), 1),
            record("listen", "3", listen(json!({"id": "a"}), 900, false), 1), // すぐに飛ばした回
        ]);
        assert_eq!(
            read_marks(&c).unwrap(),
            Marks { like: vec!["a".into()], star: vec!["b".into()], heard: BTreeMap::from([("a".into(), 300)]) }
        );
    }

    #[test]
    fn 時計が進んだ端末の操作も_あとの操作で上書きできる() {
        let (_dir, mut c) = db();
        let future = now_ms() + 86_400_000;
        send(&mut c, 0, vec![record("star", "id:a", Some(json!({"id": "a"})), future)]);
        assert!(find(&c, "star", "id:a").unwrap().unwrap().at <= now_ms());
        // 前のバージョンのサーバーが、未来の時刻のまま保存していた記録
        restore_records(&c, vec![record("like", "id:b", Some(json!({"id": "b"})), future)]).unwrap();
        assert_eq!(find(&c, "like", "id:b").unwrap().unwrap().at, future);
        // 操作してから届くまでに時間がかかっても、あとの操作が勝つ
        send_new(&mut c, 0, vec![record("dislike", "id:b", Some(json!({"id": "b"})), now_ms() - 5_000)]);
        assert_eq!(active(&c).iter().map(|r| r.kind.as_str()).collect::<Vec<_>>(), ["star", "dislike"]);
    }

    #[test]
    fn 苦手とその並びは対応端末だけが同期する() {
        let (_dir, mut c) = db();
        let dislike = record("dislike", "id:a", Some(json!({"id": "a"})), 10);
        let order = record("order", "dislike", Some(json!(["id:a"])), 10);
        let first = send_new(&mut c, 0, vec![dislike.clone(), order.clone()]);
        assert!(first.changes.contains(&dislike));
        assert!(first.changes.contains(&order));
        let old = send(&mut c, 0, vec![]);
        assert_eq!(old.seq, first.seq);
        assert!(old.changes.iter().all(|record| !dislike_record(record)));
        // 同じ端末の古い版で、知らない記録を外したものとして送られても保持する。
        let stale = send(&mut c, old.seq, vec![
            record("dislike", "id:a", None, 50), record("order", "dislike", None, 50),
        ]);
        assert_eq!(stale.seq, first.seq);
        let up_to_date = send_new(&mut c, 0, vec![]);
        assert!(up_to_date.changes.contains(&dislike));
        assert!(up_to_date.changes.contains(&order));
        let removed = record("dislike", "id:a", None, 60);
        let after = send_new(&mut c, up_to_date.seq, vec![removed.clone()]);
        assert_eq!(after.changes, vec![removed]);
    }

    fn active(connection: &Connection) -> Vec<Record> {
        all_records(connection).unwrap().into_iter().filter(|record| record.value.is_some()).collect()
    }

    #[test]
    fn お気に入りは_いいねともイマイチとも一緒に付く() {
        let (_dir, mut c) = db();
        let value = Some(json!({"id": "a"}));
        let star = record("star", "id:a", value.clone(), 10);
        let like = record("like", "id:a", value.clone(), 20);
        let dislike = record("dislike", "id:a", value.clone(), 30);
        send_new(&mut c, 0, vec![star.clone(), like.clone()]);
        assert_eq!(active(&c), vec![star.clone(), like]);
        // イマイチに変えると、いいねだけが外れる。
        send_new(&mut c, 0, vec![dislike.clone()]);
        assert_eq!(active(&c), vec![star, dislike.clone()]);
        // お気に入りを付け直しても外しても、イマイチは残る。旧端末からでも同じ。
        let again = record("star", "id:a", value, 40);
        send(&mut c, 0, vec![again.clone()]);
        assert_eq!(active(&c), vec![dislike.clone(), again]);
        send_new(&mut c, 0, vec![record("star", "id:a", None, 50)]);
        assert_eq!(active(&c), vec![dislike]);
    }

    #[test]
    fn いいねとイマイチの競合は新しい印を残し同時刻なら先に受理した印を残す() {
        let (_dir, mut c) = db();
        let value = Some(json!({"id": "a"}));
        let like = record("like", "id:a", value.clone(), 20);
        let first = send(&mut c, 0, vec![like.clone()]);
        // まだいいねを知らない端末で選んだ古いイマイチが遅れて届いても、新しいいいねが勝つ。
        let rejected = send_new(&mut c, first.seq, vec![record("dislike", "id:a", value.clone(), 10)]);
        assert!(rejected.changes.contains(&like));
        assert!(rejected.changes.contains(&record("dislike", "id:a", None, 20)));
        let second = send_new(&mut c, rejected.seq, vec![record("dislike", "id:a", value.clone(), 30)]);
        assert_eq!(find(&c, "like", "id:a").unwrap(), Some(record("like", "id:a", None, 30)));
        // 同時刻の反対の印は、すでに保存された解除記録に負ける。
        let tied = send_new(&mut c, second.seq, vec![record("like", "id:a", value.clone(), 30)]);
        assert_eq!(tied.seq, second.seq);
        assert_eq!(tied.changes, vec![record("like", "id:a", None, 30)]);
        // イマイチを知らない旧端末でも、新しく付けたいいねは勝つ。別の曲の記録には影響しない。
        let later = record("like", "id:a", value.clone(), 40);
        let separate = record("dislike", "id:b", value, 35);
        send_new(&mut c, tied.seq, vec![separate.clone()]);
        send(&mut c, tied.seq, vec![later.clone()]);
        assert_eq!(active(&c), vec![separate, later]);
    }

    #[test]
    fn スターは対応端末だけに返り_ほかの評価とは独立して_新しい操作が勝つ() {
        let (_dir, mut c) = db();
        let point = |stars: u8| Some(json!({"track": {"id": "a"}, "stars": stars}));
        let liked = record("like", "id:a", Some(json!({"id": "a"})), 10);
        send(&mut c, 0, vec![liked.clone(), record("rating", "id:a", point(4), 20)]);
        // スターを付けても、いいねは外れない。
        assert_eq!(active(&c), vec![liked, record("rating", "id:a", point(4), 20)]);
        // 申告のない旧端末には、スターの記録を返さない。申告した端末には返す。
        assert!(send(&mut c, 0, Vec::new()).changes.iter().all(|record| record.kind != "rating"));
        let accepted = exchange(&mut c, SyncRequest { since: 0, changes: Vec::new(), accepts: vec!["rating".into()] }).unwrap();
        assert!(accepted.changes.contains(&record("rating", "id:a", point(4), 20)));
        // 古い操作は負け、新しい操作（外す操作も）が勝つ。
        send(&mut c, 0, vec![record("rating", "id:a", point(2), 15)]);
        assert_eq!(find(&c, "rating", "id:a").unwrap(), Some(record("rating", "id:a", point(4), 20)));
        send(&mut c, 0, vec![record("rating", "id:a", None, 30)]);
        assert_eq!(find(&c, "rating", "id:a").unwrap(), Some(record("rating", "id:a", None, 30)));
    }

    #[test]
    fn 新しい操作が勝ち_古い操作を送った端末には今の値が返る() {
        let (_dir, mut c) = db();
        let added = record("like", "id:a", Some(json!({"id": "a"})), 100);
        let first = send(&mut c, 0, vec![added]);
        assert_eq!(first.seq, 1);
        let removed = record("like", "id:a", None, 200);
        let second = send(&mut c, first.seq, vec![removed.clone()]);
        assert_eq!(second.changes, vec![removed.clone()]);
        // 別の端末が、外す前の状態を後から送ってくる
        let stale = send(&mut c, second.seq, vec![record("like", "id:a", Some(json!({"id": "a"})), 0)]);
        assert_eq!(stale.changes, vec![removed]);
        assert_eq!(stale.seq, second.seq);
    }

    #[test]
    fn 聴いた印は一度付いたら外れない() {
        let (_dir, mut c) = db();
        send(&mut c, 0, vec![record("listen", "x", Some(json!({"counted": true})), 10)]);
        let after = send(&mut c, 0, vec![record("listen", "x", Some(json!({"counted": false})), 20)]);
        assert_eq!(after.changes[0].value, Some(json!({"counted": true})));
    }

    #[test]
    fn 続きは分けて返し_知らない種類は断る() {
        let (_dir, mut c) = db();
        for chunk in 0..3 {
            let changes = (0..1000).map(|i| record("listen", &format!("{chunk}-{i}"), Some(json!({})), 1)).collect();
            send(&mut c, 0, changes);
        }
        let first = send(&mut c, 0, vec![]);
        assert!(first.more);
        assert_eq!((first.changes.len(), first.seq), (2000, 2000));
        let rest = send(&mut c, first.seq, vec![]);
        assert!(!rest.more);
        assert_eq!((rest.changes.len(), rest.seq), (1000, 3000));
        assert!(exchange(&mut c, SyncRequest { since: 0, changes: vec![record("other", "k", None, 1)], accepts: Vec::new() }).is_err());
    }

    #[test]
    fn 季節の記録は_対応を申告した端末にだけ返す() {
        let (_dir, mut c) = db();
        let season = record("season", "bay:sakura", Some(json!({"mode": "add"})), 10);
        send(&mut c, 0, vec![season.clone(), record("like", "k", Some(json!({"id": "a"})), 10)]);
        // 申告のない端末（古いバージョンのアプリ）には、季節の記録を返さない
        let old = send(&mut c, 0, vec![]);
        assert!(old.changes.iter().all(|r| r.kind != "season"));
        assert_eq!(old.changes.len(), 1);
        // 申告した端末には返す
        let new = exchange(&mut c, SyncRequest { since: 0, changes: vec![], accepts: vec!["season".into()] }).unwrap();
        assert!(new.changes.contains(&season));
    }

    #[test]
    fn 季節の記録は_古い端末が受け取らなくても_サーバーに残る() {
        let (_dir, mut c) = db();
        // 申告のない端末から送られた古い記録が負けたとき、季節の記録を「今の値」として返し直さない
        send(&mut c, 0, vec![record("season", "k", Some(json!({"mode": "add"})), 20)]);
        let response = send(&mut c, 0, vec![record("season", "k", Some(json!({"mode": "hide"})), 10)]);
        assert!(response.changes.is_empty());
        assert_eq!(all_records(&c).unwrap().len(), 1);
    }

    #[test]
    fn 曲のハッシュが変わったら記録を付け替え_元のハッシュに戻しても残る() {
        let (_dir, mut c) = db();
        let track = |hash: &str| json!({"id": "a", "contentHash": hash});
        let listen = Some(json!({"track": track("h1"), "startedAt": 9, "counted": true}));
        let sent = send_new(&mut c, 0, vec![
            record("star", "hash:h1", Some(track("h1")), 5),
            record("star", "hash:other", Some(track("other")), 5),
            record("order", "star", Some(json!(["hash:other", "hash:h1"])), 5),
            record("rating", "hash:h1", Some(json!({"track": track("h1"), "stars": 3})), 5),
            record("season", "summer|hash:h1", Some(json!({"season": "summer", "mode": "add", "track": track("h1")})), 5),
            record("like", "hash:h1", None, 5), // 外した印
            record("listen", "l1", listen, 5),
        ]);
        let value = |c: &Connection, kind: &str, key: &str| find(c, kind, key).unwrap().and_then(|record| record.value);
        rename_hash(&c, "h1", "h2").unwrap();
        for (kind, key) in [("star", "hash:h"), ("rating", "hash:h"), ("season", "summer|hash:h")] {
            assert_eq!(value(&c, kind, &format!("{key}1")), None, "{kind}");
            assert!(value(&c, kind, &format!("{key}2")).unwrap().to_string().contains(r#""contentHash":"h2""#), "{kind}");
        }
        assert_eq!(value(&c, "order", "star"), Some(json!(["hash:other", "hash:h2"])));
        assert_eq!(value(&c, "star", "hash:other"), Some(track("other")));
        assert_eq!(value(&c, "listen", "l1").unwrap()["track"], track("h2"));
        // 端末には、付け替えた記録だけが、これまでより新しい記録として届く
        let received = send_new(&mut c, sent.seq, vec![]).changes;
        assert!(received.iter().all(|r| r.at > 5 && r.kind != "listen" && r.kind != "like"), "{received:?}");
        assert_eq!(received.iter().filter(|r| r.kind == "star").count(), 2);

        rename_hash(&c, "h2", "h1").unwrap();
        assert_eq!(value(&c, "star", "hash:h1"), Some(track("h1")));
        assert_eq!(value(&c, "rating", "hash:h1").unwrap()["stars"], 3);
        // 新しいハッシュに、あとから付けた値は、付け替えで消さない
        send_new(&mut c, 0, vec![record("rating", "hash:h2", Some(json!({"track": track("h2"), "stars": 5})), 100)]);
        rename_hash(&c, "h1", "h2").unwrap();
        assert_eq!((value(&c, "rating", "hash:h2").unwrap()["stars"].clone(), value(&c, "rating", "hash:h1")), (json!(5), None));
    }
}

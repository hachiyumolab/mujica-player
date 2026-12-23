// 音ゲー（リズムゲーム）の譜面。初めて遊ぶときに曲の音声から作り、データベースに保存する。
// 音楽フォルダのファイルは読むだけで、書き込まない。
mod audio;
mod chart;

use axum::{extract::{Path, State}, http::{header, StatusCode}, response::IntoResponse, routing::get, Json, Router};
use rusqlite::{params, Connection, OptionalExtension};
use std::sync::{Arc, Mutex, OnceLock};

use crate::{analysis, api::AppState, database, error::ApiError};

/// 譜面の作り方の番号。作り方を変えたら上げる（保存してある譜面は、次に遊ぶときに作り直す）
pub const CHART_VERSION: i64 = 3;
const MIN_MS: i64 = 60_000;
const MAX_MS: i64 = 10 * 60_000;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/library/tracks/{id}/chart", get(read_chart))
        .route("/api/v1/library/tracks/{id}/chart/progress", get(read_progress))
}

// 今作っている曲と、進み具合（百分率）。作るのは 1 曲ずつなので、1 つでよい
static PROGRESS: Mutex<Option<(String, u8)>> = Mutex::new(None);

fn report(id: &str, percent: u8) {
    if let Ok(mut now) = PROGRESS.lock() {
        *now = Some((id.to_owned(), percent));
    }
}

// 順番待ちや、作り始める前は 0
async fn read_progress(Path(id): Path<String>) -> Json<serde_json::Value> {
    let percent = PROGRESS.lock().ok().and_then(|now| now.as_ref().filter(|(of, _)| *of == id).map(|(_, p)| *p)).unwrap_or(0);
    Json(serde_json::json!({ "percent": percent }))
}

fn failed(e: rusqlite::Error) -> ApiError {
    ApiError::internal(format!("譜面を読み書きできません: {e}"))
}

// 曲の今の音声の目印・場所・長さ
struct Target {
    stamp: String,
    source_path: String,
    duration_ms: i64,
}

fn target(connection: &Connection, id: &str) -> Result<Target, ApiError> {
    connection
        .execute_batch("CREATE TABLE IF NOT EXISTS charts (track_id TEXT PRIMARY KEY, stamp TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL);")
        .map_err(failed)?;
    connection
        .query_row(
            "SELECT COALESCE(content_hash, 'id:' || id), source_path, duration_ms FROM tracks WHERE id = ?1",
            [id],
            |row| Ok(Target { stamp: row.get(0)?, source_path: row.get(1)?, duration_ms: row.get(2)? }),
        )
        .optional()
        .map_err(failed)?
        .ok_or_else(|| ApiError::not_found("ライブラリに登録された曲が見つかりません"))
}

fn saved(connection: &Connection, id: &str, stamp: &str) -> Result<Option<String>, ApiError> {
    connection
        .query_row(
            "SELECT data FROM charts WHERE track_id = ?1 AND stamp = ?2 AND version = ?3",
            params![id, stamp, CHART_VERSION],
            |row| row.get(0),
        )
        .optional()
        .map_err(failed)
}

fn make(state: &AppState, id: &str) -> Result<String, ApiError> {
    let connection = database::open(&state.database_path)?;
    let target = target(&connection, id)?;
    if let Some(data) = saved(&connection, id, &target.stamp)? {
        return Ok(data);
    }
    if !(MIN_MS..=MAX_MS).contains(&target.duration_ms) {
        return Err(ApiError::bad_request("unsupported_length", "譜面を作れるのは、1 分から 10 分までの曲です"));
    }
    let file = state.music.resolve(&target.source_path).map_err(|_| ApiError::not_found("曲のファイルが見つかりません"))?;
    report(id, 1);
    let channels = analysis::decode_pcm(&file.real)
        .map_err(|e| ApiError::new(StatusCode::SERVICE_UNAVAILABLE, "chart_unavailable", &format!("譜面を作れません: {e}")))?;
    let count = channels.len().max(1) as f32;
    let length = channels.iter().map(Vec::len).min().unwrap_or(0);
    let mono: Vec<f32> = (0..length).map(|i| channels.iter().map(|c| c[i]).sum::<f32>() / count).collect();
    report(id, 10);
    let made = chart::chart(&mono, &|percent| report(id, percent));
    let mut value = serde_json::to_value(&made).map_err(|e| ApiError::internal(format!("譜面を書き出せません: {e}")))?;
    value["version"] = CHART_VERSION.into();
    let data = value.to_string();
    connection
        .execute(
            "INSERT INTO charts(track_id, stamp, version, data) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(track_id) DO UPDATE SET stamp = excluded.stamp, version = excluded.version, data = excluded.data",
            params![id, target.stamp, CHART_VERSION, data],
        )
        .map_err(failed)?;
    Ok(data)
}

async fn read_chart(State(state): State<AppState>, Path(id): Path<String>) -> Result<impl IntoResponse, ApiError> {
    // 譜面は 1 曲ずつ作る。同じ曲を同時に頼まれても、あとの要求は保存された譜面を受け取る
    static TURN: OnceLock<Arc<tokio::sync::Mutex<()>>> = OnceLock::new();
    let turn = TURN.get_or_init(Default::default).clone().lock_owned().await;
    // 通信が切れても作成処理が終わるまで順番を譲らない。
    let data = tokio::task::spawn_blocking(move || {
        let _turn = turn;
        let result = make(&state, &id);
        if let Ok(mut now) = PROGRESS.lock() {
            *now = None;
        }
        result
    })
        .await
        .map_err(|e| ApiError::internal(format!("譜面の作成が中断されました: {e}")))??;
    Ok(([(header::CONTENT_TYPE, "application/json"), (header::CACHE_CONTROL, "private, no-cache")], data))
}

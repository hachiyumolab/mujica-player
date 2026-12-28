//! 曲の歌詞。アプリで編集した歌詞（DB）があればそれを、無ければ、曲の隣の歌詞ファイル（同じ名前の .lrc、.txt）か、
//! 音声ファイルのタグから、頼まれるたびに読んで返す。ファイルの歌詞はカタログに写さないので、ファイルを直せば、
//! 読み直しの操作をしなくても反映される。編集した歌詞は DB だけに置き、音楽フォルダのファイルには書き込まない。

use std::collections::BTreeMap;
use std::path::Path as FilePath;

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};

use crate::api::{load_track, AppState};
use crate::database;
use crate::error::ApiError;
use crate::metadata;
use crate::music::MusicDir;

/// 歌詞の大きさの上限。歌詞は数 KiB なので、これより大きいファイルは歌詞とみなさず、保存もしない
const MAX_BYTES: u64 = 512 * 1024;

#[derive(Debug, Serialize)]
pub struct Lyrics {
    /// 歌詞の本文（LRC の時刻は付いたまま）。無ければ null
    text: Option<String>,
    /// アプリで編集した歌詞か（元の歌詞に戻せる）
    edited: bool,
}

#[derive(Debug, Deserialize)]
pub struct SaveLyrics {
    text: String,
    /// 編集を始めたときの歌詞（GET で受け取ったまま）。今の歌詞と違えば、ほかの端末が先に変えているので保存しない
    base_text: Option<String>,
}

fn failed(e: rusqlite::Error) -> ApiError {
    ApiError::internal(format!("歌詞を読み書きできません: {e}"))
}

pub async fn track_lyrics(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Lyrics>, ApiError> {
    with_track(state, id, |connection, music, source_path, id| current(connection, music, source_path, id)).await
}

/// 編集した歌詞を保存する。音楽フォルダのファイルは変えない
pub async fn save_lyrics(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(request): Json<SaveLyrics>,
) -> Result<Json<Lyrics>, ApiError> {
    if request.text.trim().is_empty() {
        return Err(ApiError::bad_request("empty_lyrics", "歌詞を入力してください"));
    }
    if request.text.len() as u64 > MAX_BYTES {
        return Err(ApiError::bad_request("lyrics_too_large", "歌詞が長すぎます"));
    }
    with_track(state, id, move |connection, music, source_path, id| {
        // 比べてから書くまでの間に、ほかの端末の保存を挟ませない
        let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate).map_err(failed)?;
        if current(&transaction, music, source_path, id)?.text != request.base_text {
            return Err(ApiError::new(StatusCode::CONFLICT, "lyrics_changed", "歌詞がほかの端末で変更されました"));
        }
        transaction
            .execute(
                "INSERT INTO track_lyrics(track_id, text) VALUES (?1, ?2)
                 ON CONFLICT(track_id) DO UPDATE SET text = excluded.text, updated_at = CURRENT_TIMESTAMP",
                params![id, request.text],
            )
            .map_err(failed)?;
        transaction.commit().map_err(failed)?;
        Ok(Lyrics { text: Some(request.text), edited: true })
    })
    .await
}

/// 編集した歌詞を消し、元の歌詞（ファイルかタグ）に戻す。返すのは、戻したあとの歌詞
pub async fn revert_lyrics(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Lyrics>, ApiError> {
    with_track(state, id, |connection, music, source_path, id| {
        connection.execute("DELETE FROM track_lyrics WHERE track_id = ?1", [id]).map_err(failed)?;
        current(connection, music, source_path, id)
    })
    .await
}

/// 登録された曲について、DB とファイルを読み書きする処理を、別のスレッドで動かす
async fn with_track(
    state: AppState,
    id: String,
    work: impl FnOnce(&mut Connection, &MusicDir, &str, &str) -> Result<Lyrics, ApiError> + Send + 'static,
) -> Result<Json<Lyrics>, ApiError> {
    let track = load_track(&state, id).await?;
    tokio::task::spawn_blocking(move || work(&mut database::open(&state.database_path)?, &state.music, &track.source_path, &track.id))
        .await
        .map_err(|e| ApiError::internal(format!("歌詞の処理が中断されました: {e}")))?
        .map(Json)
}

/// 今の歌詞。編集した歌詞 → 歌詞ファイル → タグの順に使う。音声ファイルが無い曲は 404
fn current(connection: &Connection, music: &MusicDir, source_path: &str, id: &str) -> Result<Lyrics, ApiError> {
    music.file_path(source_path)?;
    let edited = connection.query_row("SELECT text FROM track_lyrics WHERE track_id = ?1", [id], |row| row.get(0)).optional().map_err(failed)?;
    if edited.is_some() {
        return Ok(Lyrics { text: edited, edited: true });
    }
    Ok(Lyrics { text: from_files(music, source_path)?, edited: false })
}

/// ファイルの歌詞。歌詞ファイル → タグの順に使う
pub(crate) fn from_files(music: &MusicDir, source_path: &str) -> Result<Option<String>, ApiError> {
    match sidecar(music, source_path) {
        Some(text) => Ok(Some(text)),
        None => metadata::read_lyrics(&music.file_path(source_path)?),
    }
}

/// アプリで編集した歌詞のすべて（曲の ID → 歌詞）
pub(crate) fn edited_texts(connection: &Connection) -> Result<BTreeMap<String, String>, ApiError> {
    let mut statement = connection.prepare("SELECT track_id, text FROM track_lyrics").map_err(failed)?;
    let rows = statement.query_map([], |row| Ok((row.get(0)?, row.get(1)?))).map_err(failed)?;
    rows.collect::<Result<_, _>>().map_err(failed)
}

/// 曲の隣の歌詞ファイル。音楽フォルダの外を指すリンクは、file_path が断る
fn sidecar(music: &MusicDir, source_path: &str) -> Option<String> {
    ["lrc", "txt"].iter().find_map(|extension| {
        let name = FilePath::new(source_path).with_extension(extension);
        let path = music.file_path(name.to_str()?).ok()?;
        if std::fs::metadata(&path).ok()?.len() > MAX_BYTES {
            return None;
        }
        decode(&std::fs::read(path).ok()?).filter(|text| !text.trim().is_empty())
    })
}

/// UTF-8 と、BOM の付いた UTF-16 を読む。
/// shortcut: Shift_JIS は読まずに次の候補へ進む（依存の追加が要る）。そうしたファイルが出てきたら encoding_rs を足す
fn decode(bytes: &[u8]) -> Option<String> {
    let utf16 = |rest: &[u8], unit: fn([u8; 2]) -> u16| {
        String::from_utf16(&rest.chunks_exact(2).map(|pair| unit([pair[0], pair[1]])).collect::<Vec<_>>()).ok()
    };
    match bytes {
        [0xff, 0xfe, rest @ ..] => utf16(rest, u16::from_le_bytes),
        [0xfe, 0xff, rest @ ..] => utf16(rest, u16::from_be_bytes),
        [0xef, 0xbb, 0xbf, rest @ ..] => String::from_utf8(rest.to_vec()).ok(),
        _ => String::from_utf8(bytes.to_vec()).ok(),
    }
}

#[cfg(test)]
mod tests {
    use axum::body::{to_bytes, Body};
    use axum::http::{Request, StatusCode};
    use lofty::config::WriteOptions;
    use lofty::tag::{ItemKey, Tag, TagExt, TagType};
    use tower::ServiceExt;

    use super::*;

    async fn lyrics_of(state: &AppState, id: &str) -> (StatusCode, serde_json::Value) {
        send(state, "GET", id, serde_json::Value::Null).await
    }

    async fn send(state: &AppState, method: &str, id: &str, body: serde_json::Value) -> (StatusCode, serde_json::Value) {
        let request = Request::builder().method(method).uri(format!("/api/v1/library/tracks/{id}/lyrics"))
            .header("content-type", "application/json").body(Body::from(body.to_string())).unwrap();
        let response = crate::api::router(state.clone()).oneshot(request).await.unwrap();
        let status = response.status();
        (status, serde_json::from_slice(&to_bytes(response.into_body(), usize::MAX).await.unwrap()).unwrap())
    }

    #[tokio::test]
    async fn タグの歌詞を返し_書き換えたタグもすぐに反映する() {
        let (_dir, music, state) = crate::uploads::tests::workspace();
        let file = music.join("歌.wav");
        std::fs::write(&file, crate::uploads::tests::silent_wav(1)).unwrap();
        let track = crate::database::upsert(&state.database_path, "歌.wav", &metadata::read(&file).unwrap(), None).unwrap();
        assert_eq!(lyrics_of(&state, &track.id).await, (StatusCode::OK, serde_json::json!({ "text": null, "edited": false })));

        let mut tag = Tag::new(TagType::Id3v2);
        tag.insert_text(ItemKey::UnsyncLyrics, "はじめの行\n\n次の段".into());
        tag.save_to_path(&file, WriteOptions::default()).unwrap();
        let before = (std::fs::read(&file).unwrap(), std::fs::metadata(&file).unwrap().modified().unwrap());
        assert_eq!(lyrics_of(&state, &track.id).await, (StatusCode::OK, serde_json::json!({ "text": "はじめの行\n\n次の段", "edited": false })));
        // 音楽フォルダのファイルは、読むだけで変えない
        assert_eq!((std::fs::read(&file).unwrap(), std::fs::metadata(&file).unwrap().modified().unwrap()), before);
    }

    #[tokio::test]
    async fn 隣の歌詞ファイルは_lrc_txt_タグの順で使い_フォルダの外は読まない() {
        let (_dir, music, state) = crate::uploads::tests::workspace();
        let file = music.join("歌.wav");
        std::fs::write(&file, crate::uploads::tests::silent_wav(1)).unwrap();
        let mut tag = Tag::new(TagType::Id3v2);
        tag.insert_text(ItemKey::UnsyncLyrics, "タグ".into());
        tag.save_to_path(&file, WriteOptions::default()).unwrap();
        let track = crate::database::upsert(&state.database_path, "歌.wav", &metadata::read(&file).unwrap(), None).unwrap();
        let text = async |expected: &str| {
            assert_eq!(lyrics_of(&state, &track.id).await.1, serde_json::json!({ "text": expected, "edited": false }));
        };

        // 読めない文字コードは飛ばす
        std::fs::write(music.join("歌.lrc"), [0x82, 0xa0]).unwrap();
        text("タグ").await;
        std::fs::write(music.join("歌.txt"), "\u{feff}テキスト").unwrap();
        text("テキスト").await;
        let utf16: Vec<u8> = [0xfeff_u16].into_iter().chain("[00:01.00]時刻".encode_utf16()).flat_map(u16::to_le_bytes).collect();
        std::fs::write(music.join("歌.lrc"), utf16).unwrap();
        text("[00:01.00]時刻").await;

        let outside = tempfile::NamedTempFile::new().unwrap();
        std::fs::write(outside.path(), "外の内容").unwrap();
        std::fs::remove_file(music.join("歌.lrc")).unwrap();
        std::os::unix::fs::symlink(outside.path(), music.join("歌.lrc")).unwrap();
        text("テキスト").await;
    }

    #[tokio::test]
    async fn 曲やファイルが無いときは_歌詞なしと区別できるように_404_を返す() {
        let (_dir, music, state) = crate::uploads::tests::workspace();
        assert_eq!(lyrics_of(&state, "unknown").await.0, StatusCode::NOT_FOUND);
        let file = music.join("歌.wav");
        std::fs::write(&file, crate::uploads::tests::silent_wav(1)).unwrap();
        let track = crate::database::upsert(&state.database_path, "歌.wav", &metadata::read(&file).unwrap(), None).unwrap();
        std::fs::remove_file(&file).unwrap();
        assert_eq!(lyrics_of(&state, &track.id).await.0, StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn 編集した歌詞を先に使い_ほかの端末の変更は上書きせず_元に戻せる() {
        let (_dir, music, state) = crate::uploads::tests::workspace();
        let file = music.join("歌.wav");
        std::fs::write(&file, crate::uploads::tests::silent_wav(1)).unwrap();
        std::fs::write(music.join("歌.lrc"), "元の歌詞").unwrap();
        let track = crate::database::upsert(&state.database_path, "歌.wav", &metadata::read(&file).unwrap(), None).unwrap();
        let put = async |text: &str, base: serde_json::Value| send(&state, "PUT", &track.id, serde_json::json!({ "text": text, "base_text": base })).await;

        assert_eq!(put("[00:01.00]一", "元の歌詞".into()).await, (StatusCode::OK, serde_json::json!({ "text": "[00:01.00]一", "edited": true })));
        // 古い歌詞から始めた編集は断り、保存してある歌詞を残す
        let (status, body) = put("別の端末", "元の歌詞".into()).await;
        assert_eq!((status, body["error"]["code"].as_str()), (StatusCode::CONFLICT, Some("lyrics_changed")));
        assert_eq!(put("  \n", "[00:01.00]一".into()).await.0, StatusCode::BAD_REQUEST);
        assert_eq!(put(&"あ".repeat(MAX_BYTES as usize / 3 + 1), "[00:01.00]一".into()).await.0, StatusCode::BAD_REQUEST);
        assert_eq!(lyrics_of(&state, &track.id).await.1["text"], "[00:01.00]一");

        assert_eq!(send(&state, "DELETE", &track.id, serde_json::Value::Null).await, (StatusCode::OK, serde_json::json!({ "text": "元の歌詞", "edited": false })));
        // 音楽フォルダのファイルは、保存でも取り消しでも変えない
        assert_eq!(std::fs::read_to_string(music.join("歌.lrc")).unwrap(), "元の歌詞");
        assert_eq!(std::fs::read_dir(&music).unwrap().count(), 2);

        // 歌詞の無い曲にも足せる。無い曲には保存しない
        std::fs::remove_file(music.join("歌.lrc")).unwrap();
        assert_eq!(put("足した歌詞", serde_json::Value::Null).await.0, StatusCode::OK);
        assert_eq!(send(&state, "PUT", "unknown", serde_json::json!({ "text": "歌", "base_text": null })).await.0, StatusCode::NOT_FOUND);
    }
}

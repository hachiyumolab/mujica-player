//! 曲の歌詞。曲の隣の歌詞ファイル（同じ名前の .lrc、.txt）か、音声ファイルのタグから、頼まれるたびに読んで返す。
//! カタログには写さないので、ファイルを直せば、読み直しの操作をしなくても反映される。音楽フォルダのファイルには書き込まない。

use std::path::Path as FilePath;

use axum::extract::{Path, State};
use axum::Json;
use serde::Serialize;

use crate::api::{load_track, AppState};
use crate::error::ApiError;
use crate::metadata;
use crate::music::MusicDir;

/// 歌詞ファイルとして読む大きさの上限。歌詞は数 KiB なので、これより大きいファイルは歌詞とみなさない
const MAX_FILE_BYTES: u64 = 512 * 1024;

#[derive(Debug, Serialize)]
pub struct Lyrics {
    /// 歌詞の本文（LRC の時刻は付いたまま）。無ければ null
    text: Option<String>,
}

pub async fn track_lyrics(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Lyrics>, ApiError> {
    let track = load_track(&state, id).await?;
    let text = tokio::task::spawn_blocking(move || {
        let audio = state.music.file_path(&track.source_path)?;
        match sidecar(&state.music, &track.source_path) {
            Some(text) => Ok(Some(text)),
            None => metadata::read_lyrics(&audio),
        }
    })
    .await
    .map_err(|e| ApiError::internal(format!("歌詞の読み取りが中断されました: {e}")))??;
    Ok(Json(Lyrics { text }))
}

/// 曲の隣の歌詞ファイル。音楽フォルダの外を指すリンクは、file_path が断る
fn sidecar(music: &MusicDir, source_path: &str) -> Option<String> {
    ["lrc", "txt"].iter().find_map(|extension| {
        let name = FilePath::new(source_path).with_extension(extension);
        let path = music.file_path(name.to_str()?).ok()?;
        if std::fs::metadata(&path).ok()?.len() > MAX_FILE_BYTES {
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
        let request = Request::get(format!("/api/v1/library/tracks/{id}/lyrics")).body(Body::empty()).unwrap();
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
        assert_eq!(lyrics_of(&state, &track.id).await, (StatusCode::OK, serde_json::json!({ "text": null })));

        let mut tag = Tag::new(TagType::Id3v2);
        tag.insert_text(ItemKey::UnsyncLyrics, "はじめの行\n\n次の段".into());
        tag.save_to_path(&file, WriteOptions::default()).unwrap();
        let before = (std::fs::read(&file).unwrap(), std::fs::metadata(&file).unwrap().modified().unwrap());
        assert_eq!(lyrics_of(&state, &track.id).await, (StatusCode::OK, serde_json::json!({ "text": "はじめの行\n\n次の段" })));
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
            assert_eq!(lyrics_of(&state, &track.id).await.1, serde_json::json!({ "text": expected }));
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
}

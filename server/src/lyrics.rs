//! 曲の歌詞。音声ファイルのタグに入っている歌詞を、頼まれるたびに読んで返す。
//! カタログには写さないので、ファイルのタグを直せば、読み直しの操作をしなくても反映される。音楽フォルダのファイルには書き込まない。

use axum::extract::{Path, State};
use axum::Json;
use serde::Serialize;

use crate::api::{load_track, AppState};
use crate::error::ApiError;
use crate::metadata;

#[derive(Debug, Serialize)]
pub struct Lyrics {
    /// 歌詞の本文。タグに入っていなければ null
    text: Option<String>,
}

pub async fn track_lyrics(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Lyrics>, ApiError> {
    let track = load_track(&state, id).await?;
    let text = tokio::task::spawn_blocking(move || {
        metadata::read_lyrics(&state.music.file_path(&track.source_path)?)
    })
    .await
    .map_err(|e| ApiError::internal(format!("歌詞の読み取りが中断されました: {e}")))??;
    Ok(Json(Lyrics { text }))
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

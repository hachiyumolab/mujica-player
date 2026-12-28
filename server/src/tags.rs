//! 曲のタグの書き換え（ジャンル）。音楽フォルダの音声ファイルに書く。
//!
//! 音を変えないことと、書きかけを残さないことを優先する。
//! - MP3 の ID3v2.3・2.4 は、ジャンル（TCON）のバイトだけを差し替え、ほかのタグと音声はそのまま残す。
//!   Lofty で書くと、変えていないタグの文字コードなども書き直されるため。
//! - ほかの形式は Lofty で書き、置き換える前に、音声のデータが元と同じかを ffmpeg で確かめる。
//! - 新しい中身を別のファイルに書き切ってから、元のファイルと置き換える（`MusicDir::replace`）。

use std::io::Cursor;
use std::path::Path as FilePath;

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use lofty::config::WriteOptions;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::probe::Probe;
use lofty::tag::{Accessor, Tag};
use serde::Deserialize;

use crate::analysis;
use crate::api::{import_source_path, load_track, AppState};
use crate::database;
use crate::error::ApiError;
use crate::metadata;
use crate::models::Track;
use crate::music::MusicDir;
use crate::transcode::ffmpeg_command;

const MAX_GENRE_CHARS: usize = 500;
const ID3_HEADER: usize = 10; // ID3v2 のヘッダーと、フレームのヘッダーの長さ（どちらも 10 バイト）

/// 同時に書き換えるのは 1 曲だけ（曲を丸ごとメモリに読むため）
static TURN: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[derive(Deserialize)]
pub struct EditGenre {
    /// 新しいジャンル。複数は「; 」で区切る。空なら、ジャンルを消す
    genre: String,
    /// 編集を始めたときのジャンル。ファイルの今のジャンルと違えば、書き換えない
    base_genre: Option<String>,
}

pub async fn edit_genre(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(request): Json<EditGenre>,
) -> Result<Json<Track>, ApiError> {
    let genre = request.genre.trim().to_owned();
    if genre.chars().count() > MAX_GENRE_CHARS || genre.chars().any(char::is_control) {
        return Err(ApiError::bad_request("invalid_genre", "ジャンルは、改行のない 500 文字以内で指定してください"));
    }
    let base = request.base_genre.unwrap_or_default().trim().to_owned();
    let _turn = TURN.lock().await;
    let track = load_track(&state, id).await?;
    let (db, first_id, first_path) = (state.database_path.clone(), track.id.clone(), track.source_path.clone());
    let copies = tokio::task::spawn_blocking(move || database::same_content(&db, &first_id, &first_path))
        .await
        .map_err(interrupted)??;
    for (id, source_path) in copies {
        let (music, path, genre, base) = (state.music.clone(), source_path.clone(), genre.clone(), base.clone());
        let written = tokio::task::spawn_blocking(move || rewrite(&music, &path, &genre, &base)).await.map_err(interrupted)?;
        // 書けなかったときも読み直し、ほかのアプリで変わったジャンルを画面に反映できるようにする
        let updated = import_source_path(state.clone(), source_path.clone(), Some((id.clone(), source_path))).await;
        written?;
        let (db, old, new) = (state.database_path.clone(), track.content_hash.clone(), updated?.content_hash);
        if let (Some(old), Some(new)) = (old, new) {
            tokio::task::spawn_blocking(move || analysis::keep_for_same_audio(&database::open(&db)?, &id, &old, &new))
                .await
                .map_err(interrupted)??;
        }
    }
    Ok(Json(load_track(&state, track.id).await?))
}

fn interrupted(e: tokio::task::JoinError) -> ApiError {
    ApiError::internal(format!("タグの書き換えが中断されました: {e}"))
}

fn unsafe_to_write(reason: impl std::fmt::Display) -> ApiError {
    ApiError::unprocessable("tag_not_writable", format!("このファイルのタグは、安全に書き換えられません: {reason}"))
}

fn rewrite(music: &MusicDir, source_path: &str, genre: &str, base: &str) -> Result<(), ApiError> {
    let real = music.file_path(source_path)?;
    let seen = std::fs::metadata(&real).map_err(crate::music::SourceError::from)?;
    let before = std::fs::read(&real).map_err(crate::music::SourceError::from)?;
    let current = metadata::read_genre(&before)?;
    if current == genre {
        return Ok(());
    }
    if current != base {
        return Err(ApiError::new(StatusCode::CONFLICT, "genre_changed", "ジャンルがほかの場所で変更されています"));
    }
    let spliced = splice_genre(&before, genre).filter(|after| metadata::read_genre(after).is_ok_and(|read| read == genre));
    let check_audio = spliced.is_none(); // 差し替えたものは、音声のバイトを写しただけなので確かめない
    let after = match spliced {
        Some(after) => after,
        None => write_with_lofty(&before, genre)?,
    };
    if metadata::read_genre(&after)? != genre {
        return Err(unsafe_to_write("書いたジャンルを読み取れません"));
    }
    music.replace(&real, &after, &seen, |written| {
        if check_audio && audio_digest(&real)? != audio_digest(written)? {
            return Err(unsafe_to_write("音声のデータが変わってしまいます"));
        }
        Ok(())
    })
}

/// MP3 の先頭の ID3v2.3・2.4 タグの、ジャンルだけを差し替える。余白に収まれば、音声の位置も変わらない。
/// 圧縮・拡張ヘッダー・古い版・壊れているなど、素直な形でないタグは None
fn splice_genre(file: &[u8], genre: &str) -> Option<Vec<u8>> {
    let header = file.get(..ID3_HEADER)?;
    let version = header[3];
    if !header.starts_with(b"ID3") || !matches!(version, 3 | 4) || header[5] != 0 {
        return None;
    }
    let old_len = syncsafe(&header[6..])?;
    let tag = file.get(ID3_HEADER..ID3_HEADER + old_len)?;
    let audio = &file[ID3_HEADER + old_len..];

    let mut frame = genre_frame(version, genre)?;
    let mut frames = Vec::with_capacity(old_len + frame.len());
    let mut at = 0;
    while at < tag.len() && tag[at] != 0 {
        let head = tag.get(at..at + ID3_HEADER)?;
        if !head[..4].iter().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit()) {
            return None;
        }
        let size = if version == 4 { syncsafe(&head[4..8])? } else { u32::from_be_bytes(head[4..8].try_into().ok()?) as usize };
        let end = (at + ID3_HEADER).checked_add(size)?;
        let whole = tag.get(at..end)?;
        // 今あるジャンルの場所に、新しいジャンルを 1 つだけ置く
        frames.extend(if &head[..4] == b"TCON" { std::mem::take(&mut frame) } else { whole.to_vec() });
        at = end;
    }
    if tag[at..].iter().any(|b| *b != 0) {
        return None;
    }
    frames.extend(frame); // ジャンルが無かった曲は、最後に足す
    frames.resize(frames.len().max(old_len), 0);

    let mut out = Vec::with_capacity(ID3_HEADER + frames.len() + audio.len());
    out.extend(&header[..6]);
    out.extend(to_syncsafe(frames.len())?);
    out.extend(frames);
    out.extend(audio);
    Some(out)
}

/// ジャンルのフレーム。2.3 は UTF-16、2.4 は UTF-8 で書く。空のジャンルは、フレームを置かない
fn genre_frame(version: u8, genre: &str) -> Option<Vec<u8>> {
    if genre.is_empty() {
        return Some(Vec::new());
    }
    let body: Vec<u8> = if version == 4 {
        [&[3], genre.as_bytes()].concat()
    } else {
        std::iter::once(1).chain([0xfeff].into_iter().chain(genre.encode_utf16()).chain([0]).flat_map(u16::to_le_bytes)).collect()
    };
    let size = if version == 4 { to_syncsafe(body.len())? } else { u32::try_from(body.len()).ok()?.to_be_bytes() };
    Some([b"TCON".as_slice(), &size, &[0, 0], &body].concat())
}

/// ID3v2 の長さ（1 バイトに 7 ビットずつ入れた 4 バイト）
fn syncsafe(bytes: &[u8]) -> Option<usize> {
    bytes.get(..4)?.iter().try_fold(0, |size, b| (*b < 0x80).then_some(size << 7 | usize::from(*b)))
}

fn to_syncsafe(size: usize) -> Option<[u8; 4]> {
    (size < 1 << 28).then(|| [21, 14, 7, 0].map(|shift| (size >> shift & 0x7f) as u8))
}

fn write_with_lofty(before: &[u8], genre: &str) -> Result<Vec<u8>, ApiError> {
    let mut file = Probe::new(Cursor::new(before)).guess_file_type().map_err(unsafe_to_write)?.read().map_err(unsafe_to_write)?;
    if file.primary_tag().is_none() {
        file.insert_tag(Tag::new(file.primary_tag_type()));
    }
    let tag = file.primary_tag_mut().ok_or_else(|| unsafe_to_write("タグを付けられない形式です"))?;
    if genre.is_empty() {
        tag.remove_genre();
    } else {
        tag.set_genre(genre.to_owned());
    }
    let mut out = Cursor::new(before.to_vec());
    file.save_to(&mut out, WriteOptions::default()).map_err(unsafe_to_write)?;
    Ok(out.into_inner())
}

/// 音声のデータ（変換せずに取り出したもの）のハッシュ。タグは含まない
fn audio_digest(path: &FilePath) -> Result<Vec<u8>, ApiError> {
    let output = std::process::Command::new(ffmpeg_command())
        .args(["-nostdin", "-v", "error", "-i"])
        .arg(path)
        .args(["-map", "0:a:0", "-c", "copy", "-f", "md5", "-"])
        .output()
        .map_err(|e| unsafe_to_write(format!("音声を確かめる ffmpeg を起動できません（{e}）")))?;
    if !output.status.success() || output.stdout.is_empty() {
        return Err(unsafe_to_write("音声を確かめられません"));
    }
    Ok(output.stdout)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::uploads::tests::{silent_wav, workspace};
    use rusqlite::Connection;

    fn utf16(text: &str) -> Vec<u8> {
        [&[1, 0xff, 0xfe][..], &text.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect::<Vec<_>>()].concat()
    }

    fn frame(id: &str, body: &[u8]) -> Vec<u8> {
        [id.as_bytes(), &(body.len() as u32).to_be_bytes(), &[0, 0], body].concat()
    }

    fn audio() -> Vec<u8> {
        // 128kbps・44.1kHz の無音のフレーム（417 バイト）
        std::iter::repeat_n([&[0xff, 0xfb, 0x90, 0x64][..], &[0; 413]].concat(), 8).flatten().collect()
    }

    /// ID3v2.3 のタグを付けた MP3。ジャンルの前後に、アプリが読まないタグも置く
    fn mp3(genre: Option<&str>, padding: usize) -> Vec<u8> {
        let mut tag = [frame("TIT2", &utf16("題名")), frame("PRIV", b"other\0\x01\x02")].concat();
        if let Some(genre) = genre {
            tag.extend(frame("TCON", &utf16(genre)));
        }
        tag.extend(frame("TXXX", &[utf16("memo"), "メモ".encode_utf16().flat_map(u16::to_be_bytes).collect()].concat()));
        tag.resize(tag.len() + padding, 0);
        [b"ID3\x03\0\0".as_slice(), &to_syncsafe(tag.len()).unwrap(), &tag, &audio()].concat()
    }

    #[test]
    fn ジャンルだけを差し替え_ほかのバイトは変えない() {
        let before = mp3(Some("Rock"), 200);
        let after = splice_genre(&before, "ロック; Anime").unwrap();
        assert_eq!(metadata::read_genre(&after).unwrap(), "ロック; Anime");
        assert_eq!(after.len(), before.len(), "余白に収まれば、音声の位置は変わらない");
        // 同じ中身を、はじめからこのジャンルで作ったものと等しい（余白の長さだけが違う）
        assert_eq!(after, mp3(Some("ロック; Anime"), 200 - 2 * ("ロック; Anime".chars().count() - 4)));
        assert_eq!(splice_genre(&after, "Rock").unwrap(), before, "元のジャンルに戻すと、元のファイルと同じになる");

        // 余白に収まらなければ、タグを伸ばす
        let grown = splice_genre(&mp3(Some("Rock"), 0), "Electronic").unwrap();
        assert_eq!(grown, mp3(Some("Electronic"), 0));
        // ジャンルを消す・無い曲に付ける
        let removed = splice_genre(&before, "").unwrap();
        assert_eq!(metadata::read_genre(&removed).unwrap(), "");
        assert!(!removed.windows(4).any(|w| w == b"TCON") && removed.ends_with(&audio()));
        let added = splice_genre(&mp3(None, 0), "Jazz").unwrap();
        assert_eq!(metadata::read_genre(&added).unwrap(), "Jazz");
        assert!(added.ends_with(&audio()));
    }

    #[test]
    fn 版の新しいタグは_その書き方で差し替える() {
        let long = "長いジャンルの名前".repeat(8); // 128 バイトを超え、長さの書き方の違い（7 ビットずつ）が出る
        let title = [b"TIT2".as_slice(), &to_syncsafe(4).unwrap(), &[0, 0], b"\x03abc"].concat();
        let before = [b"ID3\x04\0\0".as_slice(), &to_syncsafe(title.len()).unwrap(), &title, &audio()].concat();
        let after = splice_genre(&before, &long).unwrap();
        assert_eq!(metadata::read_genre(&after).unwrap(), long);
        assert_eq!(splice_genre(&after, "").unwrap()[ID3_HEADER..][..title.len()], title);
    }

    #[test]
    fn 素直な形でないタグは差し替えない() {
        let good = mp3(Some("Rock"), 10);
        let changed = |at: usize, value: u8| {
            let mut bytes = good.clone();
            bytes[at] = value;
            splice_genre(&bytes, "Jazz")
        };
        assert!(changed(3, 2).is_none(), "古い版");
        assert!(changed(5, 0x80).is_none(), "非同期化などの指定");
        assert!(changed(ID3_HEADER + 4, 0x7f).is_none(), "フレームの長さが、タグを超える");
        assert!(changed(ID3_HEADER, b'?').is_none(), "フレームの名前が壊れている");
        assert!(splice_genre(&good[..40], "Jazz").is_none(), "途中で切れている");
        assert!(splice_genre(&audio(), "Jazz").is_none(), "タグが無い");
    }

    async fn registered(state: &AppState, music: &FilePath, name: &str, bytes: &[u8]) -> Track {
        std::fs::write(music.join(name), bytes).unwrap();
        import_source_path(state.clone(), name.into(), None).await.unwrap()
    }

    async fn edit(state: &AppState, id: &str, genre: &str, base: &str) -> Result<Track, ApiError> {
        let request = EditGenre { genre: genre.into(), base_genre: (!base.is_empty()).then(|| base.into()) };
        edit_genre(State(state.clone()), Path(id.into()), Json(request)).await.map(|Json(track)| track)
    }

    #[tokio::test]
    async fn ジャンルを変えると_同じ曲のまま_記録と解析結果を引き継ぐ() {
        let (_dir, music, state) = workspace();
        let before = registered(&state, &music, "a.mp3", &mp3(Some("Rock"), 100)).await;
        let copy = registered(&state, &music, "copy.mp3", &mp3(Some("Rock"), 100)).await;
        let old = before.content_hash.clone().unwrap();
        {
            let c = Connection::open(&*state.database_path).unwrap();
            c.execute("INSERT INTO listening_sync VALUES ('star', ?1, ?2, 5, 1)", [format!("hash:{old}"), format!(r#"{{"id":"{}","contentHash":"{old}"}}"#, before.id)]).unwrap();
            c.execute("INSERT INTO track_analysis(track_id, stamp, version, data, updated_at) VALUES (?1, ?2, 1, x'00', 0)", [&before.id, &old]).unwrap();
        }
        let after = edit(&state, &before.id, " Rock; Anime ", "Rock").await.unwrap();
        assert_eq!((after.id.as_str(), after.genre.as_deref()), (before.id.as_str(), Some("Rock; Anime")));
        let new = after.content_hash.clone().unwrap();
        assert_ne!(new, old);
        assert_eq!(std::fs::read(music.join("a.mp3")).unwrap(), std::fs::read(music.join("copy.mp3")).unwrap(), "同じ中身の曲も、一緒に変わる");
        assert_eq!(load_track(&state, copy.id).await.unwrap().content_hash.as_deref(), Some(new.as_str()));
        {
            let c = Connection::open(&*state.database_path).unwrap();
            let stars: Vec<(String, bool)> = c.prepare("SELECT key, value IS NOT NULL FROM listening_sync ORDER BY key").unwrap()
                .query_map([], |row| Ok((row.get(0)?, row.get(1)?))).unwrap().map(Result::unwrap).collect();
            assert!(stars.contains(&(format!("hash:{new}"), true)) && stars.contains(&(format!("hash:{old}"), false)), "{stars:?}");
            assert_eq!(c.query_row("SELECT stamp FROM track_analysis WHERE track_id = ?1", [&before.id], |row| row.get::<_, String>(0)).unwrap(), new);
        }
        assert_eq!(std::fs::read_dir(&music).unwrap().count(), 2, "一時ファイルは残らない");

        let undone = edit(&state, &before.id, "Rock", "Rock; Anime").await.unwrap();
        assert_eq!(undone.content_hash, Some(old), "元に戻すと、元のファイルと同じになる");
        assert_eq!(edit(&state, &before.id, "", "Rock").await.unwrap().genre, None);
    }

    #[tokio::test]
    async fn ほかの場所で変わったジャンルは上書きせず_一覧だけを新しくする() {
        let (_dir, music, state) = workspace();
        let track = registered(&state, &music, "a.mp3", &mp3(Some("Rock"), 0)).await;
        let theirs = mp3(Some("Jazz"), 0);
        std::fs::write(music.join("a.mp3"), &theirs).unwrap();
        assert_eq!(edit(&state, &track.id, "Anime", "Rock").await.unwrap_err().code(), "genre_changed");
        assert_eq!(std::fs::read(music.join("a.mp3")).unwrap(), theirs);
        assert_eq!(load_track(&state, track.id.clone()).await.unwrap().genre.as_deref(), Some("Jazz"));
        for bad in ["a\nb".to_owned(), "長".repeat(MAX_GENRE_CHARS + 1)] {
            assert_eq!(edit(&state, &track.id, &bad, "Jazz").await.unwrap_err().code(), "invalid_genre");
        }
    }

    // MP3 以外は Lofty で書き、音声が変わっていないことを ffmpeg で確かめる
    #[tokio::test]
    async fn ほかの形式でも書ける() {
        if std::process::Command::new(ffmpeg_command()).arg("-version").output().map(|o| !o.status.success()).unwrap_or(true) {
            eprintln!("ffmpeg が無いので、このテストは飛ばします");
            return;
        }
        let (_dir, music, state) = workspace();
        let track = registered(&state, &music, "a.wav", &silent_wav(1)).await;
        let digest = audio_digest(&music.join("a.wav")).unwrap();
        assert_eq!(edit(&state, &track.id, "環境音", "").await.unwrap().genre.as_deref(), Some("環境音"));
        assert_eq!(audio_digest(&music.join("a.wav")).unwrap(), digest);
        assert_eq!(edit(&state, &track.id, "", "環境音").await.unwrap().genre, None);
    }
}

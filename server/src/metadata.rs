use std::path::Path;

use lofty::config::ParseOptions;
use lofty::file::{AudioFile, TaggedFile, TaggedFileExt};
use lofty::picture::PictureType;
use lofty::probe::Probe;
use lofty::tag::{Accessor, ItemKey};

use crate::error::ApiError;

#[derive(Debug)]
pub struct AudioMetadata {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album_artist: Option<String>,
    // 作曲者。複数のときはアーティストと同じく「; 」で区切って書かれている
    pub composer: Option<String>,
    pub album: Option<String>,
    pub genre: Option<String>,
    pub year: Option<u32>,
    pub track_number: Option<u32>,
    pub disc_number: Option<u32>,
    pub duration_ms: u64,
    pub format: String,
    pub bitrate_kbps: Option<u32>,
    pub sample_rate_hz: Option<u32>,
    pub channels: Option<u8>,
    pub file_size: u64,
    pub cover: Option<(&'static str, Vec<u8>)>,
}

// ジャケットとして受け付ける大きさ。高い解像度の画像は 5MB を超えることがある
// （一覧や画面には、縮小した版を配るので、元の画像が大きくても表示は重くならない）
const MAX_COVER_BYTES: usize = 10 * 1024 * 1024;

fn open(path: &Path, options: ParseOptions) -> Result<TaggedFile, ApiError> {
    Probe::open(path)
        .map_err(|e| {
            ApiError::unprocessable(
                "unsupported_audio",
                format!("音声形式を判定できません: {e}"),
            )
        })?
        .options(options)
        .guess_file_type()
        .map_err(|e| {
            ApiError::unprocessable(
                "unsupported_audio",
                format!("音声形式を判定できません: {e}"),
            )
        })?
        .read()
        .map_err(|e| {
            ApiError::unprocessable(
                "invalid_audio",
                format!("音声ファイルを解析できません: {e}"),
            )
        })
}

/// 歌詞だけを読む。長さの計算とジャケットの取り出しを省くので、曲の情報をすべて読むより軽い。
/// MP3 などは USLT、M4A は ©lyr、FLAC と Ogg は UNSYNCEDLYRICS と LYRICS を見る
pub fn read_lyrics(path: &Path) -> Result<Option<String>, ApiError> {
    let tagged = open(path, ParseOptions::new().read_properties(false).read_cover_art(false))?;
    let lyrics = tagged
        .tags()
        .iter()
        .flat_map(|tag| [ItemKey::UnsyncLyrics, ItemKey::Lyrics].map(|key| tag.get_string(key)))
        .flatten()
        .find(|text| !text.trim().is_empty())
        .map(str::to_owned);
    Ok(lyrics)
}

/// 音声ファイルの中身から、ジャンルだけを読む。無ければ空文字（前後の空白は除く）
pub fn read_genre(bytes: &[u8]) -> Result<String, ApiError> {
    let unreadable = |e| ApiError::unprocessable("invalid_audio", format!("音声ファイルを解析できません: {e}"));
    let tagged = Probe::new(std::io::Cursor::new(bytes))
        .options(ParseOptions::new().read_properties(false).read_cover_art(false))
        .guess_file_type()
        .map_err(|e| unreadable(e.into()))?
        .read()
        .map_err(unreadable)?;
    let tag = tagged.primary_tag().or_else(|| tagged.first_tag());
    Ok(tag.and_then(|value| value.genre()).unwrap_or_default().trim().to_owned())
}

pub fn read(path: &Path) -> Result<AudioMetadata, ApiError> {
    let tagged = open(path, ParseOptions::new())?;
    let tag = tagged.primary_tag().or_else(|| tagged.first_tag());
    let cover = tagged
        .tags()
        .iter()
        .flat_map(|tag| tag.pictures())
        .filter_map(|picture| {
            let bytes = picture.data();
            if bytes.len() > MAX_COVER_BYTES {
                return None;
            }
            let mime = cover_mime(bytes)?;
            Some((picture.pic_type() != PictureType::CoverFront, mime, bytes))
        })
        .min_by_key(|(other, _, _)| *other)
        .map(|(_, mime, bytes)| (mime, bytes.to_vec()));
    let properties = tagged.properties();
    let file_size = std::fs::metadata(path)
        .map_err(|e| ApiError::internal(format!("一時ファイル情報を読めません: {e}")))?
        .len();

    Ok(AudioMetadata {
        title: tag.and_then(|value| value.title().map(|text| text.into_owned())),
        artist: tag.and_then(|value| value.artist().map(|text| text.into_owned())),
        album_artist: tag
            .and_then(|value| value.get_string(ItemKey::AlbumArtist).map(str::to_owned)),
        composer: tag.and_then(|value| value.get_string(ItemKey::Composer).map(str::to_owned)),
        album: tag.and_then(|value| value.album().map(|text| text.into_owned())),
        genre: tag.and_then(|value| value.genre().map(|text| text.into_owned())),
        year: tag.and_then(|value| {
            value.date().map(|date| u32::from(date.year)).or_else(|| {
                [ItemKey::Year, ItemKey::ReleaseDate]
                    .into_iter()
                    .filter_map(|key| value.get_string(key))
                    .find_map(|text| text.trim().get(..4)?.parse().ok())
            })
        }),
        track_number: tag.and_then(|value| value.track()),
        disc_number: tag.and_then(|value| value.disk()),
        duration_ms: properties.duration().as_millis().min(u128::from(u64::MAX)) as u64,
        format: format!("{:?}", tagged.file_type()),
        bitrate_kbps: properties.overall_bitrate(),
        sample_rate_hz: properties.sample_rate(),
        channels: properties.channels(),
        file_size,
        cover,
    })
}

// 埋め込みジャケットの画像の種類を、中身の先頭の印（マジックナンバー）で決める。
// タグに書かれた種類（MIME）は見ない。タグを付けるソフトが間違えることがあり
// （例：中身は JPEG なのに「image/png」と書く）、それを理由に捨てると、ジャケットが出ない曲が増えるため。
// JPEG と PNG 以外は、ブラウザで表示できるとは限らないので受け付けない。
pub fn cover_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("image/jpeg")
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::{cover_mime, read_lyrics};

    // 歌詞の項目（USLT）が並んだ、最小の MP3 を作る。文字は、よく使われる UTF-16
    fn mp3_with_lyrics(texts: &[&str]) -> Vec<u8> {
        let utf16 = |text: &str| -> Vec<u8> { [0xfeff].into_iter().chain(text.encode_utf16()).flat_map(u16::to_le_bytes).collect() };
        let mut frames = Vec::new();
        for text in texts {
            let mut body = b"\x01jpn".to_vec(); // 文字の種類（UTF-16）と言語
            body.extend(utf16("\0")); // 説明は空
            body.extend(utf16(text));
            frames.extend(b"USLT");
            frames.extend((body.len() as u32).to_be_bytes());
            frames.extend([0, 0]);
            frames.extend(body);
        }
        let size = frames.len();
        let mut bytes = vec![b'I', b'D', b'3', 3, 0, 0, 0, 0, (size >> 7) as u8, (size & 0x7f) as u8];
        bytes.extend(frames);
        for _ in 0..8 {
            // 128kbps・44.1kHz の無音のフレーム（417 バイト）
            bytes.extend([0xff, 0xfb, 0x90, 0x64]);
            bytes.extend([0u8; 413]);
        }
        bytes
    }

    #[test]
    fn 歌詞は改行と空行をそのまま読み_空の歌詞は無いものとして扱う() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("song.mp3");
        let read = |texts: &[&str]| {
            std::fs::write(&file, mp3_with_lyrics(texts)).unwrap();
            read_lyrics(&file).unwrap()
        };
        assert_eq!(read(&["一行目\r\n二行目\r\n\r\n次の段"]).as_deref(), Some("一行目\r\n二行目\r\n\r\n次の段"));
        assert_eq!(read(&[]), None);
        assert_eq!(read(&[" \n "]), None);
        assert_eq!(read(&["", "二つ目に入っている歌詞"]).as_deref(), Some("二つ目に入っている歌詞"));
    }

    #[test]
    fn cover_type_is_decided_by_the_image_bytes() {
        assert_eq!(cover_mime(&[0xff, 0xd8, 0xff, 0xe0, 0, 0]), Some("image/jpeg"));
        assert_eq!(cover_mime(b"\x89PNG\r\n\x1a\n\0\0"), Some("image/png"));
    }

    #[test]
    fn other_or_broken_images_are_not_used() {
        // GIF・WebP・壊れたデータ・空は、表示できるとは限らないので使わない
        assert_eq!(cover_mime(b"GIF89a"), None);
        assert_eq!(cover_mime(b"RIFF\0\0\0\0WEBP"), None);
        assert_eq!(cover_mime(&[0xff, 0xd8]), None);
        assert_eq!(cover_mime(&[]), None);
    }
}

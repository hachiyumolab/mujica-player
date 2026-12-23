// 再生中の曲の歌詞を読み込む。サーバーの曲はサーバーに頼み、端末にある曲はファイルのタグから読む。
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useLibrary } from "../library/LibraryContext";
import { fetchLyrics } from "../qiDrive/client";
import type { QueueItem } from "./PlayerContext";
import { tidyLyrics } from "./lyricsText";
import { localPathOf, serverAudioOf } from "./profileStore";

async function readLyrics(src: string): Promise<string | null> {
  const path = localPathOf(src);
  if (path) return invoke<string | null>("local_lyrics", { path });
  const server = serverAudioOf(src);
  return server && (await fetchLyrics(server.base, server.id)).text;
}

/** text が null なら、歌詞の無い曲。failed は読み込みの失敗 */
export type Lyrics = { trackId: string; text: string | null; failed: boolean };

/** lyrics が null の間は読み込み中 */
export function useLyrics(track: QueueItem | null): { lyrics: Lyrics | null; retry: () => void } {
  const { demo } = useLibrary();
  const [loaded, setLoaded] = useState<Lyrics | null>(null);
  const [attempt, setAttempt] = useState(0);
  const id = track?.id;
  useEffect(() => {
    if (!track) return;
    let current = true;
    const finish = (text: string | null, failed: boolean) => { if (current) setLoaded({ trackId: track.id, text, failed }); };
    (demo ? Promise.resolve(null) : readLyrics(track.src())).then((text) => finish(tidyLyrics(text), false), () => finish(null, true));
    return () => { current = false; };
    // 同じ曲のまま track が作り直されても（一覧の更新など）、読み直さない
  }, [id, demo, attempt]);
  const retry = useCallback(() => {
    setLoaded(null);
    setAttempt((n) => n + 1);
  }, []);
  // 曲が替わってから次の歌詞が届くまで、前の曲の歌詞を出さない
  return { lyrics: loaded?.trackId === id ? loaded : null, retry };
}

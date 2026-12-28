// 歌詞の編集専用の再生。キュー・曲のつなぎ・再生履歴には触れない。
// 時刻を正しく付けるため、位置は画面の表示からではなく、再生器から直接読む。
import { useCallback, useEffect, useRef, useState } from "react";
import { applyAudioOutput } from "./audioOutput";
import { usePlayer, usePlayerLive } from "./PlayerContext";

const RATES = [1, 0.75, 0.5];
export type EditorAudio = ReturnType<typeof useEditorAudio>;

/** start は、最初の再生位置（秒）。duration は、音声を読み込むまで使う曲の長さ */
export function useEditorAudio(start: number, duration: number, onFailed: () => void) {
  const [audio, setAudio] = useState<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [length, setLength] = useState(duration);
  const pending = useRef<number | null>(start); // 音声の情報が届く前に動かした位置。届いたら合わせる

  // 聴いていた曲は一時停止し、編集している間は鳴らさない（位置は残るので、戻ったら続きから再生できる）
  const { isPlaying, pause } = usePlayer();
  const { volume } = usePlayerLive();
  useEffect(() => { if (isPlaying) pause(); }, [isPlaying, pause]);
  useEffect(() => {
    document.documentElement.dataset.lyricsEdit = "1"; // キーと OS のメディアキーで、元のプレーヤーを動かさない（gamePlaying.ts）
    return () => { delete document.documentElement.dataset.lyricsEdit; };
  }, []);
  useEffect(() => { if (audio) void applyAudioOutput(); }, [audio]); // 選んだ出力先で鳴らす
  useEffect(() => { if (audio) audio.volume = volume; }, [audio, volume]);

  const position = useCallback(() => pending.current ?? audio?.currentTime ?? 0, [audio]);
  const seek = useCallback((seconds: number) => {
    if (!audio) return;
    const to = Math.min(Math.max(0, seconds), Number.isFinite(audio.duration) ? audio.duration : Infinity);
    if (audio.readyState < HTMLMediaElement.HAVE_METADATA) {
      pending.current = to;
      audio.dispatchEvent(new Event("mujica-position")); // 表示だけ先に動かす
    } else audio.currentTime = to;
  }, [audio]);
  const play = useCallback(() => {
    // すぐ止めたとき（AbortError）は、失敗ではない
    audio?.play().catch((error: unknown) => { if (!(error instanceof DOMException && error.name === "AbortError")) onFailed(); });
  }, [audio, onFailed]);
  const toggle = useCallback(() => { if (audio?.paused) play(); else audio?.pause(); }, [audio, play]);
  const nextRate = () => {
    if (!audio) return;
    const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    audio.defaultPlaybackRate = audio.playbackRate = next; // 音の高さは、ブラウザーが保つ
    setRate(next);
  };

  return {
    audio, playing, rate, duration: length, position, seek, play, toggle, nextRate,
    props: {
      ref: setAudio,
      preload: "auto",
      "data-player-deck": "", // 出力先の切り替えと、D.P.G.K. モードの対象にする
      onPlay: () => setPlaying(true),
      onPause: () => setPlaying(false),
      onEnded: () => setPlaying(false),
      onLoadedMetadata: () => {
        if (!audio) return;
        if (audio.duration > 0 && Number.isFinite(audio.duration)) setLength(audio.duration);
        if (pending.current) audio.currentTime = pending.current;
        pending.current = null;
      },
    },
  };
}

/** 再生位置から決まる値（歌っている行・表示する秒数）。描画のたびに再生器を読み、値が変わったときだけ描き直す */
export function useAtPosition({ audio, playing, position }: EditorAudio, read: (seconds: number) => number): number {
  const latest = useRef(read);
  latest.current = read;
  const [value, setValue] = useState(() => read(position()));
  useEffect(() => {
    if (!audio) return;
    let frame = 0;
    const update = () => setValue(latest.current(position()));
    const loop = () => {
      update();
      frame = requestAnimationFrame(loop);
    };
    if (playing) loop();
    else update();
    const events = ["seeking", "seeked", "loadedmetadata", "mujica-position"];
    events.forEach((name) => audio.addEventListener(name, update));
    return () => {
      cancelAnimationFrame(frame);
      events.forEach((name) => audio.removeEventListener(name, update));
    };
  }, [audio, playing, position, read]);
  return value;
}

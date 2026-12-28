// 歌詞の編集の、下の再生バー。再生位置と再生のボタンに、時刻を付ける操作を並べる。
import type { MouseEvent, PointerEvent } from "react";
import { t } from "../i18n";
import { PauseIcon, PlayIcon } from "../icons";
import type { EditLine } from "../player/lyricsEdit";
import { SeekRange } from "../player/SeekRange";
import { useAtPosition, type EditorAudio } from "../player/useEditorAudio";
import { useSeekDrag } from "../player/useSeekDrag";
import { formatTime } from "./playback";

/** 秒を「分:秒.十分の一秒」で表す（時刻を合わせる画面なので、1 秒より細かく見せる） */
export const formatTenths = (seconds: number) => {
  const tenths = Math.floor(seconds * 10 + 1e-6);
  return `${formatTime(Math.floor(tenths / 10))}.${tenths % 10}`;
};
const readTenths = (seconds: number) => Math.floor(seconds * 10) / 10;

export type TimingActions = { canStamp: boolean; canStepBack: boolean; onStamp: () => void; onStepBack: () => void; onInterlude: () => void };

/** timing が無いとき（歌詞の文字を直しているとき・スマホ）は、再生の操作だけを出す */
export function LyricsEditorBar({ player, lines, timing, hint }: { player: EditorAudio; lines: EditLine[]; timing: TimingActions | null; hint: string }) {
  const at = useAtPosition(player, readTenths);
  const { dragAt, props: drag } = useSeekDrag(player.seek);
  const shown = dragAt ?? at;
  return (
    <div className="lyed-bar" data-timing={timing ? "" : undefined}>
      <div className="lyed-seek">
        <span className="pl-time">{formatTenths(shown)}</span>
        <div className="lyed-track">
          <div className="lyed-ticks" aria-hidden="true">
            {lines.map((line, i) => line.time !== null && <i key={i} style={{ left: `${Math.min(100, (line.time / Math.max(player.duration, 0.1)) * 100)}%` }} />)}
          </div>
          <SeekRange at={shown} duration={player.duration} drag={drag} />
        </div>
        <span className="pl-time">{formatTime(player.duration)}</span>
      </div>
      <div className="lyed-controls">
        {timing && <button type="button" className="btn lyed-back" disabled={!timing.canStepBack} onClick={timing.onStepBack}>{t("lyricsEdit.stepBack")}<kbd>⌫</kbd></button>}
        <button type="button" className="pl-btn pl-play" onClick={player.toggle} aria-label={t(player.playing ? "player.pause" : "player.play")}>
          {player.playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        {timing && <>
          <button type="button" className="btn" disabled={!player.playing} title={t("lyricsEdit.interludeHint")} onClick={timing.onInterlude}>{t("lyricsEdit.addInterlude")}</button>
          <button type="button" className="btn lyed-rate" onClick={player.nextRate}>{t("lyricsEdit.rate", { rate: String(player.rate) })}</button>
          <button type="button" className="btn primary lyed-stamp" disabled={!timing.canStamp}
            // 触れた瞬間の時刻を付ける。click は離したときに届くので、押していた分だけ遅れる。キーで押したとき（detail が 0）だけ click で受ける
            onPointerDown={(e: PointerEvent) => { if (e.button === 0) timing.onStamp(); }}
            onClick={(e: MouseEvent) => { if (e.detail === 0) timing.onStamp(); }}>
            {t("lyricsEdit.stamp")}<kbd>Enter</kbd>
          </button>
        </>}
      </div>
      {hint && <p className="lyed-hint" role="status">{hint}</p>}
    </div>
  );
}

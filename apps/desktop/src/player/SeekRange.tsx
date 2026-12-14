// 再生位置のバー（下のプレーヤーと再生画面で共通）。at は表示する位置（動かしている間は、指の位置）
import type { CSSProperties } from "react";
import { t } from "../i18n";
import { formatTime } from "../screens/playback";
import type { useSeekDrag } from "./useSeekDrag";

type Props = { at: number; duration: number; drag: ReturnType<typeof useSeekDrag>["props"]; disabled?: boolean };

export function SeekRange({ at, duration, drag, disabled }: Props) {
  const max = Math.max(duration, 0.1);
  const pct = Math.min(100, (at / max) * 100);
  return (
    <input
      type="range"
      className="pl-range pl-seek"
      min={0}
      max={max}
      step={0.1}
      value={Math.min(at, max)}
      disabled={disabled}
      style={{ "--pct": `${pct}%` } as CSSProperties}
      {...drag}
      aria-label={t("player.position")}
      aria-valuetext={`${formatTime(at)} / ${formatTime(duration)}`}
    />
  );
}

// リピートの状態の説明（ボタンのヒントに出す）
export const REPEAT_LABEL = {
  off: "player.repeatOff",
  all: "player.repeatAll",
  one: "player.repeatOne",
} as const;

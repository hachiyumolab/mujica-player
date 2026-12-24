import { useLayoutEffect, useRef } from "react";
import type { PointerEvent } from "react";
import { t } from "../i18n";
import { NextIcon, PrevIcon } from "../icons";
import { commandKey } from "../keyboard";
import { usePlayer } from "./PlayerContext";

const HOLD_MS = 500;
const REPEAT_MS = 350;
const SEEK_SECONDS = 5;

// 短押しは曲送り、長押しは同じ曲の中で再生位置を動かす。
export function TrackStepButton({ direction }: { direction: -1 | 1 }) {
  const { current, currentId, hasPrev, hasNext, prev, next, seekBy } = usePlayer();
  const backward = direction < 0;
  const canStep = backward ? hasPrev : hasNext;
  const action = backward ? "prev" : "next";
  const press = useRef<{ id: number; timer: number } | null>(null);
  const suppressClick = useRef(false);

  function stop(id?: number) {
    const active = press.current;
    if (!active || (id !== undefined && id !== active.id)) return;
    window.clearTimeout(active.timer);
    press.current = null;
  }

  useLayoutEffect(() => {
    const cancel = () => {
      if (press.current) suppressClick.current = true;
      stop();
    };
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", cancel);
    return () => {
      cancel();
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", cancel);
    };
  }, [current, currentId]);

  function start(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || !current) return;
    stop();
    suppressClick.current = false;
    const id = event.pointerId;
    event.currentTarget.setPointerCapture(id);
    const repeat = () => {
      const active = press.current;
      if (active?.id !== id) return;
      suppressClick.current = true;
      seekBy(direction * SEEK_SECONDS, true);
      if (press.current === active) active.timer = window.setTimeout(repeat, REPEAT_MS);
    };
    press.current = { id, timer: window.setTimeout(repeat, HOLD_MS) };
  }

  function cancelPointer(event: PointerEvent<HTMLButtonElement>) {
    if (press.current?.id !== event.pointerId) return;
    suppressClick.current = true;
    stop(event.pointerId);
  }

  return (
    <button
      type="button"
      className="pl-btn pl-track-step"
      disabled={!current && !canStep}
      data-dopa={action}
      aria-label={t(backward ? "player.prev" : "player.next")}
      title={t(backward ? "player.prevHint" : "player.nextHint", { key: commandKey(backward ? "←" : "→") })}
      onPointerDown={start}
      onPointerMove={(event) => {
        if (press.current?.id !== event.pointerId) return;
        const { left, top, right, bottom } = event.currentTarget.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) cancelPointer(event);
      }}
      onPointerUp={(event) => stop(event.pointerId)}
      onPointerCancel={cancelPointer}
      onLostPointerCapture={cancelPointer}
      onContextMenu={(event) => { if (press.current) event.preventDefault(); }}
      onClick={(event) => {
        // 長押しを離したときのクリックだけを無視し、キーボードからは通常どおり操作する。
        if (event.detail > 0 && suppressClick.current) return;
        if (canStep) (backward ? prev : next)();
      }}
    >
      {backward ? <PrevIcon /> : <NextIcon />}
    </button>
  );
}

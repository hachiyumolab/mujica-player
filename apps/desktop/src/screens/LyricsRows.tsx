// 歌詞の編集の、行の一覧。行を選んで、時刻を少しずつ直す。
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { TrashIcon } from "../icons";
import { FOLLOW_AGAIN_MS, scrollToLine } from "../player/Lyrics";
import { clearTime, disordered, lineAt, nudge, type LyricsDoc } from "../player/lyricsEdit";
import { useAtPosition, type EditorAudio } from "../player/useEditorAudio";
import { OverlayScrollbar } from "../OverlayScrollbar";
import { formatTenths } from "./LyricsEditorBar";

const STEP = 0.1; // 1 回に動かす秒数

export function LyricsRows({ doc, player, target, onRedo, onPick, onChange }: {
  doc: LyricsDoc;
  player: EditorAudio;
  target: number; // 次に時刻を付ける行
  onRedo?: () => void; // 選んでいる行を記録し直す（スマホでは時刻を付けられないので、渡さない）
  onPick: (line: number) => void;
  onChange: (next: LyricsDoc) => void;
}) {
  const { lines, cur } = doc;
  const [rest, setRest] = useState(false); // ずらすとき、後ろの行もまとめて動かすか
  const singing = useAtPosition(player, (seconds) => lineAt(lines, seconds));
  const wrong = disordered(lines);
  const list = useRef<HTMLOListElement>(null);
  const scrolledAt = useRef(-Infinity);
  const scrolled = () => { scrolledAt.current = performance.now(); };

  // 次に付ける行を追う。時刻のある行を聴いているときは、歌っている行を追う
  const follow = cur >= 0 && (lines[cur].time === null || !player.playing) ? cur : singing;
  useEffect(() => {
    const row = list.current?.children[follow];
    const box = list.current?.parentElement;
    if (row && box && performance.now() - scrolledAt.current >= FOLLOW_AGAIN_MS) scrollToLine(box, row);
  }, [follow]);

  const move = (delta: number) => {
    const next = nudge(doc, delta, rest);
    onChange(next);
    const time = next.lines[cur].time;
    if (player.playing && time !== null) player.seek(time - 1); // 直した所を、すぐ聴き直せるように
  };

  return (
    <div className="lyed-rows" onWheel={scrolled} onTouchMove={scrolled}>
      <ol ref={list}>
        {lines.map((line, i) => {
          const gap = !line.text.trim();
          if (gap && line.time === null) return <li key={i} className="lyed-gap" aria-hidden="true" />;
          const selected = i === cur;
          return (
            <li key={i} className={["lyed-row", selected && "on", i === target && "next", i === singing && "singing", gap && "interlude", wrong.has(i) && "wrong"].filter(Boolean).join(" ")}>
              <button type="button" className="lyed-line" aria-current={selected || undefined} onClick={() => {
                scrolled(); // 押した行は見えているので、動かさない
                onPick(i);
              }}>
                <span className="lyed-time">{line.time === null ? "–:––" : formatTenths(line.time)}</span>
                <span className="lyed-text">{gap ? t("lyricsEdit.interlude") : line.text}</span>
              </button>
              {wrong.has(i) && <p className="lyed-wrong">{t("lyricsEdit.outOfOrder")}</p>}
              {selected && line.time !== null && (
                <div className="lyed-fine">
                  <button type="button" className="btn" aria-label={t("lyricsEdit.earlier")} title={t("lyricsEdit.earlier")} onClick={() => move(-STEP)}>−0.1</button>
                  <button type="button" className="btn" aria-label={t("lyricsEdit.later")} title={t("lyricsEdit.later")} onClick={() => move(STEP)}>+0.1</button>
                  <div className="seg" role="group">
                    <button type="button" className={rest ? "" : "on"} aria-pressed={!rest} onClick={() => setRest(false)}>{t("lyricsEdit.onlyThis")}</button>
                    <button type="button" className={rest ? "on" : ""} aria-pressed={rest} onClick={() => setRest(true)}>{t("lyricsEdit.andAfter")}</button>
                  </div>
                  {onRedo && (gap
                    ? <button type="button" className="lyed-icon" aria-label={t("lyricsEdit.removeInterlude")} title={t("lyricsEdit.removeInterlude")} onClick={() => onChange(clearTime(doc))}><TrashIcon /></button>
                    : <button type="button" className="btn" onClick={onRedo}>{t("lyricsEdit.redo")}</button>)}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <OverlayScrollbar />
    </div>
  );
}

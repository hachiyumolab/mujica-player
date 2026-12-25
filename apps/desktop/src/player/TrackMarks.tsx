// 曲の評価（いいね・イマイチ・お気に入り）のボタン。押すたびに付ける・外すを切り替える。
// 付いていないときは線だけ、付いているときは塗りつぶす。付けた瞬間だけ弾む（D.P.G.K. では、光の演出も出る：DopagakiTrail）
import { notifyFailure, type Notify } from "../NoticeToast";
import { useState } from "react";
import { useLibrary } from "../library/LibraryContext";
import type { TrackMark } from "../listening/listeningData";
import { HeartIcon, ThumbsDownIcon, ThumbsUpIcon } from "../icons";
import { t } from "../i18n";
import { describeError } from "../qiDrive/errors";
import "./TrackMarks.css";

export const MARK_LABELS = {
  like: { on: "mark.unlike", off: "mark.like" },
  dislike: { on: "mark.undislike", off: "mark.dislike" },
  star: { on: "mark.unstar", off: "mark.star" },
} as const satisfies Record<TrackMark, { on: string; off: string }>;

export const MARK_ICONS = { like: ThumbsUpIcon, dislike: ThumbsDownIcon, star: HeartIcon } as const;
export const MARK_CHOICES = ["like", "dislike", "star"] as const;

export function MarkButton({ mark, trackId, className, tabIndex, onNotice }: {
  mark: TrackMark;
  trackId: string;
  className?: string;
  tabIndex?: number;
  onNotice?: Notify;
}) {
  const { byId, marks, canMark, toggleMark } = useLibrary();
  const on = marks[mark].has(trackId);
  const [pop, setPop] = useState(0); // 付けた回数（弾む動きを、押すたびに最初から動かす）
  const [busy, setBusy] = useState(false);
  const label = t(on ? MARK_LABELS[mark].on : MARK_LABELS[mark].off);
  const Icon = MARK_ICONS[mark];
  return (
    <button type="button" tabIndex={tabIndex} className={["mark", `mark-${mark}`, on && "on", className].filter(Boolean).join(" ")}
      data-dopa={mark} aria-pressed={on} aria-label={label} title={label} disabled={!canMark || busy || !byId.has(trackId)}
      // 曲の行の中に置くので、押したことを行の選択・再生に伝えない（触れたことは伝える。ここからも、行のスワイプや長押しを始められるように）
      onDoubleClick={(event) => event.stopPropagation()}
      onClick={async (event) => {
        event.stopPropagation();
        setBusy(true);
        try {
          if ((await toggleMark(mark, trackId)).on) setPop((n) => n + 1);
        } catch (error) {
          if (onNotice) notifyFailure(onNotice, t("lib.changeFailed", { error: describeError(String(error)) }));
        } finally {
          setBusy(false);
        }
      }}>
      <Icon key={pop} filled={on} className={pop && on ? "mark-pop" : undefined} />
    </button>
  );
}

// 印を並べる（choices を渡さなければ 3 つとも）
export function TrackMarks({ trackId, choices = MARK_CHOICES, className, tabIndex, onNotice }: {
  trackId: string;
  choices?: readonly TrackMark[];
  className?: string;
  tabIndex?: number;
  onNotice?: Notify;
}) {
  return (
    <span className={className ? `marks ${className}` : "marks"}>
      {choices.map((mark) => <MarkButton key={mark} mark={mark} trackId={trackId} tabIndex={tabIndex} onNotice={onNotice} />)}
    </span>
  );
}

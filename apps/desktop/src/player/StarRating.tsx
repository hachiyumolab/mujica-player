// 曲のスター（1〜5 個）。いいね・イマイチ・お気に入りとは別に付ける。
// 付いているスターの数をもう一度押すと外れる。マウスを乗せると、押したときのスターの数を先に見せる。
import { useState } from "react";
import { useLibrary } from "../library/LibraryContext";
import { MAX_STARS } from "../listening/starPoints";
import { StarIcon } from "../icons";
import { t } from "../i18n";
import { describeError } from "../qiDrive/errors";
import "./StarRating.css";

const CHOICES = Array.from({ length: MAX_STARS }, (_, i) => i + 1);

export function StarRating({ trackId, className, onNotice }: { trackId: string; className?: string; onNotice?: (text: string) => void }) {
  const { byId, stars, canMark, setStars } = useLibrary();
  const value = stars.get(trackId) ?? 0;
  // マウスを乗せているスターの数（0 は乗せていない）。曲ごとに持ち、曲が変わったら、前の曲の先読みを見せない
  const [hover, setHover] = useState({ trackId, count: 0 });
  const preview = hover.trackId === trackId ? hover.count : 0;
  const setPreview = (count: number) => setHover({ trackId, count });
  const [busy, setBusy] = useState(false);
  const shown = preview || value;
  async function choose(count: number) {
    // 外したあとは、マウスが乗ったままでも、先読みの塗りを消す（外れたことが見えるように）
    if (count === value) setPreview(0);
    setBusy(true);
    try {
      await setStars(trackId, count === value ? null : count);
    } catch (error) {
      onNotice?.(t("lib.changeFailed", { error: describeError(String(error)) }));
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className={className ? `star-rating ${className}` : "star-rating"} role="group" aria-label={t("stars.name")}
      onPointerLeave={() => setPreview(0)}
      // 曲の行の中に置くので、行の選択・長押し・再生に伝えない
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}>
      {CHOICES.map((count) => {
        const label = t(count === value ? "stars.unset" : "stars.set", { count });
        return (
          <button key={count} type="button" className={count <= shown ? "star on" : "star"} aria-pressed={count === value} data-dopa="rating" data-stars={count}
            aria-label={label} title={label} disabled={!canMark || busy || !byId.has(trackId)}
            // 先読みはマウスだけ。指で押すと「離れた」合図が来ず、塗りが残ってしまう
            onPointerEnter={(event) => { if (event.pointerType === "mouse") setPreview(count); }}
            onClick={(event) => { event.stopPropagation(); void choose(count); }}>
            <StarIcon filled={count <= shown} />
          </button>
        );
      })}
    </span>
  );
}

// 表の「スター」列に出す、付いているスターだけ（押せない見せ方。付け外しは、再生画面と「…」のメニューで）
export function StarsView({ count }: { count: number }) {
  return count > 0 ? (
    <span className="star-rating star-view" role="img" aria-label={t("stars.value", { count })}>
      {Array.from({ length: count }, (_, i) => <StarIcon key={i} filled />)}
    </span>
  ) : null;
}

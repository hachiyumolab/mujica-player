// 曲のスター（1〜5 個）。いいね・イマイチ・お気に入りとは別に付ける。
// 付いているスターの数をもう一度押すと外れる。マウスを乗せると、押したときのスターの数を先に見せる。
import { notifyFailure, type Notify } from "../NoticeToast";
import { useState } from "react";
import { useLibrary } from "../library/LibraryContext";
import { MAX_STARS } from "../listening/starPoints";
import { StarIcon } from "../icons";
import { t } from "../i18n";
import { describeError } from "../qiDrive/errors";
import "./StarRating.css";

const CHOICES = Array.from({ length: MAX_STARS }, (_, i) => i + 1);

// 星の列。owner は、先読みの塗りを持ち越さないための印（曲の ID など。変わったら、前の先読みを見せない）
export function StarButtons({ value, owner, label, disabled, dopa, className, onChoose }: {
  value: number;
  owner: string;
  label: (count: number) => string;
  disabled?: boolean;
  dopa?: string;
  className?: string;
  onChoose: (count: number) => void;
}) {
  const [hover, setHover] = useState({ owner, count: 0 }); // マウスを乗せているスターの数（0 は乗せていない）
  const setPreview = (count: number) => setHover({ owner, count });
  const shown = (hover.owner === owner && hover.count) || value;
  return (
    <span className={className ? `star-rating ${className}` : "star-rating"} role="group" aria-label={t("stars.name")}
      onPointerLeave={() => setPreview(0)}
      // 曲の行の中に置くので、行の選択・長押し・再生に伝えない
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}>
      {CHOICES.map((count) => (
        <button key={count} type="button" className={count <= shown ? "star on" : "star"} aria-pressed={count === value} data-dopa={dopa} data-stars={count}
          aria-label={label(count)} title={label(count)} disabled={disabled}
          // 先読みはマウスだけ。指で押すと「離れた」合図が来ず、塗りが残ってしまう
          onPointerEnter={(event) => { if (event.pointerType === "mouse") setPreview(count); }}
          onClick={(event) => {
            event.stopPropagation();
            // 外したあとは、マウスが乗ったままでも、先読みの塗りを消す（外れたことが見えるように）
            if (count === value) setPreview(0);
            onChoose(count);
          }}>
          <StarIcon filled={count <= shown} />
        </button>
      ))}
    </span>
  );
}

export function StarRating({ trackId, className, onNotice }: { trackId: string; className?: string; onNotice?: Notify }) {
  const { byId, stars, canMark, setStars } = useLibrary();
  const value = stars.get(trackId) ?? 0;
  const [busy, setBusy] = useState(false);
  async function choose(count: number) {
    setBusy(true);
    try {
      await setStars(trackId, count === value ? null : count);
    } catch (error) {
      if (onNotice) notifyFailure(onNotice, t("lib.changeFailed", { error: describeError(String(error)) }));
    } finally {
      setBusy(false);
    }
  }
  return (
    <StarButtons value={value} owner={trackId} label={(count) => t(count === value ? "stars.unset" : "stars.set", { count })}
      disabled={!canMark || busy || !byId.has(trackId)} dopa="rating" className={className} onChoose={(count) => void choose(count)} />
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

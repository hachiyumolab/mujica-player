// 「曲」の絞り込みのパネル。スマホでは下から出るシート、広い画面ではボタンの下に開く（出し方と閉じ方は TrackMenu）。
// 選ぶと後ろの一覧がすぐに変わり、続けて選べるように、選んでも閉じない。
import { t } from "../i18n";
import { exclusiveMarks, MARK_LISTS, PERSONAL_LISTS, type TrackMark } from "../listening/listeningData";
import { StarButtons } from "../player/StarRating";
import { MARK_CHOICES, MARK_ICONS } from "../player/TrackMarks";
import type { StarFilter } from "./useBrowseState";
import "./FilterPanel.css";

export const starFilterLabel = ({ count, exact }: StarFilter) => t(exact ? "stars.only" : "stars.min", { count });

export function FilterPanel({ marks, stars, count, onMarks, onStars, onClear, onClose }: {
  marks: TrackMark[];
  stars: StarFilter | null;
  count: number; // 今の条件に合う曲の数
  onMarks: (marks: TrackMark[]) => void;
  onStars: (stars: StarFilter | null) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  // いいねとイマイチは、両方が付く曲は無いので、選び直すと切り替わる
  const toggle = (mark: TrackMark) =>
    onMarks(marks.includes(mark) ? marks.filter((on) => on !== mark) : [...marks.filter((on) => !exclusiveMarks(mark).includes(on)), mark]);
  return (
    <div className="filter">
      <div className="filter-head">
        <h2>{t("lib.filter")}</h2>
        <button type="button" className="link" disabled={!marks.length && !stars} onClick={onClear}>{t("reset.run")}</button>
      </div>
      <div className="filter-marks">
        {MARK_CHOICES.map((mark) => {
          const on = marks.includes(mark);
          const Icon = MARK_ICONS[mark];
          return (
            <button key={mark} type="button" className={on ? `filter-mark ${mark} on` : "filter-mark"} aria-pressed={on} onClick={() => toggle(mark)}>
              <Icon filled={on} />
              <span>{PERSONAL_LISTS[MARK_LISTS[mark]]}</span>
            </button>
          );
        })}
      </div>
      <div className="filter-stars">
        <StarButtons value={stars?.count ?? 0} owner="filter" label={(n) => t("stars.value", { count: n })}
          onChoose={(n) => onStars(n === stars?.count ? null : { count: n, exact: stars?.exact ?? false })} />
        <div className="seg" role="group" aria-label={t("stars.name")}>
          {[false, true].map((exact) => (
            <button key={String(exact)} type="button" disabled={!stars} className={stars?.exact === exact ? "on" : undefined} aria-pressed={stars?.exact === exact}
              aria-label={stars ? starFilterLabel({ ...stars, exact }) : undefined} onClick={() => stars && onStars({ ...stars, exact })}>
              {t(exact ? "stars.onlyShort" : "stars.minShort")}
            </button>
          ))}
        </div>
      </div>
      <button type="button" className="btn primary filter-done" disabled={!count} onClick={onClose}>{count ? t("lib.showSongs", { count }) : t("lib.notFound")}</button>
    </div>
  );
}

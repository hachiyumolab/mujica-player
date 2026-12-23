// 一覧の見出しに置く、並び順と絞り込みのボタン。押すとボタンの下にメニューを開く
import { useState, type MouseEvent } from "react";
import { t } from "../i18n";
import { ChevronRightIcon, FilterIcon, SortIcon } from "../icons";
import { MARK_LISTS, PERSONAL_LISTS, type TrackMark } from "../listening/listeningData";
import { FilterPanel, starFilterLabel } from "./FilterPanel";
import { GROUP_SORTS, SONG_SORTS, defaultDir, dirLabels, dirOrder, shortDir, songSortLabel, type GridKind, type GroupSort } from "./gridView";
import type { Sort } from "./libraryData";
import { TrackMenu, type MenuEntry } from "./TrackMenu";
import type { StarFilter } from "./useBrowseState";

// ボタンの左下に開くメニューの位置。開いているときに押すと閉じる
function useMenuBelow() {
  const [at, setAt] = useState<{ x: number; y: number; opener: HTMLElement } | null>(null);
  const toggle = (e: MouseEvent<HTMLButtonElement>) => {
    const opener = e.currentTarget;
    const r = opener.getBoundingClientRect();
    setAt((cur) => (cur ? null : { x: r.left, y: r.bottom + 4, opener }));
  };
  return { at, toggle, close: () => setAt(null) };
}

// 並び順のメニューは「何で並べるか」と「向き」の 2 段（デスクトップの定番）
type Choice = { label: string; checked: boolean; pick: () => void };
export type SortModel = { button: string; keys: Choice[]; dirs: Choice[] };

// アルバムなどのまとまりの並び順。同じものを選び直したときは、向きをそのままにする
export function groupSortModel(kind: GridKind, cur: GroupSort, set: (next: GroupSort) => void): SortModel {
  const words = dirLabels(cur.key);
  return {
    button: `${t(GROUP_SORTS[kind].find((o) => o.key === cur.key)?.label ?? "sort.default")}・${shortDir(cur.key, cur.dir)}`,
    keys: GROUP_SORTS[kind].map((o) => ({ label: t(o.label), checked: o.key === cur.key,
      pick: () => set(o.key === cur.key ? cur : { key: o.key, dir: defaultDir(o.key) }) })),
    dirs: dirOrder(cur.key).map((dir) => ({ label: words[dir], checked: cur.dir === dir, pick: () => set({ ...cur, dir }) })),
  };
}

// 「曲」の一覧の並び順。「標準」（サーバーの並び）には向きが無い
export function songSortModel(sort: Sort, set: (next: Sort) => void): SortModel {
  const words = sort ? dirLabels(sort.key) : null;
  return {
    button: songSortLabel(sort),
    keys: SONG_SORTS.map((o) => ({ label: t(o.label), checked: o.key === (sort?.key ?? null),
      pick: () => set(o.key === null ? null : o.key === sort?.key ? sort : { key: o.key, dir: defaultDir(o.key) }) })),
    dirs: sort && words ? dirOrder(sort.key).map((dir) => ({ label: words[dir], checked: sort.dir === dir, pick: () => set({ ...sort, dir }) })) : [],
  };
}

export function SortControl({ model }: { model: SortModel }) {
  const menu = useMenuBelow();
  const entry = (o: Choice): MenuEntry => ({ kind: "item", label: o.label, checked: o.checked, onSelect: o.pick });
  return (
    <>
      <button type="button" className="lib-sort" aria-haspopup="menu" aria-expanded={!!menu.at}
        aria-label={t("lib.sortBy", { label: model.button })} title={t("lib.changeSort")} onClick={menu.toggle}>
        <SortIcon />
        <span className="lib-sort-label">{model.button}</span>
        <ChevronRightIcon className="lib-sort-chevron" />
      </button>
      {menu.at && (
        <TrackMenu {...menu.at} anchor onClose={menu.close} entries={[
          { kind: "heading", label: t("lib.sortHeading") },
          ...model.keys.map(entry),
          ...(model.dirs.length ? [{ kind: "divider" } as MenuEntry] : []),
          ...model.dirs.map(entry),
        ]} />
      )}
    </>
  );
}

// 「曲」の絞り込み（評価・スターの数）。効いているときは色を付け、広い画面では中身も出す
export function FilterControl({ marks, stars, count, onMarks, onStars, onClear }: {
  marks: TrackMark[];
  stars: StarFilter | null;
  count: number;
  onMarks: (marks: TrackMark[]) => void;
  onStars: (stars: StarFilter | null) => void;
  onClear: () => void;
}) {
  const menu = useMenuBelow();
  const label = [...marks.map((mark) => PERSONAL_LISTS[MARK_LISTS[mark]]), ...(stars ? [starFilterLabel(stars)] : [])].join("・");
  return (
    <>
      <button type="button" className={label ? "lib-sort lib-filter on" : "lib-sort lib-filter"} aria-haspopup="menu" aria-expanded={!!menu.at}
        aria-label={label ? `${t("lib.filter")} ${label}` : t("lib.filter")} title={t("lib.filter")} onClick={menu.toggle}>
        <FilterIcon />
        <span className="lib-sort-label">{label || t("lib.filter")}</span>
      </button>
      {menu.at && (
        <TrackMenu {...menu.at} panel={t("lib.filter")} onClose={menu.close} entries={[{
          kind: "content",
          content: <FilterPanel marks={marks} stars={stars} count={count} onMarks={onMarks} onStars={onStars} onClear={onClear} onClose={menu.close} />,
        }]} />
      )}
    </>
  );
}

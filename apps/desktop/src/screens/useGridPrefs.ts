// 一覧の見せ方のうち、ページごとに端末に覚えておくもの（表かタイルか・まとまりの並び順・大きさ）。
import { useState } from "react";
import {
  TILE_DEFAULT,
  firstGroupSort,
  isGroupSortFor,
  isThumbSize,
  isTileCols,
  isTileSize,
  readPref,
  writePref,
  type GridKind,
  type GroupSort,
} from "./gridView";

export type GridPrefs = ReturnType<typeof useGridPrefs>;
type ViewMode = "table" | "tiles";

const isMode = (v: unknown): v is ViewMode => v === "table" || v === "tiles";

// ページごとの設定。読むときも書くときも、端末には「name.ページ」の名前で残す
function usePagePref<K extends string, T>(name: string, kinds: readonly K[], fallback: (kind: K) => T, valid: (kind: K) => (value: unknown) => value is T) {
  const [values, setValues] = useState(() =>
    Object.fromEntries(kinds.map((kind) => [kind, readPref<T>(`${name}.${kind}`, fallback(kind), valid(kind))])) as Record<K, T>);
  const set = (kind: K, next: T) => {
    setValues((all) => (all[kind] === next ? all : { ...all, [kind]: next }));
    writePref(`${name}.${kind}`, next);
  };
  return [values, set] as const;
}

const GRIDS: readonly GridKind[] = ["albums", "artists", "genres", "playlists"];

export function useGridPrefs() {
  const [viewMode, setViewMode] = usePagePref<GridKind, ViewMode>("mode", GRIDS, () => "tiles", () => isMode); // はじめはタイル。「曲」は表だけ
  const [groupSort, setGroupSort] = usePagePref<GridKind, GroupSort>("sort", GRIDS, firstGroupSort, isGroupSortFor);
  // スマホ幅のタイルの列数（ピンチで変えるまでは null＝画面の幅に合わせる）
  const [tileCols, setTileCols] = usePagePref<GridKind, number | null>("cols", GRIDS, () => null, () => isTileCols);
  const [tileSize, setTileSize] = usePagePref<GridKind, number>("tile", GRIDS, () => TILE_DEFAULT, () => isTileSize);
  // 表のときの、行の左のジャケットの大きさ（曲の表は、はじめ 32px。アルバムなどの表は 48px）
  const [thumbSize, setThumbSize] = usePagePref<GridKind | "songs", number>("thumb", ["songs", ...GRIDS], (kind) => (kind === "songs" ? 32 : 48), () => isThumbSize);
  return { viewMode, setViewMode, groupSort, setGroupSort, tileCols, setTileCols, tileSize, setTileSize, thumbSize, setThumbSize };
}

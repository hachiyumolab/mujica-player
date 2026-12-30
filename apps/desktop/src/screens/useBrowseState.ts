// 一覧の見せ方（検索語・並べ替え・絞り込み・描いた行数）。
// 手前の画面と、戻る操作の間だけ後ろに見せる 1 つ前の画面が、同じ値を読むので、ライブラリの外（App）で持つ。
import { useCallback, useEffect, useRef, useState, type RefObject, type SetStateAction } from "react";
import type { TrackMark } from "../listening/listeningData";
import { isSort, readPref, writePref } from "./gridView";
import type { Sort } from "./libraryData";
import type { RowWindow } from "./rowWindow";

const SEARCH_DELAY_MS = 300; // 検索語を入力してから送るまでの待ち時間

// スターでの絞り込み。exact なら count 個だけ、そうでなければ count 個以上
export type StarFilter = { count: number; exact: boolean };

export type Search = { input: string; settled: string }; // 入力中の検索語と、一覧で表示に使う検索語（入力が止まってから）
const isSettled = ({ input, settled }: Search) => input.trim() === settled;

const isSorts = (value: unknown): value is Record<string, Sort> => typeof value === "object" && value !== null && Object.values(value).every(isSort);

// アーティストとジャンルのページの棚。開いている棚と、横の位置
export type ShelfState = { open: ReadonlySet<string>; toggle: (key: string) => void; lefts: RefObject<Map<string, number>> };

export type BrowseState = ReturnType<typeof useBrowseState>;

export function useBrowseState() {
  const [sorts, setSorts] = useState<Readonly<Record<string, Sort>>>(() => readPref("songSorts", {}, isSorts)); // 曲の表の並べ替え。ページごとに持ち、端末にも覚える（無ければ、元の並び）
  const [searches, setSearches] = useState<Readonly<Record<string, Search>>>({}); // 検索語。ページごとに持つ（ほかのページの一覧まで絞り込まないように）
  const [playlistQuery, setPlaylistQuery] = useState(""); // プレイリスト名の検索語は、開いた先の曲の絞り込みには使わない
  const [libraryScope, setLibraryScope] = useState<"all" | "device">("all");
  const [markFilter, setMarkFilter] = useState<TrackMark[]>([]); // この評価がすべて付いた曲だけを見せる。空は絞らない
  const [starFilter, setStarFilter] = useState<StarFilter | null>(null); // null は絞らない
  const rowWindows = useRef(new Map<string, RowWindow>()); // ページごとの、曲の表で描いていた範囲

  const [openShelves, setOpenShelves] = useState<ReadonlySet<string>>(new Set());
  const shelfLefts = useRef(new Map<string, number>());
  const toggleShelf = useCallback((key: string) => setOpenShelves((cur) => {
    const next = new Set(cur);
    if (!next.delete(key)) next.add(key);
    return next;
  }), []);
  const shelves: ShelfState = { open: openShelves, toggle: toggleShelf, lefts: shelfLefts };

  const setSort = useCallback((page: string, next: SetStateAction<Sort>) => setSorts((all) => (
    { ...all, [page]: typeof next === "function" ? next(all[page] ?? null) : next }
  )), []);

  useEffect(() => writePref("songSorts", Object.fromEntries(Object.entries(sorts).filter(([, sort]) => sort))), [sorts]);

  // 検索語は入力が止まってから送る
  useEffect(() => {
    if (Object.values(searches).every(isSettled)) return;
    const timer = window.setTimeout(() => setSearches((all) => Object.fromEntries(
      Object.entries(all).map(([page, search]) => [page, isSettled(search) ? search : { input: search.input, settled: search.input.trim() }]),
    )), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searches]);

  // now なら、入力が止まるのを待たずに一覧へ使う
  const setSearch = useCallback((page: string, input: string, now = false) => setSearches((all) => (
    { ...all, [page]: { input, settled: now ? input.trim() : all[page]?.settled ?? "" } }
  )), []);

  return {
    sorts, setSort, searches, setSearch, playlistQuery, setPlaylistQuery,
    libraryScope, setLibraryScope, markFilter, setMarkFilter, starFilter, setStarFilter, rowWindows, shelves,
  };
}

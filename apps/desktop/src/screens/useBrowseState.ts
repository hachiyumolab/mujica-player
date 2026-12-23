// 一覧の見せ方（検索語・並べ替え・絞り込み・描いた行数）。
// 手前の画面と、戻る操作の間だけ後ろに見せる 1 つ前の画面が、同じ値を読むので、ライブラリの外（App）で持つ。
import { useEffect, useRef, useState } from "react";
import type { TrackMark } from "../listening/listeningData";
import type { Sort } from "./libraryData";

const SEARCH_DELAY_MS = 300; // 検索語を入力してから送るまでの待ち時間

// スターでの絞り込み。exact なら count 個だけ、そうでなければ count 個以上
export type StarFilter = { count: number; exact: boolean };

export type BrowseState = ReturnType<typeof useBrowseState>;

export function useBrowseState() {
  const [sort, setSort] = useState<Sort>(null); // 曲の表の並べ替え（「曲」の一覧だけ。null は元の並び）
  const [query, setQuery] = useState(""); // 入力中の検索語
  const [settledQuery, setSettledQuery] = useState(""); // 一覧で表示に使う検索語（入力が止まってから）
  const [playlistQuery, setPlaylistQuery] = useState(""); // プレイリスト名の検索語は、開いた先の曲の絞り込みには使わない
  const [libraryScope, setLibraryScope] = useState<"all" | "device">("all");
  const [markFilter, setMarkFilter] = useState<TrackMark[]>([]); // この評価がすべて付いた曲だけを見せる。空は絞らない
  const [starFilter, setStarFilter] = useState<StarFilter | null>(null); // null は絞らない
  const rowLimits = useRef(new Map<string, number>()); // ページごとの、曲の表で描いていた行数

  // 検索語は入力が止まってから送る
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledQuery(query.trim()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  return {
    sort, setSort, query, setQuery, settledQuery, setSettledQuery, playlistQuery, setPlaylistQuery,
    libraryScope, setLibraryScope, markFilter, setMarkFilter, starFilter, setStarFilter, rowLimits,
  };
}

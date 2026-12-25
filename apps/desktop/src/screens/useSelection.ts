// 一覧で選んでいる曲とタイル。曲は表の行で、タイルはアルバムなどのまとまりごとに選ぶ（中の曲をまとめて選んだことになる）。
import { useEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from "react";
import { useEscape } from "../useEscape";
import { clickSelection } from "./libraryData";

const toggled = (cur: ReadonlySet<string>, key: string) => {
  const next = new Set(cur);
  if (!next.delete(key)) next.add(key);
  return next;
};

export function useSelection({ active, rootRef, shownIds, tileTracks, resetKey, onReset }: {
  active: boolean;
  rootRef: RefObject<HTMLElement | null>;
  shownIds: string[]; // 表に出している曲（並びの順）
  tileTracks: ReadonlyMap<string, string[]>; // タイルのキー → その中の曲
  resetKey: string; // ページ・検索・絞り込み・見せ方。変わったら選択を外す（見えないものが選ばれたまま残らないように）
  onReset: () => void; // 選択を外したとき（足すプレイリストの選択肢を閉じる）
}) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set()); // 選んだ曲
  const [selectedTiles, setSelectedTiles] = useState<ReadonlySet<string>>(new Set()); // 選んだタイル（または、まとまりの表の行）
  const [selecting, setSelecting] = useState(false); // 指の端末で、押すと選ぶ・外す状態か（「選択」を押してから、× や「戻る」で終えるまで）
  const anchor = useRef<string | null>(null); // 曲を Shift で範囲選択するときの起点
  const tileAnchor = useRef<string | null>(null);
  const selectedIds = useMemo(() => shownIds.filter((id) => selected.has(id)), [shownIds, selected]); // 表の並びの順

  function clear() {
    setSelected(new Set());
    setSelectedTiles(new Set());
    setSelecting(false);
    onReset();
  }
  useEffect(() => {
    anchor.current = null;
    tileAnchor.current = null;
    clear();
  }, [resetKey]);

  // 表から消えた曲（ライブラリから外したなど）は、選択からも外す
  useEffect(() => {
    setSelected((cur) => {
      if (cur.size === 0) return cur;
      const shown = new Set(shownIds);
      const keep = new Set([...cur].filter((id) => shown.has(id)));
      return keep.size === cur.size ? cur : keep;
    });
  }, [shownIds]);

  // 選び始めるとパネルの分だけ一覧が低くなるので、長押しで選んだものが隠れたら、見える所まで送る
  useEffect(() => {
    if (selecting) rootRef.current?.querySelector(".selected")?.scrollIntoView({ block: "nearest" });
  }, [selecting]);

  // Esc（とスマホの戻る操作）で選択を外す。メニューや窓が開いていれば、そちらが先に閉じる（順番は escapeStack.ts）
  useEscape(clear, { active: active && (selecting || selected.size > 0 || selectedTiles.size > 0), modal: false });

  function selectTiles(keys: Iterable<string>) {
    const tiles = new Set(keys);
    setSelectedTiles(tiles);
    setSelected(new Set([...tiles].flatMap((key) => tileTracks.get(key) ?? [])));
  }

  // クリックで選ぶ：⌘ なら選ぶ／外す、Shift なら起点からここまでを選ぶ、何も押していなければその 1 つだけを選ぶ。
  // 曲の再生はダブルクリック（か Enter、行頭の再生ボタン）。曲の一覧の定番の操作に合わせている
  function clickRow(e: Pick<MouseEvent, "metaKey" | "ctrlKey" | "shiftKey">, id: string) {
    setSelected((cur) => clickSelection(shownIds, cur, anchor.current, id, e));
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey) onReset();
    if (!e.shiftKey || !anchor.current) anchor.current = id;
  }
  function clickTile(e: MouseEvent, key: string, order: string[]) {
    selectTiles(clickSelection(order, selectedTiles, tileAnchor.current, key, e));
    if (!e.shiftKey || !tileAnchor.current) tileAnchor.current = key;
  }

  // 指の端末で、メニューの「選択」から選び始める
  const startWith = (id: string) => {
    setSelecting(true);
    setSelected(new Set([id]));
  };
  const startWithTile = (key: string) => {
    setSelecting(true);
    selectTiles([key]);
  };

  return {
    selected, selectedIds, selectedTiles, selecting, clear, clickRow, clickTile, selectTiles, startWith, startWithTile,
    start: () => setSelecting(true),
    selectAll: () => setSelected(new Set(shownIds)),
    toggle: (id: string) => setSelected((cur) => toggled(cur, id)),
    toggleTile: (key: string) => selectTiles(toggled(selectedTiles, key)),
  };
}

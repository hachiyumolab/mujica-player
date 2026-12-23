// 一覧のキー操作：検索欄へ移る（/ か ⌘F）、すべて選ぶ（⌘A）、選んだものを消す（Mac は ⌘⌫、Windows は Delete）。Windows の ⌘ は Ctrl。
// 文字の入力中と、小さな窓が開いている間は受け取らない
import { useEffect, useRef, type RefObject } from "react";
import { hasModal } from "../escapeStack";
import { IS_MAC, isTyping } from "../keyboard";

export function useLibraryKeys({ enabled, searchRef, ...actions }: {
  enabled: boolean;
  searchRef: RefObject<HTMLInputElement | null>;
  onSelectAll: () => void;
  onDeletePlaylists: (() => void) | null; // 選んだプレイリストを削除する（確認の窓を出す）。選んでいないときは null
  onRemoveSongs: (() => void) | null; // 選んだ曲を、開いているプレイリストから外す。外せないときは null
}) {
  const latest = useRef(actions);
  latest.current = actions;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const typing = isTyping(e.target);
      const command = e.metaKey || e.ctrlKey;
      const find = (e.key === "f" || e.key === "F") && command; // 入力欄にいるときも、検索欄へ移る
      if ((typing && !find) || hasModal()) return;
      if (find || e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (e.altKey || e.shiftKey) return;
      if ((e.key === "a" || e.key === "A") && command) { // Web ページの「画面の文字を全部選ぶ」ではなく、音楽アプリの全選択
        e.preventDefault();
        latest.current.onSelectAll();
        return;
      }
      if (e.ctrlKey) return;
      // Mac は ⌘⌫（macOS の「ゴミ箱に入れる」と同じ。⌫ だけでは、うっかり押したときにも反応するため ⌘ と組み合わせる）
      const macDelete = IS_MAC && e.key === "Backspace" && e.metaKey;
      const plainDelete = e.key === "Delete" && !e.metaKey;
      const { onDeletePlaylists, onRemoveSongs } = latest.current;
      if (onDeletePlaylists && (IS_MAC ? macDelete : plainDelete)) {
        e.preventDefault();
        onDeletePlaylists();
      } else if (onRemoveSongs && (macDelete || plainDelete) && !e.defaultPrevented && !e.repeat && !e.isComposing) {
        e.preventDefault();
        onRemoveSongs();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, searchRef]);
}

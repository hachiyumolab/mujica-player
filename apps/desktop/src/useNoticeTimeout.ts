import { useEffect } from "react";

export const NOTICE_MS = 5000; // 操作の結果や通知を出しておく時間（アプリ全体で同じ長さ）
export const LINK_NOTICE_MS = 8000; // 「元に戻す」「表示」のある通知は、読んで押せるように長く出す

// 通知を、出してから一定時間で消す。hold の間は消さない（アップロードの途中経過など）。
// 中身が変わったら、そこから数え直す
export function useNoticeTimeout(notice: unknown, clear: (value: null) => void, hold = false, ms = NOTICE_MS) {
  useEffect(() => {
    if (notice === null || hold) return;
    const timer = window.setTimeout(() => clear(null), ms);
    return () => window.clearTimeout(timer);
  }, [notice, clear, hold, ms]);
}

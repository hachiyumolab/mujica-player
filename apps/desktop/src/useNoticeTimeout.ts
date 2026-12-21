import { useEffect } from "react";

export const NOTICE_MS = 5000; // 操作の結果や通知を出しておく時間（アプリ全体で同じ長さ）

// 通知を、出してから一定時間で消す。hold の間は消さない（アップロードの途中経過など）。
// 中身が変わったら、そこから数え直す
export function useNoticeTimeout(notice: unknown, clear: (value: null) => void, hold = false) {
  useEffect(() => {
    if (notice === null || hold) return;
    const timer = window.setTimeout(() => clear(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice, clear, hold]);
}

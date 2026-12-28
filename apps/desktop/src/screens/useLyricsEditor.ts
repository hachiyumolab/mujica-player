// 編集中の歌詞の状態：読み込み・元に戻す・端末への下書き・サーバーへの保存。
import { useCallback, useEffect, useRef, useState } from "react";
import { docFrom, savable, toLrc, type LyricsDoc } from "../player/lyricsEdit";
import { fetchLyrics, revertLyrics, saveLyrics, type ServerLyrics } from "../qiDrive/client";

const UNDO_MAX = 200;
const DRAFT_PREFIX = "mujica.lyricsDraft.";
type Draft = { base: string | null; doc: LyricsDoc }; // base：編集を始めたときの、サーバーの歌詞

function isDraft(value: unknown): value is Draft {
  const { base, doc } = (value ?? {}) as Partial<Draft>;
  return (base === null || typeof base === "string") && typeof doc?.cur === "number" && Array.isArray(doc.lines) && doc.cur < doc.lines.length
    && doc.lines.every((line) => typeof line?.text === "string" && (line.time === null || Number.isFinite(line.time)));
}

function loadDraft(id: string): Draft | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(DRAFT_PREFIX + id) ?? "null");
    return isDraft(value) ? value : null;
  } catch {
    return null;
  }
}

/** 下書きを書く（null なら消す）。書けたかを返す */
function writeDraft(id: string, draft: Draft | null): boolean {
  try {
    if (draft) localStorage.setItem(DRAFT_PREFIX + id, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT_PREFIX + id);
    return true;
  } catch {
    return false; // 空きが無いなど。編集は続けられる
  }
}

const sameLines = (a: LyricsDoc, b: LyricsDoc) => JSON.stringify(a.lines) === JSON.stringify(b.lines);

type State = { doc: LyricsDoc; base: string | null; edited: boolean };
type Loaded = { status: "loading" | "failed" } | ({ status: "ready" } & State);

/** id はサーバーの曲の ID */
export function useLyricsEditor(baseUrl: string, id: string) {
  const [state, setState] = useState<Loaded>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [drafted, setDrafted] = useState(false);
  const [undoCount, setUndoCount] = useState(0);
  const history = useRef<LyricsDoc[]>([]);
  const typing = useRef(false); // 文字の入力が続いている間は、1 回の変更として元に戻す

  useEffect(() => {
    let current = true;
    setState({ status: "loading" });
    fetchLyrics(baseUrl, id).then(({ text, edited }) => {
      if (!current) return;
      const draft = loadDraft(id);
      setState({ status: "ready", edited, base: draft ? draft.base : text, doc: draft?.doc ?? docFrom(text) });
    }, () => { if (current) setState({ status: "failed" }); });
    return () => { current = false; };
  }, [baseUrl, id, attempt]);

  const ready = state.status === "ready" ? state : null;
  const doc = ready?.doc ?? null;
  const base = ready?.base ?? null;
  const dirty = !!doc && !sameLines(doc, docFrom(base));
  useEffect(() => {
    if (doc) setDrafted(writeDraft(id, dirty ? { base, doc } : null) && dirty);
  }, [id, base, doc, dirty]);

  const clearHistory = () => {
    history.current = [];
    setUndoCount(0);
  };
  const put = useCallback((next: LyricsDoc) => setState((s) => (s.status === "ready" ? { ...s, doc: next } : s)), []);
  /** 歌詞を変える（元に戻せる）。keepTyping は、続けて入力した文字 */
  const change = (next: LyricsDoc, keepTyping = false) => {
    if (!doc) return;
    if (!keepTyping || !typing.current) {
      history.current = [...history.current, doc].slice(-UNDO_MAX);
      setUndoCount(history.current.length);
    }
    typing.current = keepTyping;
    put(next);
  };
  const undo = useCallback(() => {
    const before = history.current.pop();
    if (!before) return;
    typing.current = false;
    setUndoCount(history.current.length);
    put(before);
  }, [put]);

  const accept = ({ text, edited }: ServerLyrics) => {
    writeDraft(id, null);
    clearHistory();
    setState({ status: "ready", edited, base: text, doc: docFrom(text) });
  };

  return {
    status: state.status, doc, edited: !!ready?.edited, dirty, drafted, canUndo: undoCount > 0,
    canSave: !!doc && savable(doc.lines),
    retry: () => setAttempt((n) => n + 1),
    select: (cur: number) => { if (doc) put({ ...doc, cur }); },
    change, undo,
    /** サーバーに保存する。overwrite なら、ほかの端末の変更を読み直してから上書きする */
    save: async (overwrite: boolean) => {
      if (!doc || !dirty) return;
      const from = overwrite ? (await fetchLyrics(baseUrl, id)).text : base;
      accept(await saveLyrics(baseUrl, id, toLrc(doc.lines), from));
    },
    revert: async () => accept(await revertLyrics(baseUrl, id)),
    /** 下書きを消して、サーバーの今の歌詞を読み直す */
    discard: async () => accept(await fetchLyrics(baseUrl, id)),
  };
}

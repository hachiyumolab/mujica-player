// 歌詞の編集のページ。曲を流しながら行ごとに時刻を付け、文字も直して、サーバーに保存する。
// スマホの幅では「ずれを直す」だけにする（1 曲を通して時刻を付けるのは、広い画面の仕事）。
import "./LyricsEditor.css";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { t } from "../i18n";
import { BackIcon, MoreIcon, UndoIcon } from "../icons";
import { hasModal } from "../escapeStack";
import { isComposingKey, isTyping } from "../keyboard";
import { useLibrary } from "../library/LibraryContext";
import { getStreamQuality } from "../library/streamQuality";
import { notifyFailure, type Notify } from "../NoticeToast";
import { LyricLines } from "../player/Lyrics";
import { clearAllTimes, clearTime, disordered, docFrom, interlude, previousSung, progressOf, retext, stamp, stepBack, targetOf, timeBefore, toLrc, type LyricsDoc } from "../player/lyricsEdit";
import { parseLrc } from "../player/lyricsText";
import { useAtPosition, useEditorAudio, type EditorAudio } from "../player/useEditorAudio";
import { describeError, isLyricsChanged } from "../qiDrive/errors";
import { ConfirmDialog } from "./ConfirmDialog";
import { audioUrl, toTrack } from "./libraryData";
import { LyricsEditorBar } from "./LyricsEditorBar";
import { LyricsRows } from "./LyricsRows";
import { TrackMenu, type MenuEntry } from "./TrackMenu";
import { useLyricsEditor } from "./useLyricsEditor";

const LISTEN_BEFORE = 1; // 行を選んだとき、歌い出しの何秒前から聴かせるか
const REDO_BEFORE = 3; // 1 行戻ったとき・記録し直すとき、付け直す行の何秒前から聴かせるか
const SEEK_STEP = 5;
const FILE_MAX = 512 * 1024; // サーバーが受け取る大きさの上限と同じ

type Props = {
  trackId: string;
  baseUrl: string;
  mobile: boolean;
  notify: Notify;
  onBack: () => void;
};

export function LyricsEditor(props: Props) {
  const entry = useLibrary().byId.get(props.trackId);
  if (!entry?.server) return <Frame title="" onBack={props.onBack}><p className="lyed-note">{t("lyrics.failed")}</p></Frame>;
  return <Editor {...props} serverId={entry.server.id} title={toTrack(entry.track).title} durationSec={toTrack(entry.track).durationSec} />;
}

// 見出しと本文の枠
function Frame({ title, sub, tools, onBack, children }: { title: string; sub?: ReactNode; tools?: ReactNode; onBack: () => void; children: ReactNode }) {
  return (
    <section className="lyed" aria-label={t("lyricsEdit.title")}
      // マウスで押したボタンにフォーカスを残さない（続けて Enter や Space を押したとき、そのボタンがもう一度押されないように）
      onMouseDown={(e) => { if (e.target instanceof Element && e.target.closest("button")) e.preventDefault(); }}>
      <header className="lyed-head">
        <button type="button" className="lyed-icon" onClick={onBack} aria-label={t("app.back")} title={t("app.back")}><BackIcon /></button>
        <div className="lyed-title">
          <h1>{title}</h1>
          <p>{t("lyricsEdit.title")}{sub}</p>
        </div>
        {tools}
      </header>
      {children}
    </section>
  );
}

function Editor({ baseUrl, serverId, title, durationSec, mobile, notify, onBack }: Props & { serverId: string; title: string; durationSec: number }) {
  const editor = useLyricsEditor(baseUrl, serverId);
  if (!editor.doc) {
    return (
      <Frame title={title} onBack={onBack}>
        <div className="lyed-note" role="status">
          <p>{t(editor.status === "failed" ? "lyrics.failed" : "lib.loading")}</p>
          {editor.status === "failed" && <button type="button" className="btn" onClick={editor.retry}>{t("game.retry")}</button>}
        </div>
      </Frame>
    );
  }
  return <Workspace {...{ baseUrl, serverId, title, durationSec, mobile, notify, onBack, editor }} doc={editor.doc} />;
}

type Confirm = "conflict" | "revert" | null;

function Workspace({ baseUrl, serverId, title, durationSec, mobile, notify, onBack, editor, doc }: Omit<Props, "trackId"> & {
  serverId: string; title: string; durationSec: number; editor: ReturnType<typeof useLyricsEditor>; doc: LyricsDoc;
}) {
  const { change } = editor;
  const [tab, setTab] = useState<"text" | "time">(doc.lines.length || mobile ? "time" : "text");
  const timing = mobile || tab === "time";
  const [src] = useState(() => audioUrl(baseUrl, serverId, getStreamQuality()));
  const playFailed = useCallback(() => notifyFailure(notify, t("player.errorPlay")), [notify]);
  // 途中まで付けてあれば、最後に付けた時刻から始める
  const [start] = useState(() => (doc.cur < 0 ? 0 : timeBefore(doc, doc.cur) ?? 0));
  const player = useEditorAudio(start, durationSec, playFailed);
  const { done, total } = progressOf(doc.lines);

  const target = targetOf(doc);
  const head = { ...doc, cur: target }; // 1 行戻る起点。行を選んで直していても、付けた順に戻る
  const canStamp = player.playing && target >= 0;
  const canStepBack = previousSung(head) >= 0;
  const onStamp = () => {
    if (!canStamp) return;
    const next = stamp(doc, player.position());
    change(next);
    if (next.cur < 0) notify(t("lyricsEdit.allDone"));
  };
  const onStepBack = () => {
    if (!canStepBack) return;
    player.seek((doc.lines[previousSung(head)].time ?? player.position()) - REDO_BEFORE);
    change(stepBack(head));
  };
  const onRedo = () => {
    player.seek((doc.lines[doc.cur].time ?? player.position()) - REDO_BEFORE);
    player.play();
    change(clearTime(doc));
  };
  const onInterlude = () => { if (player.playing) change(interlude(doc, player.position())); };
  // 行を選ぶ：時刻があれば少し前から、無ければ、その前に付けた時刻から聴かせる
  const onPick = (line: number) => {
    const before = timeBefore(doc, line);
    const time = doc.lines[line].time;
    editor.select(line);
    if (time !== null) player.seek(time - LISTEN_BEFORE);
    else if (before !== null) player.seek(before);
    player.play();
  };

  // キー：Enter で時刻を付ける、⌫ で 1 行戻る、Space で再生、← → で 5 秒、↑ ↓ で前後の行、⌘Z（Ctrl+Z）で元に戻す
  const keys = useRef<(e: KeyboardEvent) => boolean>(() => false);
  keys.current = (e) => {
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") editor.undo();
    else if (e.metaKey || e.ctrlKey || e.altKey) return false;
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if (e.target instanceof HTMLInputElement) return false; // 再生位置のバーは、自分で動かす
      player.seek(player.position() + (e.key === "ArrowLeft" ? -SEEK_STEP : SEEK_STEP));
    } else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && timing) {
      const step = e.key === "ArrowUp" ? -1 : 1;
      let line = (doc.cur < 0 ? doc.lines.length : doc.cur) + step;
      while (doc.lines[line] && !doc.lines[line].text.trim() && doc.lines[line].time === null) line += step; // 段落の区切りは飛ばす
      if (doc.lines[line]) onPick(line);
    } else if (e.key === "Backspace" && timing && !mobile) { if (!e.repeat) onStepBack(); }
    else if (e.target instanceof Element && e.target.closest("button")) return false; // キーで選んだボタンは、そのボタンを押す
    else if (e.key === " ") { if (!e.repeat) player.toggle(); }
    else if (e.key === "Enter" && timing && !mobile) { if (!e.repeat) onStamp(); }
    else return false;
    return true;
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isComposingKey(e) || isTyping(e.target) || hasModal()) return;
      if (keys.current(e)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const shown = useRef(false); // 保存を待つ間に戻っていたら、もう一度は戻らない
  useEffect(() => {
    shown.current = true;
    return () => { shown.current = false; };
  }, []);
  /** サーバーとのやり取り。終わるまで、ほかの操作を受け付けない */
  const run = (work: () => Promise<void>, after: () => void) => {
    setSaving(true);
    setConfirm(null);
    work().then(after, (error) => {
      if (isLyricsChanged(String(error))) setConfirm("conflict");
      else notifyFailure(notify, t("lyricsEdit.saveFailed", { error: describeError(String(error)) }));
    }).finally(() => setSaving(false));
  };
  const save = (overwrite: boolean) => {
    player.audio?.pause();
    if (!editor.canSave) return notify(t(disordered(doc.lines).size ? "lyricsEdit.needOrder" : "lyricsEdit.needAll"));
    if (!editor.dirty) return onBack();
    run(() => editor.save(overwrite), () => {
      notify(t("lyricsEdit.saved"));
      if (shown.current) onBack();
    });
  };

  const [menu, setMenu] = useState<{ x: number; y: number; opener: HTMLElement } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const loadFile = async (chosen: File | undefined) => {
    if (!chosen) return;
    const text = chosen.size <= FILE_MAX ? await chosen.text().catch(() => null) : null;
    const next = docFrom(text);
    if (!next.lines.length || text?.includes("\uFFFD")) return notifyFailure(notify, t("lyricsEdit.fileFailed")); // 読めない文字コードも含む
    change(next);
  };
  const entries: MenuEntry[] = [
    ...(mobile ? [] : [
      { kind: "item", label: t("lyricsEdit.copyLrc"), disabled: !total, onSelect: () => {
        navigator.clipboard.writeText(toLrc(doc.lines)).then(() => notify(t("lyricsEdit.copied")), () => notifyFailure(notify, t("settings.copyFailed")));
      } },
      { kind: "item", label: t("lyricsEdit.loadLrc"), onSelect: () => file.current?.click() },
      { kind: "item", label: t("lyricsEdit.clearAll"), disabled: !doc.lines.some((line) => line.time !== null), onSelect: () => {
        player.audio?.pause();
        player.seek(0);
        change(clearAllTimes(doc));
        notify(t("lyricsEdit.cleared"));
      } },
      { kind: "divider" },
    ] satisfies MenuEntry[]),
    { kind: "item", label: t("lyricsEdit.discard"), disabled: !editor.dirty, onSelect: () => run(editor.discard, () => notify(t("lyricsEdit.discarded"))) },
    { kind: "item", label: t("lyricsEdit.revertMenu"), disabled: !editor.edited, danger: true, onSelect: () => setConfirm("revert") },
  ];

  const hint = !timing || !total ? ""
    : mobile ? t(done < total ? "lyricsEdit.narrow" : "lyricsEdit.hintPick")
    : t(target >= 0 && target === doc.cur ? "lyricsEdit.hintStart" : "lyricsEdit.hintPick"); // 再生しても消さない（消すと、押したボタンが動く）

  return (
    <Frame title={title} onBack={onBack} sub={editor.drafted && !mobile && <span className="lyed-draft">{t("lyricsEdit.draft")}</span>} tools={<>
      <button type="button" className="lyed-icon" disabled={!editor.canUndo || saving} onClick={editor.undo} aria-label={t("season.undo")} title={t("season.undo")}><UndoIcon /></button>
      <button type="button" className="lyed-icon" disabled={saving} aria-haspopup="menu" aria-expanded={!!menu} aria-label={t("lib.moreActions")} title={t("lib.moreActions")} onClick={(e) => {
        const opener = e.currentTarget;
        const box = opener.getBoundingClientRect();
        setMenu((open) => (open ? null : { x: box.right, y: box.bottom + 4, opener }));
      }}><MoreIcon /></button>
      <button type="button" className="btn primary lyed-done" disabled={!total || saving} aria-disabled={!editor.canSave || undefined} onClick={() => save(false)}>{t("lyricsEdit.done")}</button>
    </>}>
      <audio {...player.props} src={src} onError={playFailed} />
      <div className="lyed-sub">
        {!mobile && (
          <div className="seg" role="group" aria-label={t("lyricsEdit.title")}>
            <button type="button" className={timing ? "" : "on"} aria-pressed={!timing} onClick={() => setTab("text")}>{t("lyrics.title")}</button>
            <button type="button" className={timing ? "on" : ""} aria-pressed={timing} onClick={() => setTab("time")}>{t("lyricsEdit.timing")}</button>
          </div>
        )}
        <span>{!total ? "" : mobile && editor.drafted ? t("lyricsEdit.draft") : done === total ? t("lyricsEdit.allTimed") : t("lyricsEdit.progress", { done, total })}</span>
      </div>
      {timing ? (
        <div className="lyed-work" inert={saving}>
          {total ? <LyricsRows doc={doc} player={player} target={target} onRedo={mobile ? undefined : onRedo} onPick={onPick} onChange={change} /> : <p className="lyed-note">{t("lyricsEdit.empty")}</p>}
          {!mobile && <Preview doc={doc} player={player} />}
        </div>
      ) : (
        <div className="lyed-write">
          <textarea aria-label={t("lyrics.title")} spellCheck={false} readOnly={saving} value={doc.lines.map((line) => line.text).join("\n")}
            onChange={(e) => change(retext(doc, e.target.value), true)} />
          <p>{t("lyricsEdit.textNote")}</p>
        </div>
      )}
      <LyricsEditorBar player={player} lines={doc.lines} hint={hint} timing={timing && !mobile && !saving ? { canStamp, canStepBack, onStamp, onStepBack, onInterlude } : null} />
      <input ref={file} type="file" hidden onChange={(e) => {
        const chosen = e.target.files?.[0];
        e.target.value = ""; // 同じファイルを、もう一度選べるように
        void loadFile(chosen);
      }} />
      {menu && <TrackMenu {...menu} anchor entries={entries} onClose={() => setMenu(null)} />}
      {confirm === "conflict" && (
        <ConfirmDialog title={t("lyricsEdit.conflictTitle")} message={t("lyricsEdit.conflictMessage")} confirmLabel={t("lyricsEdit.overwrite")}
          onConfirm={() => save(true)} onCancel={() => setConfirm(null)} />
      )}
      {confirm === "revert" && (
        <ConfirmDialog title={t("lyricsEdit.revertTitle")} message={t("lyricsEdit.revertMessage")} confirmLabel={t("season.undo")} dopa="remove"
          onConfirm={() => run(editor.revert, () => notify(t("lyricsEdit.reverted")))} onCancel={() => setConfirm(null)} />
      )}
    </Frame>
  );
}

// 広い画面だけ：保存したあとの、再生画面での見え方
function Preview({ doc, player }: { doc: LyricsDoc; player: EditorAudio }) {
  const text = useMemo(() => toLrc(doc.lines), [doc.lines]);
  const lines = useMemo(() => parseLrc(text), [text]);
  const active = useAtPosition(player, (seconds) => (lines ?? []).filter((line) => line.time <= seconds).length - 1);
  const scrolledAt = useRef(-Infinity);
  const scrolled = () => { scrolledAt.current = performance.now(); };
  return (
    <div className="lyed-preview">
      <h2>{t("lyricsEdit.preview")}</h2>
      <div className="lyrics" onWheel={scrolled} onTouchMove={scrolled}>
        {lines ? <LyricLines lines={lines} active={active} scrolledAt={scrolledAt} onPick={(time) => { player.seek(time); player.play(); }} /> : <p className="lyrics-text">{text}</p>}
      </div>
    </div>
  );
}

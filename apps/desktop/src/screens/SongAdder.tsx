// プレイリストに曲を追加する画面。ライブラリの曲を検索して選び、「完了」でまとめて追加する。
// 並べ替えと削除は、プレイリストの画面でする。
import { useCallback, useMemo, useRef, useState } from "react";
import { useScrollTopOnFilter } from "./listScroll";
import { t } from "../i18n";
import { NoteIcon, PlusIcon } from "../icons";
import { OverlayScrollbar } from "../OverlayScrollbar";
import { useReadings } from "../useReadings";
import { formatArtists, matchTracks, type Track } from "./libraryData";
import "./SongAdder.css";
import { useEscape } from "../useEscape";

const PAGE = 100; // 曲の一覧で、一度に描く数

type Props = {
  trackIds: string[]; // すでにプレイリストに入っている曲
  tracks: Track[]; // ライブラリの曲
  art: (track: Track) => string | null;
  onAdd: (ids: string[]) => Promise<boolean>; // 追加できたら true
  onClose: () => void;
};

export function SongAdder({ trackIds, tracks, art, onAdd, onClose }: Props) {
  const [picked, setPicked] = useState<string[]>([]); // 選んだ順に追加する
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [saving, setSaving] = useState(false);
  const inside = useMemo(() => new Set(trackIds), [trackIds]);
  const readings = useReadings(query);
  const found = useMemo(() => matchTracks(tracks, query), [tracks, query, readings]); // eslint-disable-line react-hooks/exhaustive-deps
  // 検索語を変えたら、一覧を一番上から見せる（一覧そのものがスクロールする）
  const list = useRef<HTMLUListElement>(null);
  useScrollTopOnFilter(list, "add", query.trim(), true);

  // Esc で閉じる。曲を選んだあとは、うっかり捨てないように閉じない
  useEscape(useCallback(() => {
    if (!picked.length) onClose();
  }, [picked, onClose]));

  async function add() {
    if (!picked.length) return onClose();
    setSaving(true);
    if (await onAdd(picked)) onClose();
    else setSaving(false);
  }

  return (
    <div className="modal-backdrop pladd-backdrop">
      <div className="modal pladd" role="dialog" aria-modal="true" aria-labelledby="pladd-title" data-swipe-ignore="">
        <h2 id="pladd-title" className="modal-title">{t("pladd.add")}</h2>
        <input type="search" className="modal-search" autoFocus value={query} placeholder={t("pladd.search")}
          aria-label={t("pladd.search")} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} />
        <ul className="pladd-list" ref={list}>
          {found.slice(0, limit).map((track) => {
            const src = art(track);
            const on = inside.has(track.id) || picked.includes(track.id);
            return (
              <li key={track.id}>
                <button type="button" className="pladd-pick" aria-pressed={on} disabled={inside.has(track.id)}
                  onClick={() => setPicked((cur) => (cur.includes(track.id) ? cur.filter((id) => id !== track.id) : [...cur, track.id]))}>
                  <span className="pladd-art">{src ? <img src={src} alt="" loading="lazy" draggable={false} /> : <NoteIcon />}</span>
                  <span className="pladd-text">
                    <span className="pladd-title">{track.title}</span>
                    <span className="pladd-artist">{formatArtists(track.artist)}</span>
                  </span>
                  <span className="pladd-mark" aria-hidden="true">{on ? "✓" : <PlusIcon />}</span>
                </button>
              </li>
            );
          })}
          {found.length === 0 && <li className="pladd-empty">{t("pladd.noMatch")}</li>}
          {found.length > limit && (
            <li><button type="button" className="btn pladd-more" onClick={() => setLimit((n) => n + PAGE)}>{t("pladd.more")}</button></li>
          )}
          <OverlayScrollbar as="li" />
        </ul>
        <div className="modal-actions">
          <button type="button" className="btn" disabled={saving} onClick={onClose}>{t("common.cancel")}</button>
          <button type="button" className="btn primary" disabled={saving} onClick={() => void add()}>{t("pladd.done")}</button>
        </div>
      </div>
    </div>
  );
}

// サーバーと端末のライブラリを書き換える操作（プレイリストの中身・名前・削除、曲の情報の読み直し・移動先・登録の解除）。
// 書き換えは同時に 1 つだけ。結果は通知で知らせ、うまくいったかを返す
import { useState } from "react";
import { t } from "../i18n";
import { burstDopaGlitter, snapshotForDopa } from "../dopagakiBus";
import type { GenreChange, LibraryPlaylist } from "../library/catalog";
import { useLibrary } from "../library/LibraryContext";
import { notifyFailure, undoWith, type Notify } from "../NoticeToast";
import { usePlayer } from "../player/PlayerContext";
import type { RelinkCandidates } from "../qiDrive/client";
import { describeError } from "../qiDrive/errors";
import { appendTrackIds, moveTrackId, playlistNameError, uniquePlaylistName, withoutTrackIds } from "./libraryData";

export function useLibraryEdits(setNotice: Notify) {
  const { api, addToPlaylist, loading, playlists } = useLibrary();
  const player = usePlayer();
  const [busy, setBusy] = useState(false); // サーバーとのやりとり中（同時に操作させない）

  const failed = (key: Parameters<typeof t>[0], error: unknown) => notifyFailure(setNotice, t(key, { error: describeError(String(error)) }));

  // 1 つの書き換え。失敗したら failKey の通知を出して false を返す
  async function attempt(failKey: Parameters<typeof t>[0], work: () => Promise<void>): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    try {
      await work();
      return true;
    } catch (error) {
      failed(failKey, error);
      return false;
    } finally {
      setBusy(false);
    }
  }

  // プレイリストの曲を保存し、一覧の表示も更新する
  async function saveTracks(plist: LibraryPlaylist, trackIds: string[], done: string, added = false): Promise<boolean> {
    if (loading || !plist.writable) return false;
    return attempt("lib.changeFailed", async () => {
      const restore = await api.setPlaylistTracks(plist, trackIds);
      setNotice(done, added ? plist.id : undefined, undoWith(restore, setNotice));
    });
  }

  async function addToPersonalList(id: string, ids: string[]): Promise<number> {
    try {
      const { message, added, playlistId, undo } = await addToPlaylist(id, ids);
      setNotice(message, playlistId, undoWith(undo, setNotice));
      return added;
    } catch (error) {
      failed("sidebar.addFailed", error);
      return 0;
    }
  }

  // 曲を、プレイリストの末尾に足す（入っている曲は飛ばす）。返すのは、増えた曲の数（足せなければ 0）
  async function addTo(plist: LibraryPlaylist, ids: string[]): Promise<number> {
    if (plist.scope === "personal") return addToPersonalList(plist.id, ids);
    const { name } = plist;
    const next = appendTrackIds(plist.track_ids, ids);
    if (next === null) {
      setNotice(t(ids.length === 1 ? "lib.alreadyIn" : "lib.allAlreadyIn", { name }));
      return 0;
    }
    const count = next.length - plist.track_ids.length;
    const done = ids.length === 1 ? t("lib.addedTo", { name }) : t("lib.addedCount", { name, count });
    return (await saveTracks(plist, next, done, true)) ? count : 0;
  }

  // プレイリストから曲を外す（曲そのものはライブラリに残る）。title は、1 曲だけ外すときの曲名
  function removeFrom(plist: LibraryPlaylist, ids: string[], title?: string) {
    const next = withoutTrackIds(plist.track_ids, ids);
    if (next === null) return;
    void saveTracks(plist, next, title
      ? t("lib.trackRemovedFrom", { title, name: plist.name })
      : t("lib.removedCount", { name: plist.name, count: plist.track_ids.length - next.length }));
  }

  // プレイリストの曲を 1 つ上（-1）か下（+1）に動かす
  function moveIn(plist: LibraryPlaylist, id: string, dir: -1 | 1) {
    const next = moveTrackId(plist.track_ids, id, dir);
    if (next !== null) void saveTracks(plist, next, t("lib.reordered"));
  }

  // 名前を変える。返すのは、入力を閉じてよいか
  async function rename(plist: LibraryPlaylist, text: string): Promise<boolean> {
    const name = text.trim();
    if (busy) return false;
    if (name === plist.name) return true;
    const problem = playlistNameError(text);
    if (problem) {
      notifyFailure(setNotice, problem);
      return false;
    }
    return attempt("sidebar.renameFailed", async () => {
      await api.renamePlaylist(plist, name);
      setNotice(t("sidebar.renamed", { name }));
    });
  }

  // 同じ曲のプレイリストを、もう 1 つ作る
  const duplicate = (plist: LibraryPlaylist) => attempt("sidebar.duplicateFailed", async () => {
    const name = uniquePlaylistName(t("sidebar.copyName", { name: plist.name }), playlists.map((x) => x.name));
    const created = await api.createPlaylist(name, plist.track_ids);
    setNotice(t("sidebar.duplicated", { name: created.name, count: plist.track_ids.length }), created.id);
  });

  // 開いているプレイリストを削除する（曲そのものは消えない）
  const deleteOpen = (plist: LibraryPlaylist) => attempt("sidebar.deleteFailed", async () => {
    const snapshot = snapshotForDopa(document.querySelector(".lib-head")); // D.P.G.K.モード：消える前の見出しを写し取る
    const restore = await api.deletePlaylist(plist);
    burstDopaGlitter({ kind: "remove", snapshot });
    setNotice(t("sidebar.deleted", { name: plist.name }), undefined, undoWith(restore, setNotice));
  });

  // 一覧で選んだプレイリストを、まとめて削除する。1 つ失敗しても、残りは続ける
  const deleteMany = (list: LibraryPlaylist[]) => attempt("sidebar.deleteFailed", async () => {
    const restores: (() => Promise<void>)[] = [];
    let firstError: unknown = null;
    // D.P.G.K.モード：消える前のタイルを写し取っておき、消せたものから順に崩して見せる
    const snapshots = new Map(list.map((p) => [p.id, snapshotForDopa(document.querySelector(`[data-tile-key="${CSS.escape(p.id)}"]`))]));
    for (const p of list) {
      try {
        restores.push(await api.deletePlaylist(p));
        burstDopaGlitter({ kind: "remove", snapshot: snapshots.get(p.id) });
      } catch (e) {
        firstError ??= e;
      }
    }
    const done = restores.length;
    const restoreAll = async () => {
      while (restores.length > 0) {
        await restores[restores.length - 1]();
        restores.pop(); // 途中で失敗しても、もう一度押せば残りから戻せる
      }
    };
    setNotice(firstError
      ? t("lib.deletedPartial", { done, rest: list.length - done, error: describeError(String(firstError)) })
      : t("lib.deletedMany", { count: done }), undefined, done > 0 ? undoWith(restoreAll, setNotice) : undefined, !!firstError);
  });

  // 曲の情報（タグなど）を、音楽フォルダのファイルから読み直す
  const rescan = (id: string) => attempt("lib.rereadFailed", async () => {
    await api.rescanTrack(id);
    setNotice(t("lib.tagsReread"));
  });

  // 曲のジャンルを変える（ファイルのタグに書く）
  const editGenres = (changes: GenreChange[]) => attempt("lib.changeFailed", async () => {
    const total = changes.length;
    const { done, error } = await api.editGenres(changes, (count) => {
      if (total > 1) setNotice(t("genreEdit.progress", { done: count, total }));
    });
    if (!done.length) throw error;
    const undo = undoWith(async () => {
      const restored = await api.editGenres(done.map(({ id, from, to }) => ({ id, from: to, to: from })));
      if (restored.error) throw restored.error;
    }, setNotice);
    const rest = total - done.length;
    if (rest) notifyFailure(setNotice, t("genreEdit.partial", { done: done.length, rest, error: describeError(String(error)) }), undo);
    else setNotice(total === 1 ? t("genreEdit.doneOne") : t("genreEdit.done", { count: total }), undefined, undo);
  });

  // 曲の移動先の候補（同じファイル名）を探して、found に渡す
  const findCandidates = (id: string, found: (result: RelinkCandidates) => void) =>
    attempt("lib.candidatesFailed", async () => found(await api.relinkCandidates(id)));

  // 候補の場所に、曲の参照先を直す（曲 ID は変わらない）
  const relinkTo = (id: string, path: string) => attempt("lib.relinkFailed", async () => {
    await api.relinkTrack(id, path);
    setNotice(t("lib.relinked", { path }));
  });

  // 曲をライブラリから外す。音楽フォルダのファイルは消えない
  const unregister = (id: string) => attempt("lib.unregisterFailed", async () => {
    const restore = await api.removeTracks([id]);
    player.forget(id);
    setNotice(t("lib.unregistered"), undefined, undoWith(restore, setNotice));
  });

  return { busy, saveTracks, addToPersonalList, addTo, removeFrom, moveIn, rename, duplicate, deleteOpen, deleteMany, rescan, editGenres, findCandidates, relinkTo, unregister };
}

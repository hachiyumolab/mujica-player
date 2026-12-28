// 音楽の一覧と、サイドバーから使うプレイリスト操作を共有する。
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent, ReactNode } from "react";
import { appendTrackIds, toTrack } from "../screens/libraryData";
import { useCatalog } from "./useCatalog";
import { finderByNames, type LibraryPlaylist } from "./catalog";
import { isPersonalList, MARK_LISTS, PERSONAL_LISTS, VISIBLE_PERSONAL_LISTS, ratedLists, restoreMarks, shownIds, withMark, withCurrentKeys, withUnseen, withoutTrack, type ListeningProfile, type TrackMark, type TrackMemory } from "../listening/listeningData";
import { updateProfile } from "../listening/listeningStore";
import type { RatingChange } from "../listening/syncData";
import { pinsBySeason, withPin, withoutPin, type SeasonMode } from "../listening/seasonPins";
import { starsOf, withStars } from "../listening/starPoints";
import type { SeasonPins } from "../screens/seasonalData";
import { useListening } from "../listening/useListening";
import { useListeningSync } from "../listening/useListeningSync";
import { startAutoServerBackup } from "../deviceBackup/serverBackupAuto";
import { t } from "../i18n";

// ライブラリで見ている一覧。`pl:` の後ろはプレイリストの ID。
// プレイリストや評価に曲を足した結果。added は、実際に増えた曲の数（すでに入っていた曲は数えない）
export type Restore = () => Promise<void>; // 直前の変更を元に戻す処理
export type AddResult = { message: string; added: number; playlistId?: string; undo?: Restore }; // playlistId：曲を足したプレイリスト（足した曲が無ければ付けない）

export type View = "home" | "season" | "reflection" | "game" | "search" | "songs" | "albums" | "artists" | "genres" | "playlists" | `pl:${string}`;

// ドラッグで曲を運ぶときの種類（サイドバーのプレイリストに落とすと追加する）
export const TRACKS_MIME = "application/x-mujica-tracks";

// つかんだもの（アルバム・アーティスト・プレイリストのジャケットなど）の曲を、まとめて運ぶ。
// ids は曲の ID の並び。サイドバーのプレイリストに落とすと、その曲がすべて追加される。
// 運ぶのは専用の形式だけにする。曲名などの文字（text/plain）も運ぶと、ファイル一覧やデスクトップに落としたときに
// 「テキストクリッピング」のファイルができてしまうため
// label は、何も無いところに落として新しいプレイリストを作るときの名前に使う（アルバム名など。専用の形式で運ぶので、文字としては落ちない）
export const TRACKS_LABEL_MIME = "application/x-mujica-label";

// サイドバーでプレイリストをつかんで、並べ替えるときの種類（曲を運ぶものとは別。曲のコピーにはならない）
export const PLAYLIST_MIME = "application/x-mujica-playlist";
export function startTrackDrag(e: DragEvent, ids: string[], label = ""): void {
  e.dataTransfer.effectAllowed = "copy";
  e.dataTransfer.setData(TRACKS_MIME, JSON.stringify(ids));
  if (label) e.dataTransfer.setData(TRACKS_LABEL_MIME, label);
}

// 落とされたものの曲（ID の並び）と名前。曲を運んだものでなければ null
export function readTrackDrag(data: Pick<DataTransfer, "getData">): { ids: string[]; label: string } | null {
  try {
    const ids: unknown = JSON.parse(data.getData(TRACKS_MIME));
    if (!Array.isArray(ids) || ids.length === 0) return null;
    const trackIds = ids.filter((id): id is string => typeof id === "string" && id.length > 0);
    if (trackIds.length === 0) return null;
    return { ids: trackIds, label: data.getData(TRACKS_LABEL_MIME) };
  } catch {
    return null;
  }
}

type Library = Omit<ReturnType<typeof useCatalog>, "api"> & {
  baseUrl: string;
  // 曲の入れ替えは、元に戻す処理を返す
  api: Omit<ReturnType<typeof useCatalog>["api"], "setPlaylistTracks"> & { setPlaylistTracks: (target: LibraryPlaylist, ids: string[]) => Promise<Restore> };
  reload: () => void;
  addToPlaylist: (id: string, trackIds: string[]) => Promise<AddResult>;
  listening: ReturnType<typeof useListening>;
  listeningScope: string;
  syncFailed: boolean; // 評価と再生履歴を、サーバーと同期できなかったか
  resolveMemory: (track: TrackMemory) => string | undefined;
  marks: Record<TrackMark, Set<string>>; // 印の付いた曲の ID
  canMark: boolean; // 印を付け外しできる（記録を読み込めた）
  setMark: (mark: TrackMark, trackIds: string[]) => Promise<AddResult>; // 複数曲を同じ評価にする
  toggleMark: (mark: TrackMark, trackId: string) => Promise<{ on: boolean; undo: Restore }>; // on は、付けたら true、外したら false
  stars: ReadonlyMap<string, number>; // スター（1〜5）の付いた曲の ID → スターの数
  setStars: (trackId: string, stars: number | null) => Promise<void>; // スターを付ける。null なら外す
  seasonPins: SeasonPins; // 季節の曲への調整（利用者が足した曲・外した曲）
  // 季節の曲への調整を変える。mode が null なら、調整を取り消す（自動の判定に戻す）
  setSeasonPins: (changes: SeasonChange[]) => Promise<void>;
};

export type SeasonChange = { season: string; trackIds: string[]; mode: SeasonMode | null };

const LibraryContext = createContext<Library | null>(null);

export function LibraryProvider({ baseUrl, children }: { baseUrl: string; children: ReactNode }) {
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((n) => n + 1), []);
  const library = useCatalog(baseUrl, revision, reload);
  const listeningScope = baseUrl ? `server:${baseUrl.replace(/\/+$/, "")}` : library.demo ? "demo" : "device";
  const listening = useListening(listeningScope);
  const syncFailed = useListeningSync(baseUrl, listeningScope);
  // デスクトップ版は、決めたフォルダへ、サーバーのバックアップを 1 日 1 回、自動で保存する
  useEffect(() => startAutoServerBackup(baseUrl), [baseUrl]);
  const { byId, tracks, hiddenIds } = library;
  const byHash = useMemo(() => new Map(tracks.flatMap(({ track }) =>
    track.content_hash ? [[track.content_hash, track.id] as const] : [],
  )), [tracks]);
  const resolveMemory = useCallback((track: TrackMemory) => {
    const id = (track.contentHash ? byHash.get(track.contentHash) : undefined) ?? byId.get(track.id)?.track.id;
    return id !== undefined && hiddenIds.has(id) ? undefined : id; // ファイルが見つからない曲は、ライブラリに無い曲と同じに扱う
  }, [byHash, byId, hiddenIds]);
  // 記録に残っている曲の、今のキー。再生の記録は、登録し直した曲（ID もハッシュも違う）も、曲名などで探す
  const currentKey = useCallback((track: TrackMemory, id = resolveMemory(track)) => {
    const now = id === undefined ? undefined : byId.get(id)?.track;
    return now && { id: now.id, contentHash: now.content_hash ?? undefined };
  }, [byId, resolveMemory]);
  const listens = useMemo(() => {
    const findNamed = finderByNames(tracks, ({ track }) => track);
    return withCurrentKeys(listening.listens, (track) => currentKey(track) ?? currentKey(track, findNamed(track)?.track.id));
  }, [listening.listens, tracks, currentKey]);
  const memoryOf = useCallback((id: string): TrackMemory | undefined => {
    const raw = byId.get(id)?.track;
    if (!raw) return undefined;
    const { title, artist, album, albumArtist, genre } = toTrack(raw);
    return { id: raw.id, contentHash: raw.content_hash ?? undefined, title, artist, album, albumArtist, genre };
  }, [byId]);

  const { profile, ready } = listening;
  const ratings = useMemo(() => ratedLists(profile, resolveMemory), [profile, resolveMemory]);
  const playlists = useMemo(() => {
    const personal = VISIBLE_PERSONAL_LISTS.map((id): LibraryPlaylist => {
      const list = {
        id,
        name: PERSONAL_LISTS[id],
        track_ids: shownIds(ratings[id], resolveMemory),
        created_at: "",
        updated_at: String(profile.revision),
      };
      return { ...list, original: list, scope: "personal", writable: ready, connected: false, pending: false };
    });
    return [...personal, ...library.playlists];
  }, [library.playlists, profile.revision, ratings, ready, resolveMemory]);

  // 元に戻すのは、通知が出てから数秒後。そのときの最新のプレイリストに対して保存する
  const latest = useRef<Pick<Library, "api" | "playlists">>(null);
  const restorePlaylist = (id: string, ids: string[]): Restore => async () => {
    const target = latest.current?.playlists.find((p) => p.id === id);
    if (!target) throw new Error(t("err.playlistNotFound"));
    await latest.current!.api.setPlaylistTracks(target, ids);
  };

  // 個人リストは既存の編集入口を通し、保存先だけをローカルに切り替える。
  const api: Library["api"] = {
    ...library.api,
    async setPlaylistTracks(target, ids) {
      const restore = restorePlaylist(target.id, target.track_ids);
      if (target.scope !== "personal" || !isPersonalList(target.id)) {
        await library.api.setPlaylistTracks(target, ids);
        return restore;
      }
      const id = target.id;
      let operations: RatingChange[] = [];
      await updateProfile(listeningScope, (current) => {
        if (String(current.revision) !== target.updated_at) throw new Error(t("err.listChanged"));
        const displayed = ratedLists(current, resolveMemory)[id];
        const previous = new Map(displayed.map((track) => [resolveMemory(track) ?? track.id, track]));
        const next = ids.flatMap((trackId) => {
          const memory = memoryOf(trackId) ?? previous.get(trackId);
          return memory ? [memory] : [];
        });
        // 並べ替えで、いいねとイマイチが重なって表示されていない記録を失わないようにする。
        const added = next.filter((track) => !previous.has(resolveMemory(track) ?? track.id));
        const mark = id === "personal-current" ? "like" : "star";
        const nextIds = new Set(ids);
        const removed = displayed.filter((track) => {
          const resolved = resolveMemory(track);
          return resolved !== undefined && !nextIds.has(resolved);
        });
        operations = [{ memories: removed, mark, on: false }, { memories: added, mark, on: true }];
        const updated = withMark(withMark(current, removed, mark, false, resolveMemory), added, mark, true, resolveMemory);
        const hidden = updated.lists[id].filter((track) => !displayed.includes(track) && !added.includes(track));
        return {
          ...updated,
          currentSince: id === "personal-current" && next.length ? current.currentSince ?? Date.now() : current.currentSince,
          lists: { ...updated.lists, [id]: [...withUnseen(next, displayed, resolveMemory), ...hidden] },
        };
      }, () => operations);
      return restore;
    },
  };
  latest.current = { api, playlists };

  async function addToPlaylist(id: string, trackIds: string[]): Promise<AddResult> {
    const target = playlists.find((p) => p.id === id);
    if (!target) throw new Error(t("err.playlistNotFound"));
    if (isPersonalList(id)) return setMark(id === "personal-current" ? "like" : "star", trackIds);
    const next = appendTrackIds(target.track_ids, trackIds);
    if (!next) return { message: t("lib.alreadyInSelected", { name: target.name }), added: 0 };
    const undo = await api.setPlaylistTracks(target, next);
    const added = next.length - target.track_ids.length;
    return { message: t("lib.addedCount", { name: target.name, count: added }), added, playlistId: target.id, undo };
  }

  // 曲の評価。イマイチは一覧にせず、評価とシャッフルの除外に利用する。
  const marks = useMemo(() => ({
    like: new Set(shownIds(ratings[MARK_LISTS.like], resolveMemory)),
    dislike: new Set(shownIds(ratings[MARK_LISTS.dislike], resolveMemory)),
    star: new Set(shownIds(ratings[MARK_LISTS.star], resolveMemory)),
  }), [ratings, resolveMemory]);

  const restoreMarksOf = (before: ListeningProfile, memories: TrackMemory[], mark: TrackMark): Restore => async () => {
    let changes: RatingChange[] = [];
    await updateProfile(listeningScope, (current) => {
      const restored = restoreMarks(current, before, memories, mark, resolveMemory);
      changes = restored.changes;
      return restored.profile;
    }, () => changes);
  };

  async function setMark(mark: TrackMark, trackIds: string[]): Promise<AddResult> {
    if (!ready) throw new Error(t("err.deviceListFailed"));
    const memories = [...new Set(trackIds)].flatMap((id) => memoryOf(id) ?? []);
    const id = MARK_LISTS[mark];
    let added = 0;
    let before = profile;
    await updateProfile(listeningScope, (current) => {
      before = current;
      const rated = ratedLists(current, resolveMemory)[id];
      const existing = new Set(shownIds(rated, resolveMemory));
      added = memories.filter((track) => !existing.has(track.id)).length;
      const next = withMark(current, memories, mark, true, resolveMemory);
      return mark === "like" && added && next.currentSince === null ? { ...next, currentSince: Date.now() } : next;
    }, () => [{ memories, mark, on: true }]);
    const name = PERSONAL_LISTS[id];
    return { message: added ? t("lib.addedCount", { name, count: added }) : t("lib.alreadyInSelected", { name }), added, playlistId: added ? id : undefined, undo: added ? restoreMarksOf(before, memories, mark) : undefined };
  }

  async function toggleMark(mark: TrackMark, trackId: string) {
    const memory = memoryOf(trackId);
    if (!memory) throw new Error(t("err.playlistNotFound"));
    let on = false;
    let before = profile;
    await updateProfile(listeningScope, (current) => {
      before = current;
      const tracks = ratedLists(current, resolveMemory)[MARK_LISTS[mark]];
      on = withoutTrack(tracks, memory, resolveMemory).length === tracks.length;
      const next = withMark(current, [memory], mark, on, resolveMemory);
      return on && mark === "like" && next.currentSince === null ? { ...next, currentSince: Date.now() } : next;
    }, () => [{ memories: [memory], mark, on }]);
    return { on, undo: restoreMarksOf(before, [memory], mark) };
  }

  const stars = useMemo(() => new Map(starsOf(profile).flatMap((point) => {
    const id = resolveMemory(point.track);
    return id ? [[id, point.stars] as const] : [];
  })), [profile, resolveMemory]);

  async function setStars(trackId: string, value: number | null) {
    const memory = memoryOf(trackId);
    if (!memory) throw new Error(t("err.playlistNotFound"));
    await updateProfile(listeningScope, (current) => withStars(current, memory, value));
  }

  // 季節の調整が変わったときだけ作り直す（お気に入りの付け外しのたびに、棚を全曲で選び直さないため）
  const seasonPins = useMemo(() => pinsBySeason(withCurrentKeys(profile.seasonPins ?? [], (track) => currentKey(track))), [profile.seasonPins, currentKey]);
  async function setSeasonPins(changes: SeasonChange[]) {
    const pins = changes.flatMap(({ season, trackIds, mode }) => trackIds.flatMap((id) => {
      const memory = memoryOf(id);
      return memory ? [{ season, memory, mode }] : [];
    }));
    if (!pins.length) throw new Error(t("err.playlistNotFound"));
    // 何曲・いくつの季節でも、記録の書き込みは 1 回にまとめる
    await updateProfile(listeningScope, (current) => pins.reduce((profile, { season, memory, mode }) =>
      mode === null ? withoutPin(profile, season, memory) : withPin(profile, season, memory, mode), current));
  }

  return (
    <LibraryContext.Provider value={{ ...library, baseUrl, reload, api, playlists, addToPlaylist, listening: { ...listening, listens }, syncFailed, listeningScope, resolveMemory, marks, canMark: ready, setMark, toggleMark, stars, setStars, seasonPins, setSeasonPins }}>
      {children}
    </LibraryContext.Provider>
  );
}

export function useLibrary(): Library {
  const library = useContext(LibraryContext);
  if (!library) throw new Error("useLibrary は LibraryProvider の中で使ってください");
  return library;
}

import type { ApiTrack, LocalPlaylist, LocalTrack, Playlist } from "../qiDrive/client";

export type CatalogTrack = {
  track: ApiTrack;
  server?: ApiTrack;
  device?: LocalTrack;
};

export type LibraryPlaylist = Playlist & {
  scope: "server" | "device" | "demo" | "personal";
  original: Playlist | LocalPlaylist;
  // 曲の追加・取り外し・順番の変更ができるか。サーバーにつながっていなくても、できる
  // （つながっていない間の変更は「未送信の変更」として溜め、つながったら送る）
  writable: boolean;
  // 名前の変更・削除・並べ替えができるか。サーバーのプレイリストは、サーバーにつながっているときだけ
  connected: boolean;
  // サーバーに送っていない変更があるか
  pending: boolean;
};

// 曲のジャンルの変更（複数のジャンルは「; 」区切り）
export type GenreChange = { id: string; from: string; to: string };

type Names = { title: string | null; artist: string | null; album: string | null };
const nameKey = ({ title, artist, album }: Names) =>
  (title?.trim() && artist?.trim() ? JSON.stringify([title, artist, album ?? ""].map((name) => name.trim().toLowerCase())) : null);

// 曲名・アーティスト名・アルバム名が同じ項目を探す。取り違えないように、同じ名前が 2 つ以上あるものは見つからないことにする
export function finderByNames<T>(items: readonly T[], namesOf: (item: T) => Names): (names: Names) => T | undefined {
  const found = new Map<string, T | undefined>();
  for (const item of items) {
    const key = nameKey(namesOf(item));
    if (key) found.set(key, found.has(key) ? undefined : item);
  }
  return (names) => found.get(nameKey(names) ?? "");
}

// 画面に出していない曲（ファイルが見つからない曲）を、元の並びで直前にあった曲の後ろへ戻す。
// プレイリストを画面の曲だけで保存して、隠れている曲を消してしまわないため
export function restoreHidden(ids: string[], before: string[], hidden: ReadonlySet<string>): string[] {
  const result = [...ids];
  before.forEach((id, i) => {
    if (!hidden.has(id) || result.includes(id)) return;
    const previous = before.slice(0, i).reverse().find((x) => result.includes(x));
    result.splice(previous === undefined ? 0 : result.indexOf(previous) + 1, 0, id);
  });
  return result;
}

export type ServerLibrary = { tracks: ApiTrack[]; playlists: Playlist[] };
export type DeviceLibrary = { tracks: LocalTrack[]; playlists: LocalPlaylist[] };

export function makeCatalog(
  server: ServerLibrary | null,
  device: DeviceLibrary,
  online: boolean,
  demo = false,
  saved: readonly string[] = [], // 端末に保存済みの曲の ID。サーバーにファイルが無くても聴けるので、隠さない
) {
  const byId = new Map<string, CatalogTrack>();
  const byHash = new Map<string, CatalogTrack>();
  const tracks: CatalogTrack[] = [];
  const localByRemote = new Map(device.playlists.filter((p) => p.remote_id).map((p) => [p.remote_id, p]));
  const deviceIdsShown = new Set<string>();

  for (const raw of server?.tracks ?? []) {
    const hash = raw.content_hash;
    const previous = hash ? byHash.get(hash) : undefined;
    if (previous) {
      byId.set(raw.id, previous);
      // 同一音源の参照先が複数あるなら、実際に再生できる方を使う。
      if (previous.server?.source_missing && !raw.source_missing) {
        previous.server = raw;
        previous.track = { ...raw, id: previous.track.id };
      }
      continue;
    }
    const entry = { track: raw, server: demo ? undefined : raw };
    tracks.push(entry);
    byId.set(raw.id, entry);
    if (hash) byHash.set(hash, entry);
  }

  // サーバーでタグを編集すると、端末のファイルとハッシュが合わなくなる。曲名などと長さが同じなら、同じ曲とみなす
  const findNamed = finderByNames(tracks, ({ track }) => track);
  const deviceHashes = new Set(device.tracks.map((raw) => raw.content_hash));
  function renamedTwin(raw: LocalTrack) {
    const twin = findNamed(raw);
    if (!twin || twin.device || deviceHashes.has(twin.track.content_hash ?? "")) return undefined;
    return Math.abs(twin.track.duration_ms - raw.duration_ms) <= 1000 ? twin : undefined;
  }

  for (const raw of device.tracks) {
    const shared = byHash.get(raw.content_hash) ?? renamedTwin(raw);
    if (shared) {
      shared.device = raw;
      byId.set(raw.id, shared);
      continue;
    }
    const entry = {
      track: {
        id: raw.id,
        source_path: raw.path,
        title: raw.title,
        artist: raw.artist,
        album_artist: raw.album_artist,
        album: raw.album,
        genre: raw.genre,
        duration_ms: raw.duration_ms,
        format: raw.format,
        content_hash: raw.content_hash,
      },
      device: raw,
    };
    tracks.push(entry);
    byId.set(raw.id, entry);
    byHash.set(raw.content_hash, entry);
  }

  // ファイルが見つからない曲は、一覧にもプレイリストにも出さない。byId には残し、ファイルが戻ればまた出る
  const playableSaved = new Set(saved.map((id) => byId.get(id)));
  const missing = tracks.filter((entry) => entry.track.source_missing && !entry.device && !playableSaved.has(entry));
  const hiddenIds = new Set(missing.map(({ track }) => track.id));
  const screenIds = (ids: string[]) => [...new Set(ids.map((id) => byId.get(id)?.track.id ?? id))];
  const shownIds = (ids: string[]) => screenIds(ids).filter((id) => !hiddenIds.has(id));

  function display(original: Playlist | LocalPlaylist, scope: LibraryPlaylist["scope"], id = original.id): LibraryPlaylist {
    return {
      ...original,
      id,
      created_at: "created_at" in original ? original.created_at : "",
      // 画面の曲 ID にそろえる。API に保存するときは元の参照先の ID に戻す。
      track_ids: shownIds(original.track_ids),
      scope,
      original,
      writable: true,
      connected: scope !== "server" || online,
      pending: false,
    };
  }

  const playlists = (server?.playlists ?? []).map((raw) => {
    const local = localByRemote.get(raw.id);
    if (local) deviceIdsShown.add(local.id);
    return local && !online
      ? display(local, "device", raw.id)
      : display(raw, demo ? "demo" : "server");
  });

  for (const raw of device.playlists) {
    if (!deviceIdsShown.has(raw.id)) playlists.push(display(raw, "device", `device:${raw.id}`));
  }

  return { tracks: tracks.filter(({ track }) => !hiddenIds.has(track.id)), byId, playlists, display, missing, hiddenIds, screenIds, shownIds };
}

// ホーム画面のためのデータの計算（画面から切り離して、テストできるようにしている）。
//   ・最近聴いた曲の記録（端末のブラウザ側の保存領域に、参照先ごとに残す。サーバーには送らない）
//   ・新着のアルバム（追加から日が浅く、まだ聴き終えていないもの）／しばらく聴いていないアルバム／最近聴いたアルバム
//   ・きょうの 1 枚（同じ日は同じアルバム、日が変わると変わる）
import type { Album, Track } from "./libraryData";
import { trackKey } from "../listening/listeningData";

export const RECENT_MAX = 30; // 覚えておく「最近聴いた曲」の数

// 曲が入っているアルバムの鍵（groupAlbums と同じ形）
export function albumKeyOf(t: Track): string {
  return `${t.albumArtist}\u0000${t.album}`;
}

// 最近聴いた曲の ID の並びに、曲を足す（先頭が最新。すでにあれば先頭へ移す。多すぎれば古いものを捨てる）
export function pushRecent(ids: string[], id: string, max = RECENT_MAX): string[] {
  if (ids[0] === id) return ids;
  return [id, ...ids.filter((x) => x !== id)].slice(0, max);
}

// 最近聴いたアルバム（聴いた順。同じアルバムは 1 つにまとめる）
export function recentAlbums(albums: Album[], tracks: Track[], recentIds: string[], max: number): Album[] {
  const albumByKey = new Map(albums.map((a) => [a.key, a]));
  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const out: Album[] = [];
  const seen = new Set<string>();
  for (const id of recentIds) {
    const t = trackById.get(id);
    if (!t) continue; // 消えた曲・別の参照先の曲は飛ばす
    const key = albumKeyOf(t);
    const album = albumByKey.get(key);
    if (!album || seen.has(key)) continue;
    seen.add(key);
    out.push(album);
    if (out.length >= max) break;
  }
  return out;
}

// ===== 新着の棚：追加から日が浅く、まだ聴き終えていないアルバム =====

export const FRESH_DAYS = 30; // 追加から、この日数を過ぎたアルバムは、新着にしない
export const BULK_MIN_TRACKS = 100; // 1 日にこれだけ（かつ、ライブラリの 3 割を超えて）追加された日は、一括の取り込みとみなす
export const BULK_SHARE = 0.3;
export const REDISCOVER_DAYS = 60; // 最後に聴いてから、この日数がたったアルバムを「しばらく聴いていない」とみなす
const DAY_MS = 24 * 60 * 60 * 1000;

// サーバーの登録日時（「2026-11-26 15:52:13」。UTC）をミリ秒にする。読めなければ NaN
function addedMs(addedAt: string): number {
  return Date.parse(`${addedAt.replace(" ", "T")}Z`);
}

// 一括で取り込まれた日（「2026-12-07」の形）。最初にライブラリを作った日や、サーバーを建て直した日は、全曲が同じ日に並ぶ。
// その日の曲は「新しく追加した曲」ではないので、新着にしない
export function bulkDays(tracks: Track[]): Set<string> {
  const counts = new Map<string, number>();
  for (const t of tracks) {
    if (Number.isNaN(addedMs(t.addedAt))) continue;
    const day = t.addedAt.slice(0, 10);
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  const bulk = new Set<string>();
  for (const [day, count] of counts) {
    if (count >= BULK_MIN_TRACKS && count > tracks.length * BULK_SHARE) bulk.add(day);
  }
  return bulk;
}

// 曲ごとの、最後に聴いた時刻（ミリ秒）。聴いた記録は曲の鍵（trackKey）で引く
export type LastHeard = ReadonlyMap<string, number>;

// 新着のアルバム：追加から FRESH_DAYS 日以内で、まだ全曲は聴いていないもの。新しい順。
//   ・アルバムの追加日は、中でいちばん新しい曲の日（あとから 1 曲足したアルバムも、新着になる）
//   ・一括で取り込まれた日に追加された曲は、新着にしない
//   ・アルバムの曲をすべて聴いたら、棚から外れる
// 当てはまるものが無ければ空（棚ごと出さない）
export function freshAlbums(albums: Album[], tracks: Track[], heard: LastHeard, now: number, max: number): Album[] {
  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const bulk = bulkDays(tracks);
  const since = now - FRESH_DAYS * DAY_MS;
  return albums
    .map((album, order) => {
      const members = album.trackIds.flatMap((id) => trackById.get(id) ?? []);
      let at = Number.NEGATIVE_INFINITY;
      for (const t of members) {
        const ms = addedMs(t.addedAt);
        if (!Number.isNaN(ms) && !bulk.has(t.addedAt.slice(0, 10)) && ms > at) at = ms;
      }
      const allHeard = members.length > 0 && members.every((t) => heard.has(trackKey(t)));
      return { album, at, allHeard, order };
    })
    .filter((x) => x.at >= since && x.at <= now + DAY_MS && !x.allHeard)
    .sort((x, y) => y.at - x.at || x.order - y.order)
    .slice(0, max)
    .map((x) => x.album);
}

// しばらく聴いていないアルバム：前に聴いたことがあり、最後に聴いてから REDISCOVER_DAYS 日以上たったもの。
// 日付ごとに並びが変わる（同じ日は同じ並び）。当てはまるものが無ければ空
export function rediscoverAlbums(albums: Album[], tracks: Track[], heard: LastHeard, now: number, day: string, max: number): Album[] {
  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const limit = now - REDISCOVER_DAYS * DAY_MS;
  return albums
    .filter((album) => {
      let last = 0;
      for (const id of album.trackIds) {
        const t = trackById.get(id);
        if (t) last = Math.max(last, heard.get(trackKey(t)) ?? 0);
      }
      return last > 0 && last <= limit;
    })
    .map((album) => ({ album, rank: hashOf(`${day}\u0000${album.key}`) }))
    .sort((x, y) => x.rank - y.rank)
    .slice(0, max)
    .map((x) => x.album);
}

// 日付（「2026-11-27」の形）から、いつも同じ数を作る（日付が同じなら同じ、変わると別の数）
function hashOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// きょうの 1 枚。ジャケットのあるアルバムの中から選ぶ（無ければ全部の中から）。アルバムが無ければ null
export function albumOfTheDay(albums: Album[], day: string): Album | null {
  const withCover = albums.filter((a) => a.coverTrackId !== null);
  const pool = withCover.length > 0 ? withCover : albums;
  if (pool.length === 0) return null;
  return pool[hashOf(day) % pool.length];
}

// 端末の今日の日付（「2026-11-27」の形。日付の切り替わりは端末の時計に合わせる）
export function todayKey(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

// ===== 最近聴いた曲の保存（参照先ごと。保存できない環境では、その回だけの記録になる） =====
const recentKey = (mode: string) => `mujica.recent.${mode}`;

export function loadRecent(mode: string): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(recentKey(mode)) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function saveRecent(mode: string, ids: string[]): void {
  try {
    localStorage.setItem(recentKey(mode), JSON.stringify(ids));
  } catch {
    // 保存できなくても、画面の動きには関係しない
  }
}

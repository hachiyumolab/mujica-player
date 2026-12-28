import { compareText, t } from "../i18n";
import { genreNames } from "../screens/genreStyle";
import { isUnsetLabel } from "../screens/libraryData";
import type { SeasonPin } from "./seasonPins";
import type { StarPoint } from "./starPoints";
// 画面と保存の双方で使う曲の参照。曲を外した後も、当時の名前を表示できる。
export type TrackMemory = {
  id: string;
  contentHash?: string;
  title: string;
  artist: string;
  album: string;
  albumArtist?: string;
  genre?: string;
};

export type Listen = {
  id: string;
  scope: string;
  track: TrackMemory;
  startedAt: number;
  counted: boolean;
};

// 読むたびに、今の言語の名前にする。
// 以前のお気に入りは「いいね」、スター付きは「お気に入り」として同じ記録を使う。
// 「イマイチ」は評価と全曲シャッフルの除外に使い、プレイリストには並べない。
export const PERSONAL_LISTS = {
  get "personal-current"() { return t("personal.current"); },
  get "personal-favorites"() { return t("personal.favorites"); },
  get "personal-dislikes"() { return t("mark.dislikeShort"); },
};
export type PersonalListId = keyof typeof PERSONAL_LISTS;
export const VISIBLE_PERSONAL_LISTS = ["personal-current", "personal-favorites"] as const;
export type VisiblePersonalListId = (typeof VISIBLE_PERSONAL_LISTS)[number];

export function isPersonalList(id: string): id is VisiblePersonalListId {
  return id === "personal-current" || id === "personal-favorites";
}

// 曲の評価と保存先。既存の同期種別と ID はそのまま使う。
export type TrackMark = "like" | "dislike" | "star";
export const MARK_LISTS: Record<TrackMark, PersonalListId> = { like: "personal-current", dislike: "personal-dislikes", star: "personal-favorites" };
// いいねとイマイチは、どちらか一方だけ付く。お気に入りは、どちらとも一緒に付けられる
export function exclusiveMarks(mark: TrackMark): readonly TrackMark[] {
  return mark === "star" ? ["star"] : ["dislike", "like"];
}

// listed の印が付いた曲だけの一覧で、この印を押すと、曲が一覧から消えるか（いいねの一覧では、イマイチを付けても消える）
export function leavesList(mark: TrackMark, listed: readonly TrackMark[]): boolean {
  return listed.some((kind) => exclusiveMarks(kind).includes(mark));
}

function memoryKeys(track: TrackMemory, resolve: (track: TrackMemory) => string | undefined): string[] {
  return [trackKey(track), `id:${resolve(track) ?? track.id}`];
}

// 同期の途中などで、いいねとイマイチの両方が残っている曲は、イマイチだけを見せる（保存した内容は変えない）。
export function ratedLists(profile: ListeningProfile, resolve: (track: TrackMemory) => string | undefined): ListeningProfile["lists"] {
  const { like, dislike } = MARK_LISTS;
  const disliked = new Set(profile.lists[dislike].flatMap((track) => memoryKeys(track, resolve)));
  return { ...profile.lists, [like]: profile.lists[like].filter((track) => !memoryKeys(track, resolve).some((key) => disliked.has(key))) };
}

// 印を付ける・外す。いいねとイマイチは、片方を付けるともう片方が外れる。
export function withMark(profile: ListeningProfile, memories: TrackMemory[], mark: TrackMark, on: boolean,
  resolve: (track: TrackMemory) => string | undefined): ListeningProfile {
  const targets = new Map(memories.flatMap((track) => memoryKeys(track, resolve).map((key) => [key, track] as const)));
  if (!targets.size) return profile;
  const lists = { ...profile.lists };
  let changed = false;
  for (const kind of exclusiveMarks(mark)) {
    const id = MARK_LISTS[kind];
    const before = profile.lists[id];
    const adding = on && kind === mark;
    const remaining: TrackMemory[] = [];
    const used = new Set<string>();
    for (const track of before) {
      const target = memoryKeys(track, resolve).map((key) => targets.get(key)).find((value) => value !== undefined);
      if (!target) { remaining.push(track); continue; }
      if (!adding || used.has(trackKey(target))) continue;
      used.add(trackKey(target));
      // 新しく操作した評価は、同期で使う音源の現在のキーへそろえる。
      remaining.push(trackKey(track) === trackKey(target) && track.id === target.id ? track : target);
    }
    if (adding) {
      for (const track of memories) {
        const key = trackKey(track);
        if (used.has(key)) continue;
        used.add(key);
        remaining.push(track);
      }
    }
    if (remaining.length !== before.length || remaining.some((track, i) => track !== before[i])) {
      lists[id] = remaining;
      changed = true;
    }
  }
  return changed ? { ...profile, lists } : profile;
}

// memories の評価を、before のときの状態に戻す（いいねの並び順も戻る）。ほかの曲の評価は、今のまま残す。
// changes は、同期に記録する変更
export function restoreMarks(current: ListeningProfile, before: ListeningProfile, memories: TrackMemory[], mark: TrackMark,
  resolve: (track: TrackMemory) => string | undefined): { profile: ListeningProfile; changes: { memories: TrackMemory[]; mark: TrackMark; on: boolean }[] } {
  const keysOf = (tracks: TrackMemory[]) => new Set(tracks.flatMap((track) => memoryKeys(track, resolve)));
  const within = (keys: Set<string>) => (track: TrackMemory) => memoryKeys(track, resolve).some((key) => keys.has(key));
  const targeted = within(keysOf(memories));
  const lists = { ...current.lists };
  const changes = [{ memories, mark, on: false }];
  for (const kind of exclusiveMarks(mark)) {
    const id = MARK_LISTS[kind];
    const others = current.lists[id].filter((track) => !targeted(track));
    const isOther = within(keysOf(others));
    const isOld = within(keysOf(before.lists[id]));
    lists[id] = [...before.lists[id].filter((track) => targeted(track) || isOther(track)), ...others.filter((track) => !isOld(track))];
    changes.push({ memories: memories.filter(isOld), mark: kind, on: true });
  }
  return { profile: { ...current, lists }, changes };
}

// 個人リストから、1 曲を外す（同じ音源として扱うものは、すべて外す）
export function withoutTrack(tracks: TrackMemory[], memory: TrackMemory, resolve: (track: TrackMemory) => string | undefined): TrackMemory[] {
  const key = trackKey(memory);
  return tracks.filter((track) => trackKey(track) !== key && (resolve(track) ?? track.id) !== memory.id);
}

export type PastList = { id: string; startedAt: number; endedAt: number; tracks: TrackMemory[] };
export type ListeningProfile = {
  revision: number;
  currentSince: number | null;
  lists: Record<PersonalListId, TrackMemory[]>;
  past: PastList[];
  seasonPins?: SeasonPin[]; // 季節の曲への調整（足した曲・外した曲）。古い記録には無い
  stars?: StarPoint[]; // 曲ごとのスター（1〜5 個）。古い記録には無い
};

function emptyRatings(): ListeningProfile["lists"] {
  return { "personal-current": [], "personal-favorites": [], "personal-dislikes": [] };
}

export function emptyProfile(): ListeningProfile {
  return { revision: 0, currentSince: null, lists: emptyRatings(), past: [] };
}

// 古い端末の記録にはイマイチの一覧が無いので、空の一覧として読む。
export function normalizeProfile(profile?: ListeningProfile): ListeningProfile {
  if (!profile) return emptyProfile();
  if (profile.lists["personal-dislikes"]) return profile;
  return { ...profile, lists: { ...profile.lists, "personal-dislikes": [] } };
}

// お気に入り・スター付き（lists）と、過去の選曲（past）を、指定した分だけ空にする。何も消えなければ、渡されたものをそのまま返す
export function clearedProfile(profile: ListeningProfile, parts: { lists?: boolean; past?: boolean }): ListeningProfile {
  const hasLists = Object.values(profile.lists).some((tracks) => tracks.length > 0) || (profile.stars?.length ?? 0) > 0;
  const clearLists = Boolean(parts.lists) && hasLists;
  const clearPast = Boolean(parts.past) && profile.past.length > 0;
  if (!clearLists && !clearPast) return profile;
  return {
    ...profile,
    lists: clearLists ? emptyRatings() : profile.lists,
    stars: clearLists ? [] : profile.stars,
    past: clearPast ? [] : profile.past,
  };
}

// 個人リストで、画面に出す曲の ID（ライブラリで見つかる曲だけ。同じ曲は 1 つ）。
// 見つからない曲（消えた曲など）まで数えると、件数と一覧が合わなくなる
export function shownIds(tracks: TrackMemory[], resolve: (track: TrackMemory) => string | undefined): string[] {
  return [...new Set(tracks.flatMap((track) => resolve(track) ?? []))];
}

// 画面で並べ直した個人リストに、画面に出ていない曲（ライブラリで見つからない曲）を後ろに足して戻す。
// 並べ替えや削除で、見えない曲まで消さないため（曲がライブラリに戻れば、また出る）
export function withUnseen(next: TrackMemory[], current: TrackMemory[], resolve: (track: TrackMemory) => string | undefined): TrackMemory[] {
  return [...next, ...current.filter((track) => resolve(track) === undefined)];
}

export function trackKey(track: Pick<TrackMemory, "id" | "contentHash">): string {
  return track.contentHash ? `hash:${track.contentHash}` : `id:${track.id}`;
}

// タグの編集などで曲の ID やハッシュが変わっても、今の曲の記録として数えられるように、今の曲のキーに付け替える。
// 当時の曲名などは残す。current は、記録の曲に当たる今の曲（無ければ undefined）
export function withCurrentKeys<T extends { track: TrackMemory }>(
  records: readonly T[], current: (track: TrackMemory) => Pick<TrackMemory, "id" | "contentHash"> | undefined,
): T[] {
  return records.map((record) => {
    const now = current(record.track);
    if (!now || trackKey(now) === trackKey(record.track)) return record;
    return { ...record, track: { ...record.track, id: now.id, contentHash: now.contentHash } };
  });
}

// 曲ごとの再生回数（曲のキー → 回数）。数えるのは、ちゃんと聴いた回（counted）だけ。並べ替えの「再生回数」に使う
export function playCounts(listens: Listen[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const event of listens) {
    if (!event.counted) continue;
    const key = trackKey(event.track);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function listenThreshold(duration: number): number {
  return Number.isFinite(duration) && duration > 0 ? Math.min(30, duration / 2) : 30;
}

// 経過した時計時間で上限をかけ、シークで移動した分は聴取時間に含めない。
export function heardDelta(previous: number, position: number, elapsed: number, rate: number): number {
  const delta = position - previous;
  return delta > 0 && elapsed >= 0 && delta <= elapsed * rate + 0.25 ? Math.min(delta, elapsed * rate) : 0;
}

export type Period = "month" | "year" | "all";
export type RankingKind = "track" | "artist" | "album";

export function rankedListens(listens: Listen[], period: Period, kind: RankingKind, now = new Date()) {
  const start = period === "all" ? -Infinity
    : new Date(now.getFullYear(), period === "month" ? now.getMonth() : 0, 1).getTime();
  const end = period === "all" ? Infinity
    : new Date(now.getFullYear() + (period === "year" ? 1 : 0), period === "month" ? now.getMonth() + 1 : 0, 1).getTime();
  const groups = new Map<string, { key: string; label: string; detail: string; count: number; track?: TrackMemory }>();
  for (const event of listens) {
    if (!event.counted || event.startedAt < start || event.startedAt >= end) continue;
    const { track } = event;
    const artist = track.albumArtist || track.artist;
    const key = kind === "track" ? trackKey(track) : kind === "artist" ? track.artist : JSON.stringify([artist, track.album]);
    const existing = groups.get(key);
    if (existing) existing.count += 1;
    else groups.set(key, {
      key,
      label: kind === "track" ? track.title : kind === "artist" ? track.artist || t("listening.unknownArtist") : track.album || t("listening.noAlbum"),
      detail: kind === "track" ? track.artist : kind === "album" ? artist : "",
      count: 1,
      track: kind === "track" ? track : undefined,
    });
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || compareText(a.label, b.label));
}

export function rediscoverTracks(listens: Listen[], now = Date.now()) {
  const stats = new Map<string, { track: TrackMemory; last: number; count: number }>();
  for (const { track, startedAt, counted } of listens) {
    const key = trackKey(track);
    const earlier = stats.get(key);
    stats.set(key, {
      track: !earlier || earlier.last < startedAt ? track : earlier.track,
      last: Math.max(startedAt, earlier?.last ?? startedAt),
      count: (earlier?.count ?? 0) + Number(counted),
    });
  }
  return [...stats.values()]
    .filter(({ last, count }) => count >= 2 && last <= now - 30 * 86_400_000)
    .sort((a, b) => b.count - a.count || a.last - b.last);
}

type DiscoveryKind = "unheard" | "previewed" | "overdue" | "lessPlayed";
// 読むたびに、今の言語の文にする
const DISCOVERY_LABELS = Object.fromEntries((["unheard", "previewed", "overdue", "lessPlayed"] as const).map((kind) => [kind, {
  get title() { return t(`discovery.${kind}.title`); },
  get reason() { return t(`discovery.${kind}.reason`); },
}])) as Record<DiscoveryKind, { readonly title: string; readonly reason: string }>;
const DISCOVERY_ORDER: Record<DiscoveryKind, number> = { unheard: 0, previewed: 1, overdue: 2, lessPlayed: 3 };
const DISCOVERY_AGE = 30 * 86_400_000;

type ListeningCandidate<T> = { track: T; kind: DiscoveryKind; count: number; last: number };

// 曲IDが端末とサーバーで変わっていても、同じ音源の履歴としてまとめる。
function listeningCandidates<T extends TrackMemory>(tracks: T[], listens: Listen[], now: number): ListeningCandidate<T>[] {
  const byId = new Set(tracks.map(({ id }) => id));
  const byKey = new Map(tracks.map((track) => [trackKey(track), track.id]));
  const stats = new Map<string, { count: number; last: number }>();
  for (const { track, startedAt, counted } of listens) {
    const id = byKey.get(trackKey(track)) ?? track.id;
    if (!byId.has(id)) continue;
    const previous = stats.get(id);
    stats.set(id, {
      count: (previous?.count ?? 0) + Number(counted),
      last: Math.max(previous?.last ?? startedAt, startedAt),
    });
  }

  return tracks.map((track) => {
    const history = stats.get(track.id);
    let kind: DiscoveryKind = "unheard";
    if (history) {
      if (!history.count) kind = "previewed";
      else if (history.last <= now - DISCOVERY_AGE) kind = "overdue";
      else kind = "lessPlayed";
    }
    return { track, kind, count: history?.count ?? 0, last: history?.last ?? 0 };
  });
}

function compareListeningHistory(a: ListeningCandidate<TrackMemory>, b: ListeningCandidate<TrackMemory>) {
  return DISCOVERY_ORDER[a.kind] - DISCOVERY_ORDER[b.kind] || a.count - b.count || a.last - b.last;
}

export function homeDiscovery<T extends TrackMemory>(tracks: T[], listens: Listen[], now = Date.now()) {
  const candidates = listeningCandidates(tracks, listens, now).sort(compareListeningHistory);
  const first = candidates[0];
  if (!first) return null;
  return {
    title: DISCOVERY_LABELS[first.kind].title,
    tracks: candidates.filter(({ kind }) => kind === first.kind).map(({ track }) => track),
  };
}

export function outsidePlaylist<T extends TrackMemory>(tracks: T[], base: TrackMemory[]): T[] {
  const ids = new Set(base.map(({ id }) => id));
  const keys = new Set(base.map(trackKey));
  return tracks.filter((track) => !keys.has(trackKey(track)) && !ids.has(track.id));
}

type Discovery<T extends TrackMemory> = { track: T; reason: string };

export function discoveryTracks<T extends TrackMemory>(
  base: T[], candidates: T[], listens: Listen[], playlists: readonly string[][], now = Date.now(),
): Discovery<T>[] {
  const baseIds = new Set(base.map((track) => track.id));
  const relatedIds = new Set(playlists.filter((ids) => ids.some((id) => baseIds.has(id))).flat());
  const recent = listens.filter((event) => event.counted && now - event.startedAt <= DISCOVERY_AGE);
  const related = [...base, ...recent.map((event) => event.track)];
  const albums = new Set(related.filter((t) => t.album && !isUnsetLabel(t.album))
    .map((t) => JSON.stringify([t.albumArtist || t.artist, t.album])));
  const artists = new Set(related.map((t) => t.artist).filter((name) => name && !isUnsetLabel(name)));
  const genres = new Set(related.flatMap((t) => genreNames(t.genre ?? "")));
  return listeningCandidates(outsidePlaylist(candidates, base), listens, now)
    .map((candidate) => {
      const { track } = candidate;
      if (track.album && albums.has(JSON.stringify([track.albumArtist || track.artist, track.album]))) {
        return { ...candidate, priority: 4, relation: t("relation.album", { name: track.album }) };
      }
      if (track.artist && artists.has(track.artist)) {
        return { ...candidate, priority: 3, relation: t("relation.artist", { name: track.artist }) };
      }
      if (relatedIds.has(track.id)) return { ...candidate, priority: 2, relation: t("relation.playlist") };
      const sharedGenre = genreNames(track.genre ?? "").find((name) => genres.has(name));
      if (sharedGenre) return { ...candidate, priority: 1, relation: t("relation.genre", { name: sharedGenre }) };
      return { ...candidate, priority: 0, relation: undefined };
    })
    .sort((a, b) => compareListeningHistory(a, b) || b.priority - a.priority)
    .map(({ track, kind, relation }) => ({
      track,
      reason: relation ? `${DISCOVERY_LABELS[kind].reason} · ${relation}` : DISCOVERY_LABELS[kind].reason,
    }));
}

export function mixDiscovery<T extends TrackMemory>(base: T[], options: Discovery<T>[]) {
  const queue: T[] = [];
  const added: Discovery<T>[] = [];
  const places = Math.max(1, Math.floor(base.length / 4));
  for (const [index, track] of base.entries()) {
    queue.push(track);
    const option = options[added.length];
    if (option && added.length < places && ((index + 1) % 4 === 0 || index === base.length - 1)) {
      queue.push(option.track);
      added.push(option);
    }
  }
  return { queue, added };
}

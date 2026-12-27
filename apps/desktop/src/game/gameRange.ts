// クイズと RIZM で使う、曲の範囲（すべての曲・プレイリスト・アルバム・ジャンル）。一覧と、選んだ範囲の保存。
import { useState } from "react";
import { readPref, writePref } from "../screens/gridView";
import { foldName, sortEntries, type ArtistSort } from "./artistPicker";

export type RangeKind = "playlist" | "album" | "genre";
export const RANGE_KINDS: RangeKind[] = ["playlist", "album", "genre"];

/** 選んだ範囲。null は「すべての曲」 */
export type GameRange = { kind: RangeKind; id: string } | null;

/** 範囲に選べる、プレイリスト・アルバム・ジャンルの 1 つ */
export type RangeGroup = {
  kind: RangeKind;
  id: string;
  name: string;
  artist?: string; // アルバムのアーティスト
  trackIds: readonly string[];
  arts: string[]; // 重ねて見せるジャケット（最大 3 枚。先頭が代表）
};

export type RangeEntry = RangeGroup & { count: number; playable: boolean; heardAt: number | null };

const isRange = (value: unknown): value is GameRange => value === null
  || (typeof value === "object" && RANGE_KINDS.includes((value as { kind: RangeKind }).kind) && typeof (value as { id: unknown }).id === "string");

/** 前に選んだ範囲（端末に覚える）。まだ選んでいなければ undefined */
export function useSavedRange(game: "quiz" | "rhythm") {
  const key = `game.range.${game}`;
  const [range, setRange] = useState(() => readPref<GameRange | undefined>(key, undefined, (value): value is GameRange => isRange(value)));
  const save = (next: GameRange) => {
    writePref(key, next);
    setRange(next);
  };
  return [range, save] as const;
}

/** 選んだ範囲の中身。消したプレイリストなど、もう無いものは null（すべての曲として扱う） */
export const groupOf = (groups: readonly RangeGroup[], range: GameRange | undefined): RangeGroup | null =>
  range ? groups.find(({ kind, id }) => kind === range.kind && id === range.id) ?? null : null;

/** 範囲の中の曲 */
export function tracksIn<T extends { id: string }>(tracks: T[], group: RangeGroup | null): T[] {
  if (!group) return tracks;
  const ids = new Set(group.trackIds);
  return tracks.filter(({ id }) => ids.has(id));
}

/**
 * 範囲に選べるものの一覧。countOf は、そのゲームで使える曲の数え方。
 * 使える曲が minSongs に届かないものは出さない。検索したときは、1 曲でもあれば playable: false で出す（アーティスト検定と同じ）。
 * sort が null なら、渡した順のまま
 */
export function rangeEntries<T extends { id: string; heardAt?: number }>(
  groups: readonly RangeGroup[], tracks: readonly T[], sort: ArtistSort | null, query: string,
  compareName: (a: string, b: string) => number, minSongs: number, countOf: (songs: T[]) => number,
): RangeEntry[] {
  const byId = new Map(tracks.map((track) => [track.id, track]));
  const needle = foldName(query);
  const entries = groups.flatMap((group): RangeEntry[] => {
    if (needle && !foldName(`${group.name} ${group.artist ?? ""}`).includes(needle)) return [];
    const songs = group.trackIds.flatMap((id) => byId.get(id) ?? []);
    const count = countOf(songs);
    const playable = count >= minSongs;
    if (count === 0 || (!playable && !needle)) return [];
    const heard = songs.flatMap(({ heardAt }) => heardAt ?? []);
    return [{ ...group, count, playable, heardAt: heard.length ? heard.reduce((a, b) => Math.max(a, b)) : null }];
  });
  return sort ? sortEntries(entries, sort, compareName) : entries;
}

// 曲ごとのスター（1〜5 個）。いいね・イマイチ・お気に入りの評価とは別に付ける。
// 季節の調整と同じく、端末の記録（プロフィール）に入れ、同期でほかの端末にも届ける。
import { trackKey, type ListeningProfile, type TrackMemory } from "./listeningData";

export const MAX_STARS = 5;
export type StarPoint = { track: TrackMemory; stars: number };

export const isStars = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_STARS;

export function starsOf(profile: ListeningProfile): StarPoint[] {
  return profile.stars ?? [];
}

// 曲にスターを付ける。stars が null なら外す。すでに同じスターの数なら、渡されたものをそのまま返す
export function withStars(profile: ListeningProfile, track: TrackMemory, stars: number | null): ListeningProfile {
  const key = trackKey(track);
  const points = starsOf(profile);
  const current = points.find((point) => trackKey(point.track) === key);
  if ((current?.stars ?? null) === stars) return profile;
  const rest = points.filter((point) => point !== current);
  return { ...profile, stars: stars === null ? rest : [...rest, { track, stars }] };
}

// スターをすべて外す（設定のリセットで使う）
export function withoutStars(profile: ListeningProfile): ListeningProfile {
  return starsOf(profile).length === 0 ? profile : { ...profile, stars: [] };
}

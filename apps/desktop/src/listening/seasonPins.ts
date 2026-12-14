// 季節の棚の「手で足した曲」と「棚から外した曲」。自動の当たりに、利用者の調整を重ねる。
// お気に入りと同じく、端末の記録（プロフィール）に入れ、同期でほかの端末にも届ける。
import { trackKey, type ListeningProfile, type TrackMemory } from "./listeningData";

export type SeasonMode = "add" | "hide"; // add = 棚に足した曲、hide = 棚から外した曲
export type SeasonPin = { season: string; mode: SeasonMode; track: TrackMemory };

// 同期のキー。季節と曲の組で 1 件になる
export const pinKey = (season: string, track: TrackMemory) => `${season}|${trackKey(track)}`;

export function pinsOf(profile: ListeningProfile): SeasonPin[] {
  return profile.seasonPins ?? [];
}

// 季節と曲の組に、足す／外すの印を付ける。すでに同じ印なら、渡されたものをそのまま返す
export function withPin(profile: ListeningProfile, season: string, track: TrackMemory, mode: SeasonMode): ListeningProfile {
  const key = pinKey(season, track);
  const pins = pinsOf(profile);
  if (pins.some((pin) => pinKey(pin.season, pin.track) === key && pin.mode === mode)) return profile;
  return { ...profile, seasonPins: [...pins.filter((pin) => pinKey(pin.season, pin.track) !== key), { season, mode, track }] };
}

// 印を外して、自動の判定に戻す
export function withoutPin(profile: ListeningProfile, season: string, track: TrackMemory): ListeningProfile {
  const key = pinKey(season, track);
  const pins = pinsOf(profile);
  if (!pins.some((pin) => pinKey(pin.season, pin.track) === key)) return profile;
  return { ...profile, seasonPins: pins.filter((pin) => pinKey(pin.season, pin.track) !== key) };
}

export function withoutPins(profile: ListeningProfile): ListeningProfile {
  return pinsOf(profile).length === 0 ? profile : { ...profile, seasonPins: [] };
}

// 季節ごとの印。曲のキー → 印
export function pinsBySeason(pins: readonly SeasonPin[]): Map<string, Map<string, SeasonPin>> {
  const bySeason = new Map<string, Map<string, SeasonPin>>();
  for (const pin of pins) {
    const inner = bySeason.get(pin.season) ?? new Map<string, SeasonPin>();
    inner.set(trackKey(pin.track), pin);
    bySeason.set(pin.season, inner);
  }
  return bySeason;
}

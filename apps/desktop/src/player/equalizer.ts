// 1 オクターブ間隔の 10 バンド。保存値は dB で、初期設定では音に手を加えない。
export const EQ_FREQUENCIES = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
export const EQ_LIMIT = 12;
export const EQ_NAME_LIMIT = 40;
export type EqCurve = { gains: readonly number[]; preamp: number };
export type SavedEqPreset = EqCurve & { name: string };
export type Equalizer = EqCurve & { enabled: boolean; selected: string; saved: readonly SavedEqPreset[] };

export const EQ_PRESETS = {
  flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bass: [5, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  vocal: [-2, -2, -1, 0, 2, 3, 4, 2, 0, -1],
  treble: [0, 0, 0, 0, 0, 0, 1, 2, 4, 5],
  night: [-4, -3, -2, 0, 1, 2, 1, 0, -2, -3],
} as const;
export type BuiltinEqPreset = keyof typeof EQ_PRESETS;
export const DEFAULT_EQ: Equalizer = { enabled: false, gains: EQ_PRESETS.flat, preamp: 0, selected: "flat", saved: [] };
export const savedEqKey = (name: string) => `saved:${name}`;
const nameKey = (name: string) => name.toLowerCase();

function decibels(value: unknown, min = -EQ_LIMIT, max = EQ_LIMIT): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : 0;
}

function readCurve(value: Partial<EqCurve>): EqCurve {
  return {
    gains: EQ_FREQUENCIES.map((_, i) => decibels(Array.isArray(value.gains) ? value.gains[i] : 0)),
    preamp: decibels(value.preamp, -EQ_LIMIT, 0),
  };
}

// 古い設定や、一部の値が欠けた設定でも、範囲内の値だけを使う。
export function readEqualizer(value: unknown): Equalizer {
  if (typeof value !== "object" || value === null) return DEFAULT_EQ;
  const fields = value as Partial<Equalizer>;
  const saved: SavedEqPreset[] = [];
  const names = new Set<string>();
  if (Array.isArray(fields.saved)) {
    for (const entry of fields.saved) {
      const name = typeof entry?.name === "string" ? entry.name.trim().slice(0, EQ_NAME_LIMIT) : "";
      const key = nameKey(name);
      if (!name || names.has(key)) continue;
      names.add(key);
      saved.push({ name, ...readCurve(entry) });
    }
  }
  const curve = readCurve(fields);
  const found = findCurve(saved, fields.selected);
  const selected = found && found.preamp === curve.preamp && found.gains.every((gain, i) => gain === curve.gains[i])
    ? fields.selected ?? "custom" : "custom";
  return { ...curve, enabled: fields.enabled === true, selected, saved };
}

function findCurve(saved: readonly SavedEqPreset[], key?: string): EqCurve | undefined {
  if (key && Object.prototype.hasOwnProperty.call(EQ_PRESETS, key)) return { gains: EQ_PRESETS[key as BuiltinEqPreset], preamp: 0 };
  return saved.find((preset) => savedEqKey(preset.name) === key);
}

export function chooseEqPreset(eq: Equalizer, key: string): Equalizer {
  const curve = findCurve(eq.saved, key);
  return curve ? { ...eq, gains: curve.gains, preamp: curve.preamp, selected: key } : eq;
}

export function addEqPreset(eq: Equalizer, rawName: string): Equalizer | null {
  const name = rawName.trim().slice(0, EQ_NAME_LIMIT);
  if (!name || eq.saved.some((preset) => nameKey(preset.name) === nameKey(name))) return null;
  const preset = { name, gains: [...eq.gains], preamp: eq.preamp };
  return { ...eq, saved: [...eq.saved, preset], selected: savedEqKey(name) };
}

export function removeEqPreset(eq: Equalizer, key: string): Equalizer {
  return { ...eq, selected: eq.selected === key ? "custom" : eq.selected, saved: eq.saved.filter((preset) => savedEqKey(preset.name) !== key) };
}

// 複数バンドを上げた場合は、最も大きくなる周波数で十分な余裕を取る。
export function eqHeadroom(peak: number): number {
  return peak > 0 ? Math.ceil(peak + 1) : 0;
}

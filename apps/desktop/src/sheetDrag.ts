// 下から出るシートを、指で下げて閉じる操作の決まり（再生画面・メニュー・選択中の帯で共通）。
export const SHEET_AXIS_PX = 6; // 縦か横かを決めるまでの動き
export const SHEET_SETTLE_MS = 280; // 離したあと、閉じる・戻る動きの長さ
export const SHEET_EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const CLOSE_RATIO = 0.25; // シートの高さのこの割合より下げて離したら閉じる
const FLICK_SPEED = 0.6; // 下向きにこれより速く（px/ms）払って離したら、短くても閉じる
const MAX_SAMPLES = 6;

export type SheetSample = { y: number; at: number }; // 指の位置と時刻。離す直前の速さを測る

export function addSample(samples: SheetSample[], sample: SheetSample): SheetSample[] {
  return [...samples, sample].slice(-MAX_SAMPLES);
}

// offset だけ下げたところで指を離したとき、閉じるか
export function closesSheet(offset: number, height: number, samples: SheetSample[]): boolean {
  const first = samples[0];
  const last = samples[samples.length - 1];
  const speed = first && last && last.at > first.at ? (last.y - first.y) / (last.at - first.at) : 0;
  return offset > 0 && (offset > height * CLOSE_RATIO || speed > FLICK_SPEED);
}

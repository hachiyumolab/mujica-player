import { t } from "../i18n";
import { CheckIcon } from "../icons";

// 選択の印。曲は、パソコンでは 2 曲以上を選んでいるときだけ出す（1 曲だけなら、行の色で分かる）。
// 表では左端の番号の代わりに出し、再生中の印は曲名の横へ移して、両方が見えるようにする
// 指の端末で選んでいる間は、まだ選んでいないものに空の丸を出す（on={false}）
export function SelectionMark({ on = true, label = t("select.songs", { count: 1 }) }: { on?: boolean; label?: string }) {
  if (!on) return <span className="lib-track-selected-mark off" aria-hidden="true" />;
  return <span className="lib-track-selected-mark" role="img" aria-label={label} title={label}><CheckIcon /></span>;
}

// プレイリスト・季節の曲・アルバム・アーティスト・ジャンルを開いたページの見出し。
// 左から、戻る・大きな絵・名前と曲数・操作のボタン。絵はドラッグして、サイドバーのプレイリストに追加できる
import type { CSSProperties, ReactNode } from "react";
import { t } from "../i18n";
import { TOUCH } from "../device";
import { BackIcon } from "../icons";
import { startTrackDrag } from "../library/LibraryContext";

export function DetailHead({ className = "", backLabel, onBack, artClass, artStyle, art, trackIds, dragLabel, kind, title, sub, children }: {
  className?: string;
  backLabel: string;
  onBack: () => void;
  artClass: string; // 絵の形（"pl"・"round"・"stack" など。無ければ空）
  artStyle?: CSSProperties;
  art: ReactNode;
  trackIds: string[]; // 絵をドラッグしたときに運ぶ曲
  dragLabel: string; // 運んでいる間に出す名前
  kind?: string; // 名前の上の小さな文字（「アルバム」など）
  title: ReactNode;
  sub: ReactNode;
  children: ReactNode; // 右のボタン
}) {
  return (
    <header className={`lib-head lib-head-with-playback${className && ` ${className}`}`}>
      <button type="button" className="lib-back" onClick={onBack} aria-label={backLabel} title={backLabel}>
        <BackIcon />
      </button>
      <div
        className={`lib-head-art${artClass && ` ${artClass}`}`}
        style={artStyle}
        aria-hidden="true"
        draggable={!TOUCH && trackIds.length > 0}
        onDragStart={(e) => startTrackDrag(e, trackIds, dragLabel)}
        title={TOUCH ? undefined : t("lib.dragToAdd")}
      >
        {art}
      </div>
      <div className="lib-head-info">
        {kind && <div className="lib-head-kind">{kind}</div>}
        {title}
        <div className="lib-head-sub">{sub}</div>
      </div>
      <div className="lib-head-actions">{children}</div>
    </header>
  );
}

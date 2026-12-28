// チェックで選び、最後のボタンでまとめて反映する窓。季節の曲への追加と、ジャンルの編集で共通
import type { ReactNode } from "react";
import { t } from "../i18n";
import type { Track } from "./libraryData";
import { useEscape } from "../useEscape";
import "./CheckPicker.css";

export type CheckItem<K extends string> = {
  key: K;
  label: string;
  states: boolean[]; // 曲ごとに、今入っているか
  locked?: string; // 変えられないとき、その理由
};

type Props<K extends string> = {
  title: string;
  action: string; // 反映するボタンの文言
  tracks: Track[];
  items: CheckItem<K>[];
  choices: ReadonlyMap<K, boolean>; // 開いてから変えた項目だけ
  onChoices: (choices: ReadonlyMap<K, boolean>) => void;
  onApply: () => void;
  onClose: () => void; // 何も変えずに閉じる
  children?: ReactNode; // 一覧の上に置くもの（検索欄）
  hit?: K; // 検索欄で Enter を押したときに選ばれる項目
  more?: ReactNode; // 一覧の最後に置くもの
  note?: string; // 一覧の下の説明
};

export function CheckPicker<K extends string>({ title, action, tracks, items, choices, onChoices, onApply, onClose, children, hit, more, note }: Props<K>) {
  useEscape(onClose);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal check-picker" role="dialog" aria-modal="true" aria-labelledby="check-picker-title">
        <h2 id="check-picker-title" className="modal-title">{title}</h2>
        <p className="check-picker-track">{tracks.length === 1 ? tracks[0].title : t("common.songCount", { count: tracks.length })}</p>
        {children}
        <ul className="check-picker-list">
          {items.map(({ key, label, states, locked }) => {
            const included = states.every(Boolean);
            // 一部の曲だけが入っているときは、横線の表示にする（押すと残りも足す）
            const mixed = !included && states.some(Boolean);
            return (
              <li key={key}>
                <label className={key === hit ? "hit" : undefined}>
                  <input type="checkbox" checked={choices.get(key) ?? included} disabled={!!locked} ref={(box) => { if (box) box.indeterminate = mixed && !choices.has(key); }}
                    onChange={(e) => {
                      const next = new Map(choices);
                      // 開いたときと同じに戻したら、変えていないことにする
                      if (e.target.checked === included && !mixed) next.delete(key);
                      else next.set(key, e.target.checked);
                      onChoices(next);
                    }} />
                  <span>{label}</span>
                  {locked && <small>{locked}</small>}
                </label>
              </li>
            );
          })}
          {more && <li className="check-picker-more">{more}</li>}
        </ul>
        {note && <p className="check-picker-note">{note}</p>}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>{t("common.cancel")}</button>
          <button type="button" className="btn primary" disabled={!choices.size} onClick={onApply}>{action}</button>
        </div>
      </div>
    </div>
  );
}

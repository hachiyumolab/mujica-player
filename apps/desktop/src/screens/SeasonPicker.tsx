// 「季節の曲に追加…」の窓。曲を入れる季節・行事を選び（複数でもよい）、「決定」でまとめて反映する。
// 曲名から自動で入る季節は、選べない（すでに入っているため）。
import { useState } from "react";
import { t } from "../i18n";
import { SEASONS, seasonState, type SeasonId, type SeasonPins } from "./seasonalData";
import { SEASON_TITLE } from "./seasonTitles";
import type { Track } from "./libraryData";
import { useEscape } from "../useEscape";

type Props = {
  tracks: Track[];
  pins: SeasonPins;
  onApply: (choices: ReadonlyMap<SeasonId, boolean>) => void; // チェックを変えた季節だけ（true = 棚に足す／false = 足したのを取り消す）
  onClose: () => void; // 何も変えずに閉じる
};

export function SeasonPicker({ tracks, pins, onApply, onClose }: Props) {
  const [choices, setChoices] = useState<ReadonlyMap<SeasonId, boolean>>(new Map()); // 「決定」を押すまでは、ここに持つだけ
  useEscape(onClose);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal season-picker" role="dialog" aria-modal="true" aria-labelledby="season-picker-title">
        <h2 id="season-picker-title" className="modal-title">{t("season.pickerTitle")}</h2>
        <p className="season-picker-track">{tracks.length === 1 ? tracks[0].title : t("common.songCount", { count: tracks.length })}</p>
        <ul className="season-picker-list">
          {SEASONS.map((season) => {
            const states = tracks.map((track) => seasonState(pins, season.id, track));
            const auto = states.every((state) => state === "auto");
            const included = states.every((state) => state !== "none");
            const checked = choices.get(season.id) ?? included;
            // 一部の曲だけが入っているときは、横線の表示にする（押すと残りも足す）
            const mixed = !included && states.some((state) => state !== "none");
            return (
              <li key={season.id}>
                <label>
                  <input type="checkbox" checked={checked} disabled={auto} ref={(box) => { if (box) box.indeterminate = mixed && !choices.has(season.id); }}
                    onChange={(e) => {
                      const next = new Map(choices);
                      // 開いたときと同じに戻したら、変えていないことにする
                      if (e.target.checked === included && !mixed) next.delete(season.id);
                      else next.set(season.id, e.target.checked);
                      setChoices(next);
                    }} />
                  <span>{t(SEASON_TITLE[season.id])}</span>
                  {auto && <small>{t("season.pickerAuto")}</small>}
                </label>
              </li>
            );
          })}
        </ul>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>{t("common.cancel")}</button>
          <button type="button" className="btn primary" disabled={!choices.size} onClick={() => onApply(choices)}>{t("season.confirm")}</button>
        </div>
      </div>
    </div>
  );
}

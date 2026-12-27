// 「季節の曲に追加…」の窓。曲を入れる季節・行事を選ぶ（複数でもよい）。
// 曲名から自動で入る季節は、選べない（すでに入っているため）。
import { t } from "../i18n";
import { SEASONS, seasonState, type SeasonId, type SeasonPins } from "./seasonalData";
import { SEASON_TITLE } from "./seasonTitles";
import type { Track } from "./libraryData";
import { useEscape } from "../useEscape";

type Props = {
  tracks: Track[];
  pins: SeasonPins;
  onToggle: (season: SeasonId, on: boolean) => void; // on = 棚に足す／false = 足したのを取り消す
  onClose: () => void;
};

export function SeasonPicker({ tracks, pins, onToggle, onClose }: Props) {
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
            const checked = states.every((state) => state !== "none");
            // 一部の曲だけが入っているときは、横線の表示にする（押すと残りも足す）
            const partial = !checked && states.some((state) => state !== "none");
            return (
              <li key={season.id}>
                <label>
                  <input type="checkbox" checked={checked} disabled={auto} ref={(box) => { if (box) box.indeterminate = partial; }}
                    onChange={(e) => onToggle(season.id, e.target.checked)} />
                  <span>{t(SEASON_TITLE[season.id])}</span>
                  {auto && <small>{t("season.pickerAuto")}</small>}
                </label>
              </li>
            );
          })}
        </ul>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>{t("lib.close")}</button>
        </div>
      </div>
    </div>
  );
}

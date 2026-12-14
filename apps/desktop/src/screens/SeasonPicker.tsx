// 「季節の曲に追加…」の窓。曲を入れる季節・行事を選ぶ（複数でもよい）。
// 曲名から自動で入る季節は、選べない（すでに入っているため）。
import { useEffect } from "react";
import { t } from "../i18n";
import { trackKey } from "../listening/listeningData";
import { SEASONS, MATCH_SCORE, scoreTrack, type SeasonPins } from "./seasonalData";
import { SEASON_TITLE } from "./seasonTitles";
import type { Track } from "./libraryData";

type Props = {
  track: Track;
  pins: SeasonPins;
  onToggle: (season: string, on: boolean) => void; // on = 棚に足す／false = 足したのを取り消す
  onClose: () => void;
};

export function SeasonPicker({ track, pins, onToggle, onClose }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal season-picker" role="dialog" aria-modal="true" aria-labelledby="season-picker-title">
        <h2 id="season-picker-title" className="modal-title">{t("season.pickerTitle")}</h2>
        <p className="season-picker-track">{track.title}</p>
        <ul className="season-picker-list">
          {SEASONS.map((season) => {
            const mode = pins.get(season.id)?.get(trackKey(track))?.mode;
            const auto = mode === undefined && scoreTrack(season, track) >= MATCH_SCORE;
            const checked = mode === "add" || auto;
            return (
              <li key={season.id}>
                <label>
                  <input type="checkbox" checked={checked} disabled={auto} onChange={(e) => onToggle(season.id, e.target.checked)} />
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

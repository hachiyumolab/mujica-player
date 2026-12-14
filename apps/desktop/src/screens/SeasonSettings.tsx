// 設定の「季節の棚」：棚に足した曲と、棚から外した曲の一覧。1 曲ずつ、または、まとめて元に戻せる。
import { t } from "../i18n";
import { useLibrary } from "../library/LibraryContext";
import { updateProfile } from "../listening/listeningStore";
import { pinKey, pinsOf, withoutPin, withoutPins } from "../listening/seasonPins";
import { formatArtists } from "./libraryData";
import { isSeasonId, SEASON_TITLE } from "./seasonTitles";

export function SeasonSettings() {
  const { listening, listeningScope } = useLibrary();
  const pins = pinsOf(listening.profile).filter((pin) => isSeasonId(pin.season));
  return (
    <section className="set-section" aria-labelledby="season-settings-heading">
      <div className="set-section-heading">
        <h2 id="season-settings-heading">{t("season.settings.title")}</h2>
      </div>
      <p className="set-note">{t("season.settings.note")}</p>
      {pins.length === 0 ? (
        <p className="set-note">{t("season.settings.empty")}</p>
      ) : (
        <>
          <ul className="set-pref-list season-pins">
            {pins.map((pin) => (
              <li className="set-pref-row" key={pinKey(pin.season, pin.track)}>
                <span className="set-switch-copy">
                  <span className="set-label">{pin.track.title}</span>
                  <span className="set-switch-description">
                    {[formatArtists(pin.track.artist), t(isSeasonId(pin.season) ? SEASON_TITLE[pin.season] : "season.winter"),
                      t(pin.mode === "add" ? "season.settings.added" : "season.settings.hidden")].filter(Boolean).join(" ・ ")}
                  </span>
                </span>
                <button type="button" className="btn" onClick={() => void updateProfile(listeningScope, (current) => withoutPin(current, pin.season, pin.track))}>
                  {t("season.undo")}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn" onClick={() => void updateProfile(listeningScope, withoutPins)}>
            {t("season.settings.undoAll")}
          </button>
        </>
      )}
    </section>
  );
}

// 設定の「季節の曲」：追加した曲と、外した曲の一覧。1 曲ずつ、または、まとめて元に戻せる。
import { useState } from "react";
import { t } from "../i18n";
import { describeError } from "../qiDrive/errors";
import { useLibrary } from "../library/LibraryContext";
import { updateProfile } from "../listening/listeningStore";
import { pinKey, pinsOf, seasonOf, withoutPin, withoutPins } from "../listening/seasonPins";
import type { ListeningProfile } from "../listening/listeningData";
import { formatArtists } from "./libraryData";
import { isSeasonId, SEASON_TITLE } from "./seasonTitles";

export function SeasonSettings() {
  const { listening, listeningScope } = useLibrary();
  const [error, setError] = useState<string | null>(null);
  // 季節の名前が分かるものだけ並べる（新しいバージョンで増えた季節は、名前が無いので出さない）
  const pins = pinsOf(listening.profile).flatMap((pin) => {
    const shown = seasonOf(pin);
    return isSeasonId(shown) ? [{ ...pin, shown }] : [];
  });
  const change = (edit: (profile: ListeningProfile) => ListeningProfile) => {
    setError(null);
    updateProfile(listeningScope, edit).catch((e: unknown) => setError(t("lib.changeFailed", { error: describeError(String(e)) })));
  };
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
                    {[formatArtists(pin.track.artist), t(SEASON_TITLE[pin.shown]),
                      t(pin.mode === "add" ? "season.settings.added" : "season.settings.hidden")].filter(Boolean).join(" ・ ")}
                  </span>
                </span>
                <button type="button" className="btn" onClick={() => change((current) => withoutPin(current, pin.shown, pin.track))}>
                  {t("season.undo")}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn" onClick={() => change(withoutPins)}>
            {t("season.settings.undoAll")}
          </button>
        </>
      )}
      {error && <p className="set-msg ng" role="status">{error}</p>}
    </section>
  );
}

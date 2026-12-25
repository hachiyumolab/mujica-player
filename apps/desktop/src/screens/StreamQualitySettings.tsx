// 「再生」のタブ：サーバーの曲を再生するときの音質
import { useId } from "react";
import { t } from "../i18n";
import { setStreamQuality, useStreamQuality } from "../library/streamQuality";
import { DOWNLOAD_QUALITIES, estimateBytesPerSong, QUALITY_LABELS, sizeText } from "../library/smartDownload";

export function StreamQualitySettings() {
  const id = useId();
  const stream = useStreamQuality();
  return (
    <section className="set-section">
      <h2 id={`${id}`}>{t("data.streamQuality")}</h2>
      <p className="set-note">{t("data.streamQualityNote")}</p>
      {stream !== "original" && <p className="set-note">{t("data.streamSaverNote")}</p>}
      <div className="set-pref-list" role="group" aria-labelledby={`${id}`}>
        {DOWNLOAD_QUALITIES.map((q) => (
          <label key={q} className="set-pref-row set-quality-option">
            <span className="set-quality-name">
              <input type="radio" name={`${id}-choice`} checked={stream === q} onChange={() => setStreamQuality(q)} />
              <span className="set-label">{QUALITY_LABELS[q]}</span>
            </span>
            <span className="set-note">{t("data.per100", { size: sizeText(estimateBytesPerSong(q) * 100) })}</span>
          </label>
        ))}
      </div>
    </section>
  );
}

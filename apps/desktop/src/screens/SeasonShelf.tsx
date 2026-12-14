// 季節・行事の曲の棚（ホームの 1 枚のカード）。見た目は「久しぶりに聴く曲」のカードと同じ。
// どの曲を入れるかは seasonalData.ts が決める。ここは、並べて、再生するだけ。
import { useState } from "react";
import "./Reflection.css";
import { PlayIcon } from "../icons";
import { t } from "../i18n";
import type { MessageKey } from "../i18n/messages";
import { formatArtists, type Track } from "./libraryData";
import type { SeasonId } from "./seasonalData";

const FIRST_ROWS = 5; // 最初に見せる曲の数（残りは「すべて表示」で開く）

// 見出しの文言（季節・行事ごと）
const TITLE: Record<SeasonId, MessageKey> = {
  christmas: "season.christmas", newyear: "season.newyear", valentine: "season.valentine", graduation: "season.graduation",
  sakura: "season.sakura", spring: "season.spring", rainy: "season.rainy", junebride: "season.junebride",
  tanabata: "season.tanabata", summer: "season.summer", endsummer: "season.endsummer", tsukimi: "season.tsukimi",
  autumn: "season.autumn", halloween: "season.halloween", winter: "season.winter",
};

type Props = {
  season: SeasonId;
  tracks: Track[]; // 棚に入れる曲（並び順どおり）
  onPlayAll: () => void; // まとめて再生
  onPlayFrom: (index: number) => void; // この曲から再生
};

export function SeasonShelf({ season, tracks, onPlayAll, onPlayFrom }: Props) {
  const [open, setOpen] = useState(false);
  if (tracks.length === 0) return null;
  const shown = open ? tracks : tracks.slice(0, FIRST_ROWS);
  return (
    <section className="listening-home-card season-shelf" data-season={season}>
      <header>
        <h2>{t(TITLE[season])}</h2>
        <button type="button" className="btn" onClick={onPlayAll}>
          <PlayIcon />
          {t("lib.playAllMixed")}
        </button>
      </header>
      <ul className="reflection-rows">
        {shown.map((track, index) => (
          <li key={track.id}>
            <span className="reflection-track">
              <strong>{track.title}</strong>
              <span>{formatArtists(track.artist)}</span>
            </span>
            <button type="button" className="btn" aria-label={t("lib.playNamed", { name: track.title })} onClick={() => onPlayFrom(index)}>
              <PlayIcon />
            </button>
          </li>
        ))}
      </ul>
      {tracks.length > FIRST_ROWS && (
        <button type="button" className="btn season-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {t(open ? "lib.close" : "lib.showAllBtn")}
        </button>
      )}
    </section>
  );
}

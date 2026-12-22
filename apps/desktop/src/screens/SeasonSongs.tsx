// 季節の曲の一覧（ホームの季節のカードで「すべて表示」を押すと、カードの下に開く）。
// どの曲を入れるかは seasonalData.ts が決める。ここは、並べて、再生するだけ。
import "./Reflection.css";
import { CloseIcon, PlayIcon } from "../icons";
import { t } from "../i18n";
import { formatArtists, type Track } from "./libraryData";

type Props = {
  label: string; // 季節の名前（読み上げ用）
  tracks: Track[]; // 並び順どおり
  onPlayFrom: (index: number) => void; // この曲から再生
  onRemove: (track: Track) => void; // 季節の曲から外す
};

export function SeasonSongs({ label, tracks, onPlayFrom, onRemove }: Props) {
  return (
    <section className="listening-home-card season-songs" aria-label={label}>
      <ul className="reflection-rows">
        {tracks.map((track, index) => (
          <li key={track.id}>
            <span className="reflection-track">
              <strong>{track.title}</strong>
              <span>{formatArtists(track.artist)}</span>
            </span>
            <button type="button" className="btn" data-dopa="play" aria-label={t("lib.playNamed", { name: track.title })} onClick={() => onPlayFrom(index)}>
              <PlayIcon />
            </button>
            <button type="button" className="btn season-remove" data-dopa="remove" aria-label={t("season.remove", { name: track.title })} title={t("season.removeShort")} onClick={() => onRemove(track)}>
              <CloseIcon />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ホームの「いいね」と季節の曲のカード。文字だけの案内ではなく、曲のまとまりの顔として見せる。
//   左：入っている曲のジャケットを重ねた絵（何種類もあるアルバムと同じ見せ方。押すと中身を開く）
//   中：名前・曲数・操作のボタン（ボタンは呼び出し側が渡す）
//   右（狭ければ下）：曲を 4 曲まで（季節の曲だけ。押すと、その曲から流す）
// ジャケットが 1 枚も無いときは、絵の代わりに印を出す。
import "./MyBoomCard.css";
import type { ReactNode } from "react";
import { CoverStack } from "./AlbumStack";
import { NoteIcon, PlayIcon } from "../icons";
import type { Track } from "./libraryData";
import { t, t as tr } from "../i18n";
import { coverAt, distinctCovers, formatArtists, pickCovers } from "./libraryData";

type Props = {
  className?: string;
  kind?: string; // 名前の上の小さな文字
  title: string;
  meta: string; // 曲数など
  tracks: Track[]; // 重ねるジャケットのもとになる曲
  songs?: Track[]; // カードに並べる曲（tracks の先頭から）
  artOf: (id: string, hasCover: boolean) => string | null;
  playable: (t: Track) => boolean;
  mark: ReactNode; // ジャケットが無いときの印
  seed: number; // 重ねる絵の選び方の種（ホームを開き直すと変わる）
  salt: string; // 種に混ぜる、カードごとの文字
  onOpen: () => void;
  onPlayFrom?: (index: number) => void; // index 番目の曲から流す
  children: ReactNode; // 操作のボタン
};

export function MyBoomCard({ className = "", kind, title, meta, tracks, songs = [], artOf, playable, mark, seed, salt, onOpen, onPlayFrom, children }: Props) {
  // 画像の場所を取れない曲（つながる前・オフライン）は使わない
  const stack = pickCovers(distinctCovers(tracks), seed, salt).map((id) => artOf(id, true)).filter((url): url is string => url !== null).map((url) => coverAt(url, 480));

  return (
    <section className={`myboom ${className}`} aria-label={title}>
      <button type="button" className={stack.length > 1 ? "myboom-art stack" : "myboom-art"} onClick={onOpen} aria-label={t("lib.open", { name: title })} title={t("lib.open", { name: title })}>
        {stack.length > 1 ? <CoverStack stack={stack} seed={seed} salt={salt} />
          : stack.length === 1 ? <img src={stack[0]} alt="" draggable={false} /> : mark}
      </button>

      <div className="myboom-main">
        {kind && <div className="myboom-kind">{kind}</div>}
        <h2 className="myboom-title">{title}</h2>
        <div className="myboom-meta">{meta}</div>
        <div className="myboom-actions">{children}</div>
      </div>

      {songs.length > 0 && (
        <ol className="myboom-recent" aria-label={title}>
          {songs.map((t, index) => {
            const art = artOf(t.id, t.hasCover);
            return (
              <li key={t.id}>
                <button type="button" className="myboom-song" disabled={!playable(t)} onClick={() => onPlayFrom?.(index)} title={tr("mb.playFrom", { title: t.title, artist: t.artist })}>
                  <span className="myboom-song-art">
                    {art ? <img src={coverAt(art, 160)} alt="" loading="lazy" /> : <NoteIcon />}
                    <PlayIcon className="art-play" />
                  </span>
                  <span className="myboom-song-text">
                    <span className="myboom-song-title">{t.title}</span>
                    <span className="myboom-song-sub">{formatArtists(t.artist)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

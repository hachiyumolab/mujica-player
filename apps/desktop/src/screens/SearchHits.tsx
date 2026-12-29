// 検索の結果の上に出す、名前が一致したアーティストとアルバム。押すとそのページを開く
import type { ReactNode } from "react";
import { t } from "../i18n";
import { AlbumIcon, ArtistIcon } from "../icons";
import { TOUCH } from "../device";
import type { AlbumMenu } from "./Home";
import { byNameRank, nameRank, type Album, type ArtistGroup } from "./libraryData";

export const HITS_MAX = 3; // それぞれに出す数

// 名前が一致したものを、一致の強い順に選ぶ
export function pickHits<T>(list: T[], nameOf: (item: T) => string, query: string): T[] {
  return byNameRank(list.filter((item) => nameRank(nameOf(item), query) < 3), nameOf, query).slice(0, HITS_MAX);
}

export function SearchHits({ artists, albums, artOf, onArtist, onAlbum, onMenu, onHold }: AlbumMenu & {
  artists: ArtistGroup[];
  albums: Album[];
  artOf: (id: string, hasCover: boolean) => string | null;
  onArtist: (name: string) => void;
  onAlbum: (key: string) => void;
}) {
  const hit = (key: string, name: string, sub: string, trackIds: string[], cover: string | null, icon: ReactNode, round: boolean, onOpen: () => void) => {
    const art = cover ? artOf(cover, true) : null;
    return (
      <li key={key}>
        <button type="button" className="lib-hit" title={name} onClick={onOpen}
          onContextMenu={(e) => (TOUCH ? e.preventDefault() : onMenu(e, trackIds, name))} onPointerDown={(e) => onHold(e, trackIds, name)}>
          <span className={round ? "lib-hit-art round" : "lib-hit-art"} aria-hidden="true">{art ? <img src={art} alt="" /> : icon}</span>
          <span className="lib-hit-text"><strong>{name}</strong><span>{sub}</span></span>
        </button>
      </li>
    );
  };
  return (
    <div className="lib-hits">
      {artists.length > 0 && (
        <section aria-label={t("nav.artists")}>
          <h2>{t("nav.artists")}</h2>
          <ul>{artists.map((a) => hit(a.name, a.name, t("common.songCount", { count: a.trackIds.length }), a.trackIds, a.coverTrackId, <ArtistIcon />, true, () => onArtist(a.name)))}</ul>
        </section>
      )}
      {albums.length > 0 && (
        <section aria-label={t("nav.albums")}>
          <h2>{t("nav.albums")}</h2>
          <ul>{albums.map((a) => hit(a.key, a.title, a.artist, a.trackIds, a.coverTrackId, <AlbumIcon />, false, () => onAlbum(a.key)))}</ul>
        </section>
      )}
      <h2>{t("nav.songs")}</h2>
    </div>
  );
}

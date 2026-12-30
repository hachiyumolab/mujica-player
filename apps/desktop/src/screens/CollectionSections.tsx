// アーティストとジャンルのページの、曲の上に並べる棚（アーティスト・アルバム・参加作品）
import { t } from "../i18n";
import { AlbumTile, ArtistTile, type TileActions } from "./CollectionTiles";
import type { Album } from "./libraryData";
import type { PageSections } from "./pageSections";
import { Shelf } from "./Shelf";
import type { ShelfState } from "./useBrowseState";

export function CollectionSections({ sections, page, shelves, artOf, coverSeed, actions, onArtist, onAlbum }: {
  sections: PageSections;
  page: string; // 棚の開き方と横の位置を、ページごとに覚えるための鍵
  shelves: ShelfState;
  artOf: (id: string, hasCover: boolean) => string | null;
  coverSeed: number;
  actions: TileActions;
  onArtist: (name: string) => void;
  onAlbum: (key: string) => void;
}) {
  const { artists, albums, guest } = sections;
  if (artists.length + albums.length + guest.length === 0) return null;
  const place = (name: string) => {
    const key = `${page} ${name}`;
    return { expanded: shelves.open.has(key), onExpand: () => shelves.toggle(key), left: shelves.lefts.current.get(key), onLeft: (left: number) => { shelves.lefts.current.set(key, left); } };
  };
  // 本人のアルバムには、同じ名前を並べずに、発売年を出す
  const album = (own: boolean) => (a: Album) => (
    <AlbumTile key={a.key} album={a} artOf={artOf} coverSeed={coverSeed} actions={actions} onOpen={onAlbum} lead={own && a.year ? String(a.year) : undefined} />
  );
  return (
    <div className="lib-sections">
      <Shelf title={t("nav.artists")} items={artists} tileWidth={128} {...place("artists")}
        tile={(a) => <ArtistTile key={a.name} artist={a} artOf={artOf} actions={actions} onOpen={onArtist} />} />
      <Shelf title={t("nav.albums")} items={albums} {...place("albums")} tile={album(artists.length === 0)} />
      <Shelf title={t("lib.appearsOn")} items={guest} tileWidth={128} {...place("guest")} tile={album(false)} />
      <h2 className="shelf-title">{t("nav.songs")}</h2>
    </div>
  );
}

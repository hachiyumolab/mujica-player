// プレイリスト・アルバム・アーティスト・ジャンルのタイル。
// 押す・選ぶ・長押し・右クリック・ドラッグは、どのタイルも同じ（CollectionTile）で、中の絵と文字だけが違う
import type { CSSProperties, MouseEvent, PointerEvent, ReactNode } from "react";
import { t } from "../i18n";
import { TOUCH } from "../device";
import { MarqueeLabel } from "../MarqueeLabel";
import { NoteIcon, PlayIcon, PlaylistIcon, SavedOnDeviceIcon } from "../icons";
import type { LibraryPlaylist } from "../library/catalog";
import { startTrackDrag } from "../library/LibraryContext";
import { MARK_LISTS } from "../listening/listeningData";
import { MARK_CHOICES, MARK_ICONS } from "../player/TrackMarks";
import { CoverStack, albumStackOf } from "./AlbumStack";
import { DownloadSpinner } from "./DownloadCells";
import { formatArtists, isUnsetLabel, type Album, type ArtistGroup, type GenreGroup } from "./libraryData";
import { genreHue, genreName } from "./genreStyle";
import type { LibraryDownloads } from "./useLibraryDownloads";

type ArtOf = (id: string, hasCover: boolean) => string | null;

// タイルの操作。どの一覧でも同じものを渡す
export type TileActions = {
  selected: ReadonlySet<string>;
  mark: (key: string) => ReactNode; // 選んだ印（ジャケットの右上）
  onClick: (e: MouseEvent, key: string) => void; // 選ぶための押し方なら、開かずに選ぶ
  onMenu: (e: MouseEvent, trackIds: string[], label: string, key: string) => void;
  onHold: (e: PointerEvent<HTMLElement>, key: string, trackIds: string[], label: string) => void;
  onPlay: (trackIds: string[]) => void;
  downloads: LibraryDownloads;
};

function CollectionTile({ id, name, trackIds, actions, className = "", icon, cover, children }: {
  id: string;
  name: string;
  trackIds: string[];
  actions: TileActions;
  className?: string;
  icon?: ReactNode; // カードの地に敷く大きな印（いいね・お気に入り）
  cover: ReactNode; // 押すと開く絵
  children?: ReactNode; // 絵の下の文字
}) {
  const empty = trackIds.length === 0;
  return (
    <div data-tile-key={id} className={`lib-album${className && ` ${className}`}${actions.selected.has(id) ? " selected" : ""}`}
      onClickCapture={(e) => actions.onClick(e, id)} onContextMenu={(e) => (TOUCH ? e.preventDefault() : actions.onMenu(e, trackIds, name, id))}
      onPointerDown={(e) => actions.onHold(e, id, trackIds, name)}>
      {icon}
      <div className="lib-album-art" draggable={!TOUCH && !empty} onDragStart={(e) => startTrackDrag(e, trackIds, name)}>
        {cover}
        {actions.mark(id)}
        {!empty && <TileOverlay name={name} trackIds={trackIds} actions={actions} />}
      </div>
      {children}
    </div>
  );
}

// タイルのホバーには「再生」だけを出す（押し間違いを防ぎ、いちばん大事な操作を目立たせる）。
// ダウンロードは、右クリックのメニューと、開いたページの見出しで行う。全曲を保存済みなら、角に印を常に出す
function TileOverlay({ name, trackIds, actions }: { name: string; trackIds: string[]; actions: TileActions }) {
  const saved = actions.downloads.isAllSaved(trackIds);
  const working = actions.downloads.savingNow(trackIds);
  const label = t(working ? "lib.savingShort" : "lib.savedHere");
  return (
    <>
      {(saved || working) && (
        <span className="lib-card-saved" role="img" aria-label={label} title={label}>
          {working ? <DownloadSpinner /> : <SavedOnDeviceIcon />}
        </span>
      )}
      <div className="lib-card-actions">
        <button type="button" className="lib-album-play" data-dopa="play" aria-label={t("lib.playNamed", { name })} title={t("player.play")}
          onClick={() => actions.onPlay(trackIds)}><PlayIcon /></button>
      </div>
    </>
  );
}

// 名前の部分も押せるようにする（キーボードではジャケットのボタンで足りるので、移動先からは外す）
function TileText({ className = "lib-album-text", title, name, onOpen, children }: {
  className?: string; title: string; name: string; onOpen: () => void; children: ReactNode;
}) {
  return (
    <button type="button" className={className} tabIndex={-1} title={title} onClick={onOpen}>
      <MarqueeLabel text={name} className="lib-album-title" />
      <span className="lib-album-sub">{children}</span>
    </button>
  );
}

// いいね・お気に入りは、評価の印と色を付けた大きなカードにする（中身と操作は同じ）
export function PlaylistTile({ playlist: p, cover, actions, onOpen }: {
  playlist: LibraryPlaylist;
  cover: { stacked: boolean; node: ReactNode } | null;
  actions: TileActions;
  onOpen: (id: string) => void;
}) {
  const mark = MARK_CHOICES.find((kind) => MARK_LISTS[kind] === p.id);
  const MarkIcon = mark && MARK_ICONS[mark];
  return (
    <CollectionTile id={p.id} name={p.name} trackIds={p.track_ids} actions={actions}
      className={mark && `lib-mark-card mark-${mark}`} icon={MarkIcon && <MarkIcon filled className="lib-mark-icon" />}
      cover={
        <button type="button" className={cover?.stacked ? "lib-album-cover stack" : "lib-album-cover"} aria-label={t("lib.open", { name: p.name })} onClick={() => onOpen(p.id)}>
          {cover?.node ?? <PlaylistIcon />}
        </button>
      }>
      <TileText title={p.name} name={p.name} onOpen={() => onOpen(p.id)}>{t("common.songCount", { count: p.track_ids.length })}</TileText>
    </CollectionTile>
  );
}

export function ArtistTile({ artist: a, artOf, actions, onOpen }: { artist: ArtistGroup; artOf: ArtOf; actions: TileActions; onOpen: (name: string) => void }) {
  const art = a.coverTrackId ? artOf(a.coverTrackId, true) : null;
  const counts = { albums: a.albumCount, count: a.trackIds.length };
  return (
    <CollectionTile id={a.name} name={a.name} trackIds={a.trackIds} actions={actions}
      cover={
        <button type="button" className="lib-album-cover round" aria-label={t("lib.open", { name: a.name })} onClick={() => onOpen(a.name)}>
          {art ? <img src={art} alt="" loading="lazy" /> : <span className="lib-initial">{isUnsetLabel(a.name) ? "?" : [...a.name][0]}</span>}
        </button>
      }>
      <TileText className="lib-album-text center" title={t("lib.artistTileTitle", { name: a.name, ...counts })} name={a.name} onOpen={() => onOpen(a.name)}>
        {t("lib.artistTileSub", counts)}
      </TileText>
    </CollectionTile>
  );
}

// ジャンルの色のカード。名前を大きく、そのジャンルのジャケットを 1 枚だけ斜めに差し込む（ジャンルごとの色は genreStyle.ts）
export function GenreCard({ genre, name, artOf, onOpen }: {
  genre: GenreGroup;
  name: string; // 表示名（ジャンルの無い曲は「ジャンルなし」など）
  artOf: ArtOf;
  onOpen: () => void;
}) {
  const hue = genreHue(genre.genre);
  const art = genre.coverTrackIds.map((id) => artOf(id, true)).find((url) => url !== null);
  return (
    <button type="button" className={hue === null ? "lib-album-cover genre-tile none" : "lib-album-cover genre-tile"}
      style={hue === null ? undefined : ({ "--genre-hue": hue } as CSSProperties)}
      aria-label={t("lib.open", { name })} onClick={onOpen}>
      <span className="genre-name">{name}</span>
      <span className="genre-count">{t("common.songCount", { count: genre.trackIds.length })}</span>
      {art && <img className="genre-art" src={art} alt="" loading="lazy" />}
    </button>
  );
}

export function GenreTile({ genre: g, artOf, actions, onOpen }: { genre: GenreGroup; artOf: ArtOf; actions: TileActions; onOpen: (genre: string) => void }) {
  const name = genreName(g.genre);
  return (
    <CollectionTile id={g.genre} name={name} trackIds={g.trackIds} actions={actions}
      cover={<GenreCard genre={g} name={name} artOf={artOf} onOpen={() => onOpen(g.genre)} />} />
  );
}

export function AlbumTile({ album: a, artOf, coverSeed, actions, onOpen, lead }: {
  album: Album; artOf: ArtOf; coverSeed: number; actions: TileActions; onOpen: (key: string) => void;
  lead?: string; // 曲数の前に出すもの。渡さなければアーティスト名
}) {
  const art = a.coverTrackId ? artOf(a.coverTrackId, true) : null;
  // ジャケットが何種類もあるアルバムは、数枚を選んで重ねる（表の 1 枚が先頭）
  const stack = albumStackOf(a, coverSeed, artOf);
  const stacked = stack.length > 1;
  const artist = formatArtists(a.artist);
  const unsent = a.trackIds.filter((id) => actions.downloads.unsentIds.has(id)).length;
  return (
    <CollectionTile id={a.key} name={a.title} trackIds={a.trackIds} actions={actions}
      cover={
        <button type="button" className={stacked ? "lib-album-cover stack" : "lib-album-cover"}
          aria-label={stacked ? t("lib.openStack", { name: a.title, kinds: a.coverTrackIds.length }) : t("lib.open", { name: a.title })} onClick={() => onOpen(a.key)}>
          {stacked ? <CoverStack stack={stack} seed={coverSeed} salt={a.key} /> : art ? <img src={art} alt="" loading="lazy" /> : <NoteIcon />}
        </button>
      }>
      <TileText title={`${a.title} — ${artist}`} name={a.title} onOpen={() => onOpen(a.key)}>
        {lead ?? artist} ・ {t("common.songCount", { count: a.trackIds.length })}
        {unsent > 0 && <span className="lib-unsent">{t("lib.unsentCount", { count: unsent })}</span>}
      </TileText>
    </CollectionTile>
  );
}

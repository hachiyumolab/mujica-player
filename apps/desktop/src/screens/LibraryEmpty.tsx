// 一覧に出すものが無いときの案内。なぜ空なのかと、次に押すボタンを出す（ボタンは 1 つだけ）
import type { ReactNode } from "react";
import { t } from "../i18n";
import { NoteIcon, PlusIcon, SearchIcon } from "../icons";
import type { LibraryPlaylist } from "../library/catalog";
import { useLibrary, type View } from "../library/LibraryContext";

export function LibraryEmpty({ source, playlist, search, playlistSearch, filtering, noAlbumArtists, deviceOnly, hasServer, busy, onClearFilter, onAllArtists, onShowAll, onAddSongs, onPlaylists, onOpenQiDrive, onOpenDeviceSync }: {
  source: View;
  playlist: LibraryPlaylist | null;
  search: string;
  playlistSearch: string;
  filtering: boolean; // 評価かスターで絞り込んでいるか
  noAlbumArtists: boolean; // 「アルバムアーティストのみ」で、当てはまる人がいない
  deviceOnly: boolean; // ダウンロード済みだけを見せているか
  hasServer: boolean;
  busy: boolean;
  onClearFilter: () => void;
  onAllArtists: () => void;
  onShowAll: () => void;
  onAddSongs: () => void;
  onPlaylists: () => void;
  onOpenQiDrive: () => void;
  onOpenDeviceSync: () => void;
}) {
  const { tracks, missing, demo, loading } = useLibrary();
  const button = (label: string, onClick: () => void, className = "btn") => <button type="button" className={className} onClick={onClick}>{label}</button>;
  const lost = !playlist && source.startsWith("pl:"); // 開いていたプレイリストが無い（ほかの端末で消したなど）
  const toPlaylists = lost && button(t("lib.toPlaylistList"), onPlaylists);
  // ライブラリそのものが空のとき：曲を足す場所へ
  const addMusic = lost ? toPlaylists : playlist ? null : hasServer ? button(t("lib.openQiDrive"), onOpenQiDrive, "btn primary")
    : !demo && button(t("lib.importDeviceAudio"), onOpenDeviceSync, "btn primary");

  function state(): { title: string; body?: string; action?: ReactNode } {
    if (source === "playlists") return { title: playlistSearch ? t("err.playlistNotFound") : t("lib.noPlaylists") };
    if (filtering) return { title: t("lib.notFound"), action: button(t("lib.clearFilter"), onClearFilter) };
    if (playlist?.scope === "personal" && playlist.track_ids.length === 0 && !search) return {
      title: t("lib.noSongsYet"),
      body: t(playlist.id === "personal-current" ? "lib.noLikesBody" : "lib.noFavoritesBody"),
    };
    if (playlist && playlist.track_ids.length === 0 && !search) return {
      title: t("lib.noSongsYet"),
      action: playlist.writable && (
        <button type="button" className="btn primary" disabled={busy || loading} onClick={onAddSongs}><PlusIcon />{t("pladd.add")}</button>
      ),
    };
    if (noAlbumArtists) return { title: t("lib.noAlbumArtists"), body: t("lib.noAlbumArtistsBody"), action: button(t("lib.clearFilter"), onAllArtists) };
    if (deviceOnly) return {
      ...(search ? { title: t("lib.notFoundHere"), body: t("lib.searchAllBody", { search }) } : { title: t("lib.noSongsHere") }),
      action: button(t("lib.showAllBtn"), onShowAll),
    };
    if (search) return { title: t("lib.notFound"), body: t("lib.noMatch", { search }), action: toPlaylists };
    if (source === "season") return { title: t("lib.noSongsYet") };
    if (tracks.length === 0 && missing.length > 0) return { title: t("lib.libraryEmpty"), body: t("lib.libraryEmptyMissing", { count: missing.length }), action: addMusic };
    if (lost) return { title: t("err.playlistNotFound"), body: t("lib.pickAnotherPlaylist"), action: toPlaylists };
    if (playlist) return { title: t("lib.noSongsYet") };
    return { title: t("lib.libraryEmpty"), body: t(hasServer || demo ? "lib.libraryEmptyServer" : "lib.libraryEmptyDevice"), action: addMusic };
  }

  const { title, body, action } = state();
  return (
    <div className="empty">
      <div className="empty-icon">{search ? <SearchIcon /> : <NoteIcon />}</div>
      <h2>{title}</h2>
      {body && <p>{body}</p>}
      {action}
    </div>
  );
}

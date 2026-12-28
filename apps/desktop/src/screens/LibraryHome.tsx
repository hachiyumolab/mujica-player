// ホームのページ。続きから・いいね・季節の曲・アルバムの棚（Home）と、その下の「発見」の曲
import { t } from "../i18n";
import { PlayIcon, ShuffleIcon, ThumbsUpIcon } from "../icons";
import { useLibrary, type View } from "../library/LibraryContext";
import { MARK_LISTS } from "../listening/listeningData";
import { usePlayer } from "../player/PlayerContext";
import type { ViewOptions } from "../App";
import { albumKeyOf } from "./homeData";
import { Home, type AlbumMenu } from "./Home";
import { seasonHeading } from "./seasonTitles";
import { formatArtists, type Album, type Track } from "./libraryData";
import { MyBoomCard } from "./MyBoomCard";
import { formatTotal } from "./playback";
import type { SeasonPick } from "./seasonalData";
import type { LibraryPlayback } from "./useLibraryPlayback";

export function LibraryHome({ albums, tracks, recentIds, lastHeard, playingId, seasonal, likes, discovery, playback, artOf, playable, coverSeed, onMix, onView, onMenu, onHold }: AlbumMenu & {
  albums: Album[];
  tracks: Track[];
  recentIds: string[]; // 最近聴いた曲（新しい順）
  lastHeard: ReadonlyMap<string, number>;
  playingId: string | null; // プレーヤーの曲（止めているときも）
  seasonal: SeasonPick | null;
  likes: Track[]; // いいねの曲
  discovery: { title: string; tracks: Track[] } | null;
  playback: LibraryPlayback;
  artOf: (id: string, hasCover: boolean) => string | null;
  playable: (track: Track) => boolean;
  coverSeed: number;
  onMix: (() => void) | null; // いいねの曲に、おすすめを混ぜて流す。混ぜる曲が無ければ null
  onView: (view: View, options?: ViewOptions) => void;
}) {
  const { loading, listening } = useLibrary();
  const player = usePlayer();
  const { playFrom, playFirst, playCollection, toPageQueue } = playback;
  const season = seasonal?.season.id;
  const likesCard = (
    <MyBoomCard
      kind={t("nav.playlists")}
      title={t("personal.current")}
      meta={likes.length === 0 ? t("lib.noSongsYet") : `${t("common.songCount", { count: likes.length })}・${formatTotal(likes.reduce((sum, track) => sum + track.durationSec, 0))}`}
      tracks={likes}
      artOf={artOf}
      playable={playable}
      mark={<span className="mark-art mark-like"><ThumbsUpIcon filled /></span>}
      seed={coverSeed}
      salt="like"
      onOpen={() => onView(`pl:${MARK_LISTS.like}`)}
    >
      {likes.length === 0 ? (
        <button type="button" className="btn" onClick={() => onView("songs")}>{t("mb.browse")}</button>
      ) : (
        <>
          <button type="button" className="btn primary" data-dopa="play" disabled={!likes.some(playable)} onClick={() => playFirst(likes)}><PlayIcon />{t("player.play")}</button>
          <button type="button" className="btn" data-dopa="shuffle" disabled={!likes.some(playable) || likes.length < 2} onClick={() => playCollection("shuffle", likes)}><ShuffleIcon />{t("player.shuffle")}</button>
          {onMix && <button type="button" className="btn" onClick={onMix}>{t("lib.playMixed")}</button>}
        </>
      )}
    </MyBoomCard>
  );
  return (
    <>
      {/* 前回の一覧があれば、読み直しているあいだも出しておく */}
      {((albums.length > 0 && listening.ready) || !loading) && (albums.length > 0 ? (
        <Home
          albums={albums}
          tracks={tracks}
          recentIds={recentIds}
          lastHeard={listening.ready ? lastHeard : null}
          season={seasonal && { id: seasonal.season.id, title: seasonHeading(seasonal), tracks: seasonal.tracks }}
          seasonCurrent={season !== undefined && player.current?.season === season}
          onToggle={player.toggle}
          onPlaySeason={(index) => {
            if (seasonal) player.requestQueue(toPageQueue(seasonal.tracks, season), index);
          }}
          onOpenSeason={() => onView("season")}
          likes={likesCard}
          artOf={artOf}
          playable={playable}
          coverSeed={coverSeed}
          onOpenAlbum={(key) => onView("albums", { detail: { album: key } })}
          onPlayAlbum={(key) => playFirst(tracks.filter((track) => albumKeyOf(track) === key))}
          currentId={playingId}
          playing={player.isPlaying}
          onPlayTrack={playFrom}
          onMenu={onMenu}
          onHold={onHold}
        />
      ) : likesCard)}
      {discovery && (
        <section className="listening-home-card">
          <header>
            <h2>{discovery.title}</h2>
            <button type="button" className="btn" onClick={() => playFirst(discovery.tracks)}><PlayIcon />{t("lib.playAllMixed")}</button>
          </header>
          <p className="listening-note">{t("lib.discoveryBasis")}</p>
          <ul className="reflection-rows">
            {discovery.tracks.slice(0, 5).map((track, index) => (
              <li key={track.id}>
                <span className="reflection-track"><strong>{track.title}</strong><span>{formatArtists(track.artist)}</span></span>
                <button type="button" className="btn" data-dopa="play" aria-label={t("lib.playNamed", { name: track.title })} onClick={() => playFrom(discovery.tracks, index)}><PlayIcon /></button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

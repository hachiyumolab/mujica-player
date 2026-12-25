// ホーム画面。開いてすぐ聴き始められる入口。
//   ・続きから（プレーヤーの曲の、再生と一時停止。プレーヤーに無ければ、最後に聴いた曲をアルバムの続きと一緒に流す）
//   ・季節の曲（その時期に合う曲のまとまり。選び方は seasonalData.ts。カードは MyBoomCard）
//   ・いいね（カードは同じ MyBoomCard）
//   ・新着のアルバム（追加から 30 日以内で、まだ聴き終えていないもの）。無ければ、棚ごと出さず、「以前聴いたアルバム」の棚（日替わり）にする
//   ・最近聴いたアルバム
// 聴いた記録は端末の中だけに残す（サーバーには送らない）。表示の計算は homeData.ts にある。
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import "./Home.css";
import { CoverStack, albumStackOf } from "./AlbumStack";
import { BackIcon, NoteIcon, PauseIcon, PlayIcon } from "../icons";
import { startTrackDrag } from "../library/LibraryContext";
import { MarqueeLabel } from "../MarqueeLabel";
import type { Album, Track } from "./libraryData";
import { albumKeyOf, freshAlbums, recentAlbums, rediscoverAlbums, todayKey, type LastHeard } from "./homeData";
import { TOUCH } from "../device";
import { t } from "../i18n";
import { OverlayScrollbar } from "../OverlayScrollbar";
import { formatArtists } from "./libraryData";
import { MyBoomCard } from "./MyBoomCard";
import type { SeasonId } from "./seasonalData";
import { SEASON_TITLE } from "./seasonTitles";

const ROW_MAX = 14; // 1 つの帯に並べるアルバムの数

type Props = {
  albums: Album[]; // 全アルバム
  tracks: Track[]; // 全曲
  recentIds: string[]; // 最近聴いた曲（新しい順）
  lastHeard: LastHeard | null; // 曲ごとの、最後に聴いた時刻（聴いた記録を読み込むまでは null。そのあいだ、新着と以前聴いたアルバムの棚は出さない）
  artOf: (id: string, hasCover: boolean) => string | null; // ジャケットの URL
  playable: (t: Track) => boolean;
  season: { id: SeasonId; tracks: Track[] } | null; // 今の時期に合う曲（無ければ、カードを出さない）
  seasonCurrent: boolean; // プレーヤーの曲が、季節の曲から流したものか（止めているときも）
  onToggle: () => void; // プレーヤーの再生と一時停止
  onPlaySeason: (index: number) => void; // 季節の曲を、何番目から流すか
  onOpenSeason: () => void; // 季節の曲のページを開く
  likes: ReactNode; // 「いいね」のカード
  coverSeed: number; // 重ねる絵の選び方（画面を開くたびに変わる。アルバムの一覧と同じ）
  onOpenAlbum: (key: string) => void;
  onPlayAlbum: (key: string) => void;
  currentId: string | null; // プレーヤーの曲（止めているときも）
  playing: boolean; // 再生中か
  onPlayTrack: (list: Track[], index: number) => void; // 曲の並びと、その何番目から流すか
};

export function Home({ onMenu, onHold, albums, tracks, recentIds, lastHeard, season, seasonCurrent, onToggle, onPlaySeason, onOpenSeason, likes, artOf, playable, coverSeed, onOpenAlbum, onPlayAlbum, currentId, playing, onPlayTrack }: Props & AlbumMenu) {
  // 続きから：プレーヤーの曲。無ければ、最近聴いた曲のうち、いまもライブラリにある最新の曲（そのアルバムの順で、続けて流す）
  const resume = useMemo(() => {
    const byId = new Map(tracks.map((t) => [t.id, t]));
    for (const id of currentId ? [currentId, ...recentIds] : recentIds) {
      const track = byId.get(id);
      if (!track) continue;
      const list = tracks.filter((t) => albumKeyOf(t) === albumKeyOf(track));
      return { track, list, index: list.findIndex((t) => t.id === id) };
    }
    return null;
  }, [tracks, recentIds, currentId]);
  const resumeCurrent = resume !== null && resume.track.id === currentId;

  // 新着の棚。追加から日が浅く、まだ聴き終えていないアルバムだけ。無ければ空で、棚ごと出さない
  const fresh = useMemo(() => (lastHeard ? freshAlbums(albums, tracks, lastHeard, Date.now(), ROW_MAX) : []), [albums, tracks, lastHeard]);
  // 新着が無いときの、空いた場所の棚。長く聴いていないアルバムを、日替わりで入れ替える
  const rediscover = useMemo(
    () => (lastHeard && fresh.length === 0 ? rediscoverAlbums(albums, tracks, lastHeard, Date.now(), todayKey(), ROW_MAX) : []),
    [albums, tracks, lastHeard, fresh.length],
  );
  // 「続きから」のカードに出ているアルバム。同じアルバムを、最近聴いた帯に重ねて出さないために使う
  const resumeKey = resume ? albumKeyOf(resume.track) : null;
  const recent = useMemo(
    () => recentAlbums(albums, tracks, recentIds, ROW_MAX + 1).filter((a) => a.key !== resumeKey).slice(0, ROW_MAX),
    [albums, tracks, recentIds, resumeKey],
  );

  // ジャケット（何種類もあれば重ねる。無ければ ♪ の枠）
  const cover = (album: Album) => {
    const stack = albumStackOf(album, coverSeed, artOf);
    if (stack.length > 1) return { stacked: true, node: <CoverStack stack={stack} seed={coverSeed} salt={album.key} /> };
    const url = album.coverTrackId ? artOf(album.coverTrackId, true) : null;
    return { stacked: false, node: url ? <img src={url} alt="" loading="lazy" /> : <NoteIcon /> };
  };

  return (
    <div className="home">
      {/* 大きなカード。広いときは［続きから］［いいね］の下に季節の曲。狭いときは続きから → 季節の曲 → いいね（並びは Home.css） */}
      <section className="home-hero">
        {resume && (
          <article className="home-card">
            <div className="home-card-art" aria-hidden="true">
              {/* ジャケットが取れないとき（オフラインなど）は、壊れた画像ではなく ♪ の枠にする */}
              {resume.track.hasCover && artOf(resume.track.id, true) ? <img src={artOf(resume.track.id, true) ?? ""} alt="" /> : <NoteIcon />}
            </div>
            <div className="home-card-body">
              <div className="home-card-kind">{t("home.resume")}</div>
              <div className="home-card-title">{resume.track.title}</div>
              <div className="home-card-sub">
                {formatArtists(resume.track.artist)} ・ {resume.track.album}
              </div>
              <div className="home-card-actions">
                <button type="button" className="btn primary" data-dopa="play" onClick={() => (resumeCurrent ? onToggle() : onPlayTrack(resume.list, resume.index))}>
                  {resumeCurrent && playing ? <PauseIcon /> : <PlayIcon />}
                  {t(resumeCurrent && playing ? "player.pause" : "player.play")}
                </button>
              </div>
            </div>
          </article>
        )}
        {likes}
        {season && (
          <MyBoomCard
            className="home-season"
            title={t(SEASON_TITLE[season.id])}
            meta={t("common.songCount", { count: season.tracks.length })}
            tracks={season.tracks}
            songs={season.tracks.slice(0, 4)}
            artOf={artOf}
            playable={playable}
            mark={<NoteIcon />}
            seed={coverSeed}
            salt={season.id}
            onOpen={onOpenSeason}
            onPlayFrom={onPlaySeason}
          >
            <button type="button" className="btn primary" data-dopa="play" onClick={() => (seasonCurrent ? onToggle() : onPlaySeason(0))}>
              {seasonCurrent && playing ? <PauseIcon /> : <PlayIcon />}
              {t(seasonCurrent && playing ? "player.pause" : "player.play")}
            </button>
            <button type="button" className="btn" onClick={onOpenSeason}>{t("lib.showAllBtn")}</button>
          </MyBoomCard>
        )}
      </section>

      {fresh.length > 0 && <AlbumRow title={t("home.newest")} albums={fresh} tracks={tracks} cover={cover} onOpen={onOpenAlbum} onPlay={onPlayAlbum} onMenu={onMenu} onHold={onHold} />}
      {rediscover.length > 0 && <AlbumRow title={t("home.rediscover")} albums={rediscover} tracks={tracks} cover={cover} onOpen={onOpenAlbum} onPlay={onPlayAlbum} onMenu={onMenu} onHold={onHold} />}
      <AlbumRow title={t("home.recent")} albums={recent} tracks={tracks} cover={cover} onOpen={onOpenAlbum} onPlay={onPlayAlbum} onMenu={onMenu} onHold={onHold} />
    </div>
  );
}

// アルバムのメニューを開く操作（右クリックと長押し）
export type AlbumMenu = {
  onMenu: (e: MouseEvent, trackIds: string[], label: string) => void;
  onHold: (e: PointerEvent<HTMLElement>, trackIds: string[], label: string) => void;
};

// アルバムのタイルを横に並べた帯（はみ出す分は横にスクロール）。タイルはアルバムの一覧と同じ見た目・同じ操作
function AlbumRow({
  title,
  albums,
  tracks,
  cover,
  onOpen,
  onPlay,
  onMenu,
  onHold,
}: {
  title: string;
  albums: Album[];
  tracks: Track[]; // 全曲（タイルをドラッグしたときに、そのアルバムの曲を集める）
  cover: (album: Album) => { stacked: boolean; node: React.ReactNode };
  onOpen: (key: string) => void;
  onPlay: (key: string) => void;
  onMenu: AlbumMenu["onMenu"];
  onHold: AlbumMenu["onHold"];
}) {
  const idsOf = (a: Album) => tracks.filter((t) => albumKeyOf(t) === a.key).map((t) => t.id);
  // 左右に続きがあるか（パソコンで、前後へ動かす矢印を出す）
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ prev: false, next: false });
  const measure = useCallback(() => {
    const el = row.current;
    if (!el) return;
    const prev = el.scrollLeft > 1;
    const next = el.scrollLeft < el.scrollWidth - el.clientWidth - 1;
    setMore((cur) => (cur.prev === prev && cur.next === next ? cur : { prev, next }));
  }, []);
  useEffect(() => {
    if (!row.current) return;
    const watch = new ResizeObserver(measure);
    watch.observe(row.current);
    return () => watch.disconnect();
  }, [measure, albums.length]);
  // 端で切れているアルバムが次に見えるように、1 枚分だけ重ねて動かす
  const move = (dir: 1 | -1) => row.current?.scrollBy({ left: dir * Math.max(172, row.current.clientWidth - 172), behavior: "smooth" });

  if (albums.length === 0) return null;
  return (
    <section className="home-section">
      <div className="home-shelf-head">
        <h2 className="home-h">{title}</h2>
        {!TOUCH && (more.prev || more.next) && (
          <div className="nav-hist home-shelf-moves">
            <button type="button" disabled={!more.prev} aria-label={t("home.shelfPrev")} title={t("home.shelfPrev")} onClick={() => move(-1)}><BackIcon /></button>
            <button type="button" disabled={!more.next} aria-label={t("home.shelfNext")} title={t("home.shelfNext")} onClick={() => move(1)}><BackIcon className="flip" /></button>
          </div>
        )}
      </div>
      <div className="home-row" ref={row} onScroll={measure}>
        {albums.map((a) => {
          const art = cover(a);
          return (
            <div key={a.key} className="lib-album" onContextMenu={(e) => (TOUCH ? e.preventDefault() : onMenu(e, idsOf(a), a.title))} onPointerDown={(e) => onHold(e, idsOf(a), a.title)}>
              <div
                className="lib-album-art"
                draggable={!TOUCH}
                onDragStart={(e) => startTrackDrag(e, idsOf(a), a.title)}
              >
                <button type="button" className={art.stacked ? "lib-album-cover stack" : "lib-album-cover"}
                  aria-label={art.stacked ? t("lib.openStack", { name: a.title, kinds: a.coverTrackIds.length }) : t("lib.open", { name: a.title })}
                  onClick={() => onOpen(a.key)}>
                  {art.node}
                </button>
                <button type="button" className="lib-album-play" data-dopa="play" aria-label={t("lib.playNamed", { name: a.title })} title={t("player.play")} onClick={() => onPlay(a.key)}>
                  <PlayIcon />
                </button>
              </div>
              <button type="button" className="lib-album-text" tabIndex={-1} title={`${a.title} — ${formatArtists(a.artist)}`} onClick={() => onOpen(a.key)}>
                <MarqueeLabel text={a.title} className="lib-album-title" />
                <MarqueeLabel text={`${formatArtists(a.artist)} ・ ${t("common.songCount", { count: a.trackIds.length })}`} className="lib-album-sub" />
              </button>
            </div>
          );
        })}
        <OverlayScrollbar axis="x" />
      </div>
    </section>
  );
}

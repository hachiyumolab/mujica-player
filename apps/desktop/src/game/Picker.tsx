// アーティスト・プレイリスト・アルバム・ジャンルを選ぶ一覧と、曲の範囲の欄。クイズ・アーティスト検定で使う。
import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { compareText, dateFormat, useI18n } from "../i18n";
import { BackIcon, ChevronRightIcon } from "../icons";
import { useScrollTopOnFilter } from "../screens/listScroll";
import { useReadings } from "../useReadings";
import { ARTIST_SORTS, artistEntries, type ArtistSort, type ArtistSourceTrack } from "./artistPicker";
import { RANGE_KINDS, rangeEntries, type RangeGroup, type RangeKind } from "./gameRange";

/** 検索語。一覧から離れて戻っても残るように、アプリ（useBrowseState）が持つ */
export type GameSearch = { of: (list: string) => string; set: (list: string, query: string) => void };

export function Section({ title, sub, onBack, children }: { title?: string; sub?: string; onBack?: () => void; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <section className="game-section">
      {(title || onBack) && <div className="game-section-head">
        {onBack && (
          <button type="button" className="game-back" onClick={onBack} aria-label={t("game.back")}>
            <BackIcon />
          </button>
        )}
        {title && <h2>{title}</h2>}
        {sub && <span className="game-sub">{sub}</span>}
      </div>}
      {children}
    </section>
  );
}

const LABELS = {
  artist: { title: "game.pickArtist", search: "game.searchArtist" },
  playlist: { title: "nav.playlists", search: "lib.searchPlaylists" },
  album: { title: "nav.albums", search: "lib.searchAlbums" },
  genre: { title: "nav.genres", search: "lib.searchGenres" },
} as const;

// 並べ替えの選び方は、次に開いたときも同じにする
function loadSort(key: string): ArtistSort {
  try {
    const saved = localStorage.getItem(key);
    return ARTIST_SORTS.includes(saved as ArtistSort) ? (saved as ArtistSort) : "count";
  } catch {
    return "count";
  }
}

// 名前から決まる傾き（−4.5〜+4.5 度）。ジャケットを、きっちり並べず少し崩して置く。同じ名前なら、いつも同じ傾き
function tiltOf(name: string): number {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.codePointAt(0)!) % 9973;
  return ((hash % 7) - 3) * 1.5;
}

function Arts({ name, arts }: { name: string; arts: string[] }) {
  return (
    <span className="game-artist-art" aria-hidden="true" style={{ "--tilt": `${tiltOf(name)}deg` } as CSSProperties}>
      {arts.length > 0
        ? arts.map((src, i) => <img key={src} data-i={i} src={src} alt="" loading="lazy" decoding="async" />)
        : <span className="game-artist-initial">{Array.from(name)[0] ?? ""}</span>}
    </span>
  );
}

export function Picker<T extends ArtistSourceTrack & { id: string }>({ kind, groups, tracks, minSongs, countOf, search, onBack, onPick }: {
  kind: "artist" | RangeKind;
  groups: readonly RangeGroup[];
  tracks: T[]; // そのゲームで使える曲
  minSongs: number;
  countOf: (songs: T[]) => number; // 範囲の曲の数え方
  search: GameSearch;
  onBack: () => void;
  onPick: (id: string) => void;
}) {
  const { t } = useI18n();
  const label = LABELS[kind];
  const query = search.of(kind);
  const sortKey = `mujica.game.${kind}Sort`;
  const [sort, setSortState] = useState<ArtistSort>(() => loadSort(sortKey));
  const setSort = (value: ArtistSort) => {
    setSortState(value);
    try { localStorage.setItem(sortKey, value); } catch { /* 保存できなくても、並べ替えはできる */ }
  };
  // プレイリストとジャンルは数が少ないので、並べ替えを出さず、ライブラリと同じ順に並べる
  const sortable = kind === "artist" || kind === "album";
  const readings = useReadings(query);
  const entries = useMemo(() => (kind === "artist"
    ? artistEntries(tracks, sort, query, compareText, minSongs).map((entry) => ({ artist: undefined, ...entry }))
    : rangeEntries(groups.filter((group) => group.kind === kind), tracks, sortable ? sort : null, query, compareText, minSongs, countOf)
  ), [kind, groups, tracks, sort, sortable, query, minSongs, countOf, readings]); // eslint-disable-line react-hooks/exhaustive-deps
  // 検索・並べ替えで一覧が変わったら、一番上から見せる
  const tools = useRef<HTMLDivElement>(null);
  useScrollTopOnFilter(tools, `picker-${kind}`, JSON.stringify([query.trim(), sort]));
  const date = useMemo(() => dateFormat({ year: "numeric", month: "long", day: "numeric" }), []);
  const empty = query.trim() ? t(kind === "artist" ? "game.noArtists" : "lib.notFound")
    : t(kind === "artist" ? "game.noEligibleArtists" : "game.needSongs", { count: minSongs });
  return (
    <Section title={t(label.title)} onBack={onBack}>
      <div className="game-artist-tools" ref={tools}>
        <input className="game-search" type="search" value={query} placeholder={t(label.search)} aria-label={t(label.search)}
          onChange={(event) => search.set(kind, event.target.value)} />
        {sortable && (
          <div className="game-rules game-artist-sorts" role="radiogroup" aria-label={t("lib.sortHeading")}>
            {ARTIST_SORTS.map((value) => (
              <button key={value} type="button" role="radio" aria-checked={value === sort} className="game-rule" data-on={value === sort ? "" : undefined} onClick={() => setSort(value)}>
                {t(`game.sort.${value}`)}
              </button>
            ))}
          </div>
        )}
      </div>
      {entries.length === 0 ? <p className="game-notice">{empty}</p> : (
        <ul className="game-artists">
          {entries.map((entry) => (
            <li key={entry.id}>
              <button type="button" disabled={!entry.playable} onClick={() => onPick(entry.id)}>
                <Arts name={entry.name} arts={entry.arts} />
                <span className="game-artist-text">
                  <span className="game-artist-name">{entry.name}</span>
                  <span className="game-artist-count">
                    {entry.artist && <>{entry.artist}・</>}
                    {t("game.songsCount", { count: entry.count })}
                    {!entry.playable && <>・{t("game.needSongs", { count: minSongs })}</>}
                    {sortable && sort === "recent" && entry.heardAt !== null && <>・{t("ref.lastPlayed", { date: date.format(entry.heardAt) })}</>}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** 曲の範囲の欄。「すべての曲」はその場で決まり、ほかは一覧を開いて選ぶ。選んだものは、下の行に出す（押すと選び直せる） */
export function RangeField({ label, chosen, count, onAll, onKind }: {
  label: string; // 読み上げ用
  chosen: RangeGroup | null;
  count: number; // 選んだ範囲で使える曲の数
  onAll: () => void;
  onKind: (kind: RangeKind) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="game-range" role="group" aria-label={label}>
      <div className="game-rules">
        <button type="button" className="game-rule" aria-pressed={!chosen} data-on={chosen ? undefined : ""} onClick={onAll}>{t("game.range.all")}</button>
        {RANGE_KINDS.map((kind) => (
          <button key={kind} type="button" className="game-rule" aria-pressed={chosen?.kind === kind} data-on={chosen?.kind === kind ? "" : undefined} onClick={() => onKind(kind)}>
            {t(LABELS[kind].title)}
          </button>
        ))}
      </div>
      {chosen && (
        <button type="button" className="game-range-chosen" onClick={() => onKind(chosen.kind)}>
          <Arts name={chosen.name} arts={chosen.arts} />
          <span className="game-artist-text">
            <span className="game-artist-name">{chosen.name}</span>
            <span className="game-artist-count">{chosen.artist && <>{chosen.artist}・</>}{t("game.songsCount", { count })}</span>
          </span>
          <ChevronRightIcon className="game-range-more" />
        </button>
      )}
    </div>
  );
}

// 検索ページで、まだ何も入れていないときの画面（最近の検索と、ジャンルから探す）。
import { useEffect, useState } from "react";
import { t } from "../i18n";
import { CloseIcon, HistoryIcon, SearchIcon } from "../icons";
import { GenreCard } from "./CollectionTiles";
import { readPref, writePref } from "./gridView";
import type { GenreGroup } from "./libraryData";

const RECENT_SEARCH_MAX = 8; // 「最近の検索」に残す数
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === "string");

// 最近の検索（新しい順）。結果が見つかった検索語を残す。入力の途中の語（「ab」→「abc」）は、新しい語で置き換える
export function useRecentSearches(search: string, found: boolean) {
  const [recents, setRecents] = useState(() => readPref("recentSearches", [], isStringList));
  useEffect(() => {
    if (!search || !found) return;
    setRecents((cur) => {
      if (cur[0] === search) return cur;
      const next = [search, ...cur.filter((q) => q !== search && !search.startsWith(q))].slice(0, RECENT_SEARCH_MAX);
      writePref("recentSearches", next);
      return next;
    });
  }, [search, found]);
  const save = (next: string[]) => {
    setRecents(next);
    writePref("recentSearches", next);
  };
  return [recents, save] as const;
}

export function SearchStart({ recents, onRecents, onPick, genres, artOf, onOpenGenre }: {
  recents: string[];
  onRecents: (next: string[]) => void;
  onPick: (term: string) => void;
  genres: GenreGroup[];
  artOf: (id: string, hasCover: boolean) => string | null;
  onOpenGenre: (genre: string) => void;
}) {
  return (
    <div className="lib-search-start">
      {recents.length > 0 && (
        <section className="lib-recents" aria-label={t("lib.recentSearches")}>
          <div className="lib-search-start-head">
            <h3>{t("lib.recentSearches")}</h3>
            <button type="button" className="link" onClick={() => onRecents([])}>{t("lib.clearRecentSearches")}</button>
          </div>
          <ul>
            {recents.map((term) => (
              <li key={term}>
                <button type="button" className="lib-recent-pick" onClick={() => onPick(term)}>
                  <HistoryIcon />
                  <span>{term}</span>
                </button>
                <button type="button" className="lib-recent-remove" data-dopa="remove" aria-label={t("lib.removeRecentSearch", { term })} title={t("lib.removeRecentSearch", { term })}
                  onClick={() => onRecents(recents.filter((q) => q !== term))}>
                  <CloseIcon />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {genres.length > 0 && (
        <section aria-label={t("lib.browseGenres")}>
          <div className="lib-search-start-head"><h3>{t("lib.browseGenres")}</h3></div>
          <div className="lib-genre-cards">
            {genres.map((g) => (
              <GenreCard key={g.genre} genre={g} name={g.genre} artOf={artOf} onOpen={() => onOpenGenre(g.genre)} />
            ))}
          </div>
        </section>
      )}
      {recents.length === 0 && genres.length === 0 && (
        <div className="empty">
          <div className="empty-icon"><SearchIcon /></div>
          <h2>{t("lib.searchPlaceholder")}</h2>
        </div>
      )}
    </div>
  );
}

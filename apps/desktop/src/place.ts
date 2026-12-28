// アプリのページ（どの画面で、どのアルバムなどを開いているか）と、スマホの「戻る」の行き先。画面とは切り離した、ただの計算。
import { GAME_HOME, parentOf, sameGamePage, type GamePage } from "./game/gamePage";
import type { View } from "./library/LibraryContext";
import { TAB_SECTIONS, type TabHeadKind } from "./MobileTabHead";
import type { MobileTab } from "./MobileTabs";
import { currentOf, goBack, pushPage, type History } from "./navHistory";
import type { ReflectionTab } from "./screens/Reflection";
import type { SettingsTab } from "./screens/Settings";

// 表示する画面：ライブラリの一覧（サイドバーで選ぶ）か、設定か、歌詞の編集。
export type Screen = View | "settings" | "lyrics";

// 見ているページ。画面に加えて、設定のタブと、開いているアルバム・アーティスト・ジャンルまでを含める
// （戻る・進むで、開いていたアルバムまで元どおりになるように）
export type Place = {
  screen: Screen;
  tab: SettingsTab;
  album: string | null;
  artist: string | null;
  artistAlbumOnly?: true; // アルバム名義から開いた詳細か
  genre: string | null;
  reflectionTab?: ReflectionTab;
  game?: GamePage; // ゲームの中のページ（無ければゲームのホーム）
  lyrics?: string; // 歌詞を編集している曲の ID
  fromNow?: true; // 再生画面の歌詞から編集を開いたか（戻るときに、再生画面の歌詞へ戻す）
  from?: Place; // このページを開いたときに見ていたページ（スマホの「戻る」の行き先）
};
export type PlaceDetail = Partial<Pick<Place, "album" | "artist" | "artistAlbumOnly" | "genre" | "reflectionTab" | "game" | "lyrics" | "fromNow">>;

export const START: Place = { screen: "home", tab: "general", album: null, artist: null, genre: null }; // 最初はホーム

// 画面を移った先のページ（開く詳細は detail で渡し、渡さないものは閉じる）
export const placeOf = (screen: Screen, tab: SettingsTab, detail?: PlaceDetail): Place => ({ screen, tab, album: null, artist: null, genre: null, ...detail });

// 同じページか（設定のタブは、設定を見ているときだけ区別する。どこから開いたかは問わない）
export function samePlace(a: Place, b: Place): boolean {
  return (
    a.screen === b.screen &&
    (a.screen !== "settings" || a.tab === b.tab) &&
    (a.screen !== "reflection" || (a.reflectionTab ?? "history") === (b.reflectionTab ?? "history")) &&
    a.album === b.album &&
    a.artist === b.artist &&
    a.artistAlbumOnly === b.artistAlbumOnly &&
    a.genre === b.genre &&
    a.lyrics === b.lyrics &&
    (a.screen !== "game" || sameGamePage(a.game, b.game))
  );
}

// スクロール位置を覚える単位：ページごと（アルバムを開いたときは、そのアルバムごと）
export const scrollKeyOf = (place: Place): string => place.screen === "settings" ? `settings:${place.tab}`
  : place.screen === "reflection" ? `reflection:${place.reflectionTab ?? "history"}`
  : place.screen === "game" ? `game:${JSON.stringify(place.game ?? GAME_HOME)}`
  : place.screen === "lyrics" ? `lyrics:${place.lyrics}`
  : [place.screen, place.album, place.artist, place.genre].join("|");

// その画面が、ふだんどのタブにあるか（振り返りとゲームはホームの中の切り替え。設定は、ホームの右上から開くのでホームの中）
function homeTabOf(screen: Screen): MobileTab {
  if (screen === "home" || screen === "season" || screen === "reflection" || screen === "game" || screen === "settings") return "home";
  return screen === "search" ? "search" : "library";
}

/** そのページが、スマホのどのタブの中にあるか。ほかのページから開いたものは、開いた側のタブに入れる */
export const tabOf = (place: Place): MobileTab => place.from ? tabOf(place.from) : homeTabOf(place.screen);

// タブのいちばん上のページか（ホーム・ライブラリは、上の切り替えで選べるページのどれか。検索は検索のページ）。
// スマホでは、戻るボタンの帯を出さず、ロゴと切り替えの見出しを出す
export function atTabRootOf(place: Place): boolean {
  const tab = homeTabOf(place.screen);
  return !place.album && !place.artist && !place.genre && (tab === "search" || TAB_SECTIONS[tab].some((s) => s.view === place.screen));
}
export const tabHeadOf = (place: Place): TabHeadKind | null => {
  const tab = homeTabOf(place.screen);
  return tab !== "search" && atTabRootOf(place) ? tab : null;
};

// 1 つ上の階層。タブのいちばん上には、上が無い
function upOf(place: Place): Place | null {
  const to = (screen: Screen, detail?: PlaceDetail) => placeOf(screen, place.tab, detail);
  if (place.screen === "game") {
    const parent = place.game ? parentOf(place.game) : null;
    return parent && to("game", { game: parent });
  }
  if (place.screen === "settings" || place.screen === "season") return to("home");
  if (place.screen === "lyrics") return to("songs");
  // アーティストのページから開いたアルバムは、そのアーティストのページへ。アルバムの一覧から開いたアルバムは、一覧へ
  if (place.album) return to(place.screen, { artist: place.artist, artistAlbumOnly: place.artistAlbumOnly, genre: place.genre });
  if (place.artist) return to(place.screen, { genre: place.genre });
  if (place.genre) return to(place.screen);
  if (place.screen.startsWith("pl:")) return to("playlists");
  return null;
}

/** next を、current から開いたページにする。スマホの「戻る」で、current に戻れるようになる */
export function openedFrom(current: Place, next: Place): Place {
  // タブのいちばん上のページは、どこから来ても行き止まりにする。ゲームの中は、来た順でなく、いつも決まった階層で戻る
  if (next.screen === "game" || !upOf(next)) return next;
  // 設定のタブの切り替えでは、設定を開いたときのページを引き継ぐ
  return { ...next, from: next.screen === "settings" && current.screen === "settings" ? current.from : current };
}

/** スマホの「戻る」の行き先。開いたときに見ていたページ。分からなければ、1 つ上の階層。タブのいちばん上では null */
export const backOf = (place: Place): Place | null => place.from ?? upOf(place);

// 同じページで、そこまでの道のりも同じか
const sameTrail = (a: Place, b: Place): boolean => samePlace(a, b) && (a.from && b.from ? sameTrail(a.from, b.from) : !a.from && !b.from);

/** スマホの「戻る」。直前に見ていたのが行き先そのものなら履歴を 1 つ戻り、違えば行き先へ移る（行き来を履歴に積まない） */
export function goUp(h: History<Place>): History<Place> {
  const target = backOf(currentOf(h));
  if (!target) return h;
  return h.index > 0 && sameTrail(h.stack[h.index - 1], target) ? goBack(h) : pushPage(h, target, samePlace);
}

/** 無くなったページ（消したプレイリストなど）を、戻る道のりから外す。そのページ自体が無くなっていれば、手前に残っているページを返す */
export function withoutGone(place: Place, gone: (page: Place) => boolean): Place | null {
  const from = place.from ? withoutGone(place.from, gone) : null;
  if (gone(place)) return from;
  return from === (place.from ?? null) ? place : { ...place, from: from ?? undefined };
}

// ゲームの中のページ（アプリの「戻る・進む」の履歴に積むもの）。
// 遊んでいる最中と結果は、ページではなく、その上に重なる一時的な画面として Game.tsx が持つ。
import type { RangeKind } from "./gameRange";
import type { Rule } from "./quizCore";
import { IS_PWA } from "../pwa";

// リズムゲームの名前。どの言語でも訳さない
export const RIZM = "Muj¡c@R¡ZM";

export type GamePage =
  | { name: "home" }
  | { name: "rhythm" } // RIZM の曲選び
  | { name: "song"; id: string } // RIZM の、選んだ曲の難易度と速さを決める
  | { name: "artists" } // アーティスト検定：アーティストを選ぶ
  | { name: "form"; artist: string | null } // 形式（イントロクイズ／曲当てクイズ）を選ぶ
  | { name: "setup"; rule: Rule; artist: string | null } // 難易度を選ぶ
  | { name: "range"; kind: RangeKind; rule: Rule | null }; // 曲の範囲にするプレイリストなどを選ぶ（rule は、開いたクイズの形式。RIZM の曲選びからなら null）

export const GAME_HOME: GamePage = { name: "home" };

// 同じページか（無いときは、ゲームのホームとみなす）
export function sameGamePage(a: GamePage | undefined, b: GamePage | undefined): boolean {
  const x = a ?? GAME_HOME;
  const y = b ?? GAME_HOME;
  if (x.name !== y.name) return false;
  if (x.name === "form" && y.name === "form") return x.artist === y.artist;
  if (x.name === "setup" && y.name === "setup") return x.rule === y.rule && x.artist === y.artist;
  if (x.name === "song" && y.name === "song") return x.id === y.id;
  if (x.name === "range" && y.name === "range") return x.kind === y.kind && x.rule === y.rule;
  return true;
}

// 1 つ上のページ（ゲームのホームには、上が無い）
export function parentOf(page: GamePage): GamePage | null {
  switch (page.name) {
    case "home":
      return null;
    case "artists":
    case "rhythm":
      return GAME_HOME;
    case "song":
      return { name: "rhythm" };
    case "range":
      return page.rule === null ? { name: "rhythm" } : { name: "setup", rule: page.rule, artist: null };
    case "form":
      return page.artist === null ? GAME_HOME : { name: "artists" };
    case "setup":
      return { name: "form", artist: page.artist };
  }
}

// Android の専用画面から開かれたときは、ゲームからアプリへ戻るための入口にする。
export function isRhythmEntry(): boolean {
  return IS_PWA && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("game") === "rhythm";
}

export function closeRhythmEntry(): void {
  window.location.href = "mujica://close";
}

// 「戻る」を、ページを移る前に横取りする仕組み。
// 遊んでいる最中は「やめますか？」を出し、結果の画面では、結果を閉じて難易度の画面に戻す。
// 横取りしたら true を返す（そのときは、ページを移らない）。
let guard: (() => boolean) | null = null;

export function setBackGuard(next: (() => boolean) | null): void {
  guard = next;
}

// 遊んでいる最中に、タブやサイドバーからほかの画面へ移ろうとしたときも、「やめますか？」を出す。やめると決めたら then で移る
let leaveGuard: ((then: () => void) => void) | null = null;

export function setLeaveGuard(next: ((then: () => void) => void) | null): void {
  leaveGuard = next;
}

export function leaveGame(then: () => void): void {
  if (leaveGuard) leaveGuard(then);
  else then();
}

// 「戻る」を横取りする画面が出ているか
export const hasBackGuard = () => guard !== null;

export function runBackGuard(): boolean {
  return guard ? guard() : false;
}

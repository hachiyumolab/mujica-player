// Muj¡c@R¡ZM（リズムゲーム）を開く。ゲーム本体は別のリポジトリ（mujica-rizm）にあり、サーバーの /rizm/ で配る。
import { openUrl } from "@tauri-apps/plugin-opener";
import { IOS_STANDALONE } from "../device";
import { IS_PWA } from "../pwa";
import { checkHealth } from "../qiDrive/client";

/** リズムゲームの名前。どの言語でも訳さない */
export const RIZM = "Muj¡c@R¡ZM";

const RETURN_KEY = "mujica.rizm.return"; // RIZM へ移った印。戻ってきたら、ゲームの画面から始める

/** 開く。開けないときは、その理由を返す */
export async function openRizm(baseUrl: string): Promise<"missing" | "unreachable" | null> {
  if (!IS_PWA && !baseUrl) return "missing";
  const url = IS_PWA ? "/rizm/" : `${baseUrl.replace(/\/+$/, "")}/rizm/`;
  try {
    if (!(await fetch(url, { method: "HEAD", cache: "no-store" })).ok) return "missing";
  } catch {
    // RIZM を配れない古いサーバーは、デスクトップ版からの問い合わせを断る。つながらないときと区別する
    return checkHealth(baseUrl).then(() => "missing" as const, () => "unreachable" as const);
  }
  if (!IS_PWA) {
    await openUrl(url);
    return null;
  }
  try { sessionStorage.setItem(RETURN_KEY, "1"); } catch { /* 戻ったときに、ホームから始まるだけ */ }
  // ブラウザーが前の画面をそのまま戻したときは、印が要らない
  window.addEventListener("pageshow", () => takeRizmReturn(), { once: true });
  // ホーム画面から開いた iPhone・iPad では、履歴を積まない（左端からの払いで、遊んでいる最中に戻ってしまうため）
  if (IOS_STANDALONE) window.location.replace(`${url}?from=player`);
  else window.location.assign(`${url}?from=player`);
  return null;
}

/** RIZM から戻ってきたところか。印は、読んだら消す */
export function takeRizmReturn(): boolean {
  try {
    const returned = sessionStorage.getItem(RETURN_KEY) !== null;
    sessionStorage.removeItem(RETURN_KEY);
    return returned;
  } catch {
    return false;
  }
}

import { t } from "../i18n";
import { DOWNLOAD_CANCELLED } from "./client";
// Mujica API のエラー文の見分け方。
// Rust 側（src-tauri/src/mujica.rs）は、サーバーに届かなかったときに「Mujica API に接続できません: …」を返す。
const UNREACHABLE = "Mujica API に接続できません";
// ブラウザが、通信できなかったときに返す文（Chrome・Safari・Firefox）
const OFFLINE = /Failed to fetch|Load failed|NetworkError when/;

// サーバーに届かなかった（つながらない）エラーか。応答が返ってきたうえでの失敗（404 など）は含めない。
export function isConnectionError(message: string): boolean {
  return message.includes(UNREACHABLE) || OFFLINE.test(message);
}

// ほかの端末が先にプレイリストを変えていて、保存を断られたエラーか（サーバーのエラーの種類 playlist_changed）
export function isPlaylistChanged(message: string): boolean {
  return message.includes("playlist_changed");
}

// ほかの端末が先に歌詞を変えていて、保存を断られたエラーか（サーバーのエラーの種類 lyrics_changed）
export function isLyricsChanged(message: string): boolean {
  return message.includes("lyrics_changed");
}

// 裏側（Rust）から届く、よく出る日本語のエラー文を、今の言語の文にして返す。
// 知らない文は、そのまま返す（詳細は元の文のまま見える）。
// 先頭の「Error: 」と、末尾のエラーの種類（例：「（not_found）」）は、プログラム向けの印なので、画面には出さない。
export function describeError(raw: string): string {
  const message = raw.replace(/^(?:Error: )+/, "").replace(/（[a-z]+(?:_[a-z]+)*）$/, "");
  // つながらない・空きが無い・プログラム向けの英語だけの文は、利用者に分かる 1 文に置き換える
  if (message.includes(UNREACHABLE) || OFFLINE.test(message)) return t("srv.unreachable");
  if (/disk is full|No space left|os error (28|112|122)\b/.test(message)) return t("err.diskFull");
  if (/^HTTP \d+$|^\w*Error\b/.test(message)) return t("err.tryLater");
  if (message.includes(DOWNLOAD_CANCELLED)) return message.replace(DOWNLOAD_CANCELLED, t("err.downloadCancelled"));
  // 日本語の説明のあとに付く、英語の詳しい内容は出さない（例：「プレイリストを操作できません: near "x": syntax error」）
  return message.replace(/^([^:：]*[ぁ-んァ-ヶ一-龠][^:：]*)[:：]\s*[\x20-\x7e]+$/, "$1");
}

// 失敗した項目を通知に並べる。長くなるので、3 件まで
export function failureList(items: string[]): string {
  return items.slice(0, 3).join(" / ") + (items.length > 3 ? " …" : "");
}

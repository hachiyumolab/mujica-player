// 「設定を初期値に戻す」で消す、端末の保存項目。
// 消すのは、表示と再生の設定だけ。接続先・保存した曲・再生履歴・ゲームの記録・バックアップの設定・
// プレイリストの並び順・カタログの控えは消さない（それぞれ別のリセットか、そもそも消さないもの）。
// 新しい設定の保存項目を足したら、ここにも足す（settingsReset.test.ts が、一覧の漏れと取り違えを見張る）

/** 設定として消す保存項目の名前 */
export const SETTING_KEYS = [
  "mujica.theme", // テーマ
  "mujica.zoom", // 表示の大きさ
  "mujica.dopagaki", // D.P.G.K. モード
  "mujica.playbackPreferences", // 曲のつなぎなど、再生の設定
  "mujica.playerArtworkBackground", // 再生画面の背景
  "mujica.volume", // 音量
  "mujica.playMode", // シャッフル・リピート
  "mujica.audioOutput", // 音の出力先
  "mujica.streamQuality", // 再生の音質
  "mujica.downloadPreferences", // ダウンロード品質・スマートダウンロード
  "mujica.updateCheck", // アップデートの自動確認
  "mujica.game.artistSort", // ゲームのアーティストの並び順
  // RIZM（別のアプリ。ブラウザー版では、同じ場所に設定を保存する）
  "mujica.rhythm.speed", // 前のノーツの速さ
  "mujica.rhythm.noteSpeed", // ノーツの速さ
  "mujica.rhythm.offset", // 音と入力のタイミング調整
  "mujica.rhythm.volume", // 音量
] as const;

/** 一覧の並び順・表示（`mujica.view.<画面>`）の、保存項目の先頭 */
export const SETTING_PREFIXES = ["mujica.view."] as const;

/** 消す対象か */
export function isSettingKey(key: string): boolean {
  return (SETTING_KEYS as readonly string[]).includes(key) || SETTING_PREFIXES.some((prefix) => key.startsWith(prefix));
}

type Storage = Pick<globalThis.Storage, "length" | "key" | "removeItem">;

/** 設定の保存項目を消して、消した数を返す。読み込み直したときに、初期値になる */
export function clearSettings(storage: Storage = localStorage): number {
  const doomed: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key !== null && isSettingKey(key)) doomed.push(key);
  }
  for (const key of doomed) storage.removeItem(key);
  return doomed.length;
}

/** 再生位置の控え（すべて初期化のときだけ、一緒に消す） */
export const RESUME_KEY = "mujica.resume";

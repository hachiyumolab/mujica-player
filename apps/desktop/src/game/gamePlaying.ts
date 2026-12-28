// クイズの出題中かどうか（Game.tsx が <html data-game-play> を付けている間）。
// 出題中は、メインのプレーヤーのキー操作や OS のメディアキーを止める。
// 裏の曲が鳴り出して問題の音と重なったり、再生画面が開いてゲームが隠れたりしないようにするため。
// 歌詞の編集中（LyricsEditor.tsx が <html data-lyrics-edit> を付けている間）も、同じ理由で止める。
export function isGamePlaying(): boolean {
  if (typeof document === "undefined") return false;
  const { gamePlay, lyricsEdit } = document.documentElement.dataset;
  return !!(gamePlay || lyricsEdit);
}

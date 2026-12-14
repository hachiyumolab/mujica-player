// ダウンロードを「どの一覧のボタンで押したか」で見分ける。
// 保存は 1 曲ずつ順番に行うので、別の一覧のボタンを押したときは順番待ちにして、ぐるぐる（進行中の印）は押した一覧にだけ出す。
// 画面（Library）から切り離して、テストできるようにしている。

/** 押した一覧の見分け：曲の並びではなく、曲の集まり（順番が違っても同じ一覧）で決める */
export function ownerKey(ids: readonly string[]): string {
  const sorted = [...new Set(ids)].sort();
  let hash = 5381;
  for (const id of sorted) for (let i = 0; i < id.length; i += 1) hash = ((hash * 33) ^ id.charCodeAt(i)) >>> 0;
  return `${sorted.length}:${hash.toString(36)}`;
}

export type OwnedWork = { owner: string; downloading: boolean } | null;

/** その一覧の保存が、動いている・順番待ちのどちらかか（ボタンを止め、ぐるぐるを出す） */
export function isOwnerBusy(work: OwnedWork, queued: readonly { owner: string }[], owner: string): boolean {
  return (!!work && work.downloading && work.owner === owner) || queued.some((job) => job.owner === owner);
}

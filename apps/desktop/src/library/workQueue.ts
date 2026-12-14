// アップロードと、端末の曲の削除を、1 本の列に並べて順に流す。
// 処理中に頼まれた分は断らず、今の処理が終わってから始める（送っている途中のファイルを消さないため）
let tail: Promise<unknown> = Promise.resolve();
let pending = 0;

// 列に、流れている処理か、待っている処理がある
export function isWorking(): boolean {
  return pending > 0;
}

// 処理を列の最後に足す。前の処理が失敗しても、次は流す
export function enqueueWork<T>(job: () => Promise<T>): Promise<T> {
  pending += 1;
  const run = tail.then(job).finally(() => {
    pending -= 1;
  });
  tail = run.catch(() => undefined);
  return run;
}

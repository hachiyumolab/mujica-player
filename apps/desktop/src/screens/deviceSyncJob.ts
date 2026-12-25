// 端末とサーバーの同期の状態（実行中か、進み具合や結果の文、中止できるか）。
// 設定を離れても処理は続くので、画面の外に置き、戻ったときに続きを表示する
import { useSyncExternalStore } from "react";
import { t } from "../i18n";

type SyncJob = { busy: boolean; notice: string | null; stoppable: boolean; stopping: boolean };

let job: SyncJob = { busy: false, notice: null, stoppable: false, stopping: false };
const listeners = new Set<() => void>();

export function updateSyncJob(next: Partial<SyncJob>) {
  job = { ...job, ...next };
  for (const listener of listeners) listener();
}

export function useSyncJob(): SyncJob {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => job);
}

export const stopSyncJob = () => updateSyncJob({ stopping: true });

// 1 曲ずつ処理する。失敗しても残りは続ける。中止を押すと、処理中の曲を終えてから止まる
export async function runEach<T>(targets: T[], work: (target: T) => Promise<unknown>, texts: {
  progress: (i: number, n: number) => string;
  finished: (done: number, failed: number) => string;
}): Promise<void> {
  let done = 0;
  let failed = 0;
  updateSyncJob({ stoppable: true, stopping: false });
  try {
    for (const [i, target] of targets.entries()) {
      if (job.stopping) break;
      updateSyncJob({ notice: texts.progress(i + 1, targets.length) });
      try {
        await work(target);
        done += 1;
      } catch {
        failed += 1;
      }
    }
    updateSyncJob({ notice: done + failed < targets.length ? t("dsync.stopped", { done, total: targets.length }) : texts.finished(done, failed) });
  } finally {
    updateSyncJob({ stoppable: false, stopping: false });
  }
}

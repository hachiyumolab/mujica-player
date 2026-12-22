// 並び替えのつまみ（≡）
import { t } from "../i18n";
import type { useQueueSort } from "./useQueueSort";
import "./QueueGrip.css";

export function QueueGrip({ id, title, sort }: { id: number; title: string; sort: ReturnType<typeof useQueueSort> }) {
  const label = t("queue.reorder", { title });
  return (
    <button type="button" className="queue-grip" aria-label={label} title={label} data-swipe-ignore="" {...sort.gripEvents(id)}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14M5 12h14M5 16h14" /></svg>
    </button>
  );
}

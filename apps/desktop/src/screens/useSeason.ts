// 季節の曲（ホームのカードと、専用のページ）。今の時期に合う曲を選び、利用者が足した曲・外した曲を記録する
import { useMemo, useState } from "react";
import { t } from "../i18n";
import { useLibrary } from "../library/LibraryContext";
import { notifyFailure, type Notify } from "../NoticeToast";
import { describeError } from "../qiDrive/errors";
import { LINK_NOTICE_MS, useNoticeTimeout } from "../useNoticeTimeout";
import { todayKey } from "./homeData";
import type { Track } from "./libraryData";
import { seasonalPick, seasonState, type SeasonId } from "./seasonalData";
import { SEASON_TITLE } from "./seasonTitles";

export function useSeason({ shown, candidates, notify }: {
  shown: boolean; // ホームか、季節の曲のページを見ているか
  candidates: Track[];
  notify: Notify;
}) {
  const { seasonPins, setSeasonPin } = useLibrary();
  // 今日の期間に入っている季節・行事のうち、当たった曲が足りるものを、1 つだけ出す。同じ日は同じ並び、日が変わると並びが変わる
  const seasonal = useMemo(() => shown ? seasonalPick(candidates, new Date(), todayKey(), seasonPins) : null, [shown, candidates, seasonPins]);
  const [undo, setUndo] = useState<{ text: string; run: () => void } | null>(null); // 外したあと、元に戻すための通知
  useNoticeTimeout(undo, setUndo, false, LINK_NOTICE_MS);

  const failed = (error: unknown) => notifyFailure(notify, t("lib.changeFailed", { error: describeError(String(error)) }));

  // 1 曲を外す。手で足した曲は足したのを取り消し、自動で入った曲は「外した」と記録する。通知から元に戻せる
  function remove(track: Track) {
    if (!seasonal) return;
    const season = seasonal.season.id;
    const manual = seasonal.manual.has(track.id);
    void setSeasonPin(season, [track.id], manual ? null : "hide").then(() => setUndo({
      text: t("season.removed", { title: track.title }),
      run: () => { setUndo(null); void setSeasonPin(season, [track.id], manual ? "add" : null).catch(failed); },
    })).catch(failed);
  }

  // 「季節の曲に追加…」の窓で、チェックを付け外ししたとき（何曲かまとめて）
  function toggle(tracks: Track[], season: SeasonId, on: boolean) {
    // 足すのは、まだ入っていない曲だけ。外すのは、手で足した曲だけ（自動で入る曲はそのまま）
    const targets = tracks.filter((track) => {
      const state = seasonState(seasonPins, season, track);
      return on ? state === "none" : state === "added";
    });
    if (!targets.length) return;
    const title = t(SEASON_TITLE[season]);
    void setSeasonPin(season, targets.map((track) => track.id), on ? "add" : null)
      .then(() => notify(targets.length === 1
        ? t(on ? "season.addedTo" : "season.removedFrom", { title: targets[0].title, season: title })
        : t(on ? "season.addedMany" : "season.removedMany", { count: targets.length, season: title })))
      .catch(failed);
  }

  return { seasonal, undo, remove, toggle };
}

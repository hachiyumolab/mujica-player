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
  const { seasonPins, setSeasonPins } = useLibrary();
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
    void setSeasonPins([{ season, trackIds: [track.id], mode: manual ? null : "hide" }]).then(() => setUndo({
      text: t("season.removed", { title: track.title }),
      run: () => { setUndo(null); void setSeasonPins([{ season, trackIds: [track.id], mode: manual ? "add" : null }]).catch(failed); },
    })).catch(failed);
  }

  // 「季節の曲に追加…」の窓で「決定」を押したとき。choices は、チェックを変えた季節だけ（true は足す、false は外す）
  function apply(tracks: Track[], choices: ReadonlyMap<SeasonId, boolean>) {
    const changes = [...choices].flatMap(([season, on]) => {
      // 足すのは、まだ入っていない曲だけ。外すのは、手で足した曲だけ（自動で入る曲はそのまま）
      const targets = tracks.filter((track) => seasonState(seasonPins, season, track) === (on ? "none" : "added"));
      return targets.length ? [{ season, on, targets }] : [];
    });
    if (!changes.length) return;
    const [{ season, on, targets }] = changes;
    const title = t(SEASON_TITLE[season]);
    const message = changes.length > 1 ? t("season.changed")
      : targets.length === 1 ? t(on ? "season.addedTo" : "season.removedFrom", { title: targets[0].title, season: title })
      : t(on ? "season.addedMany" : "season.removedMany", { count: targets.length, season: title });
    void setSeasonPins(changes.map((change) => ({ season: change.season, trackIds: change.targets.map((track) => track.id), mode: change.on ? "add" : null })))
      .then(() => notify(message)).catch(failed);
  }

  return { seasonal, undo, remove, apply };
}

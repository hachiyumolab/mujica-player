// 「季節の曲に追加…」の窓。曲を入れる季節・行事を選び（複数でもよい）、「決定」でまとめて反映する。
// 曲名か歌詞から自動で入る季節は、選べない（すでに入っているため）。
import { useState } from "react";
import { t } from "../i18n";
import { SEASONS, seasonState, type SeasonId, type SeasonPins } from "./seasonalData";
import { SEASON_TITLE } from "./seasonTitles";
import type { Track } from "./libraryData";
import { CheckPicker } from "./CheckPicker";

type Props = {
  tracks: Track[];
  pins: SeasonPins;
  onApply: (choices: ReadonlyMap<SeasonId, boolean>) => void; // チェックを変えた季節だけ（true = 棚に足す／false = 足したのを取り消す）
  onClose: () => void; // 何も変えずに閉じる
};

export function SeasonPicker({ tracks, pins, onApply, onClose }: Props) {
  const [choices, setChoices] = useState<ReadonlyMap<SeasonId, boolean>>(new Map()); // 「決定」を押すまでは、ここに持つだけ
  const items = SEASONS.map((season) => {
    const states = tracks.map((track) => seasonState(pins, season.id, track));
    return {
      key: season.id,
      label: t(SEASON_TITLE[season.id]),
      states: states.map((state) => state !== "none"),
      locked: states.every((state) => state === "auto") ? t("season.pickerAuto") : undefined,
    };
  });
  return <CheckPicker title={t("season.pickerTitle")} action={t("season.confirm")} tracks={tracks} items={items} choices={choices} onChoices={setChoices}
    onApply={() => onApply(choices)} onClose={onClose} />;
}

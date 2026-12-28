// 季節・行事の名前（追加先を選ぶ窓・設定の一覧・通知で使う）と、ホームとページに出す日替わりの見出し
import { currentLocale, t } from "../i18n";
import type { MessageKey } from "../i18n/messages";
import type { SeasonId, SeasonPick } from "./seasonalData";

export const SEASON_TITLE: Record<SeasonId, MessageKey> = {
  christmas: "season.christmas", valentine: "season.valentine",
  spring: "season.spring", rainy: "season.rainy",
  tanabata: "season.tanabata", summer: "season.summer", endsummer: "season.endsummer",
  autumn: "season.autumn", halloween: "season.halloween", winter: "season.winter",
};

// 日替わりの見出しは日本語だけ。ほかの言語では、季節の名前を出す
export const seasonHeading = ({ season, heading }: SeasonPick) => (currentLocale() === "ja" ? heading : t(SEASON_TITLE[season.id]));

// 季節かどうか（保存されている文字列を、安全に見分ける）
export const isSeasonId = (value: string): value is SeasonId => Object.prototype.hasOwnProperty.call(SEASON_TITLE, value);

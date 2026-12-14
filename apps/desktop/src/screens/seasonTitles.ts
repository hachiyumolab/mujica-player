// 季節・行事の名前（棚の見出し、追加先を選ぶ窓、設定の一覧で共通に使う）
import type { MessageKey } from "../i18n/messages";
import type { SeasonId } from "./seasonalData";

export const SEASON_TITLE: Record<SeasonId, MessageKey> = {
  christmas: "season.christmas", newyear: "season.newyear", valentine: "season.valentine", graduation: "season.graduation",
  sakura: "season.sakura", spring: "season.spring", rainy: "season.rainy", junebride: "season.junebride",
  tanabata: "season.tanabata", summer: "season.summer", endsummer: "season.endsummer", tsukimi: "season.tsukimi",
  autumn: "season.autumn", halloween: "season.halloween", winter: "season.winter",
};

// 季節かどうか（保存されている文字列を、安全に見分ける）
export const isSeasonId = (value: string): value is SeasonId => Object.prototype.hasOwnProperty.call(SEASON_TITLE, value);

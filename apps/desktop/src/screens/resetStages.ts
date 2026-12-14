// リセットの確認の段（項目ごとは 3 段、すべては 4 段）と、項目ごとの文言。画面（ResetSettings.tsx）から分けて、テストできるようにしてある
import { t } from "../i18n";
import type { MessageKey } from "../i18n/messages";

export type ItemId = "history" | "lists" | "past" | "game" | "settings" | "all";

// 項目ごとの文言（名前・一覧の説明・最初の確認の説明）
export const TEXT: Record<ItemId, { name: MessageKey; note: MessageKey; message: MessageKey }> = {
  history: { name: "ref.history", note: "reset.history.note", message: "reset.history.message" },
  lists: { name: "reset.lists.name", note: "reset.lists.note", message: "reset.lists.message" },
  past: { name: "ref.past", note: "reset.past.note", message: "reset.past.message" },
  game: { name: "reset.game.name", note: "reset.game.note", message: "reset.game.message" },
  settings: { name: "settings.title", note: "reset.settings.note", message: "reset.settings.message" },
  all: { name: "reset.all.name", note: "reset.all.note", message: "reset.all.message" },
};
export const ITEMS: ItemId[] = ["history", "lists", "past", "game", "settings"];

export type Stage = { title: string; message: string; confirmLabel: string; typeWord?: string };

/** 確認の段（項目ごとは 3 段、すべては 4 段） */
export function stagesOf(id: ItemId): Stage[] {
  const name = t(TEXT[id].name);
  const stages: Stage[] = [
    { title: t("reset.title", { name }), message: t(TEXT[id].message), confirmLabel: t("reset.continue") },
    { title: t("reset.again.title"), message: t("reset.again.message", { name }), confirmLabel: t("reset.again.confirm") },
  ];
  if (id === "all") stages.push({ title: t("reset.last.title"), message: t("reset.last.message"), confirmLabel: t("reset.continue") });
  const word = t(id === "all" ? "reset.allWord" : "reset.word");
  stages.push({ title: t("reset.type.title"), message: t("reset.type.message", { name, word }), confirmLabel: t("reset.run"), typeWord: word });
  return stages;
}


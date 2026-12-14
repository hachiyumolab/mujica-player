// 設定「データ」の一番下：リセット。消したデータは元に戻せないので、確認を何段にも重ねる。
//   ・項目ごとのリセット：説明 → 本当にいいか → 言葉を入力（3 段）
//   ・すべてを初期化：説明 → 本当にいいか → もう一度 → 言葉を入力（4 段）
// 消す中身は、項目ごとの関数に分けてある（ゲームの記録はサーバーの記録も消す。くわしくは docs/reset-spec.md）。
import { useState } from "react";
import { resetGame } from "../game/gameSync";
import { resetListeningHistory, resetProfileData } from "../listening/listeningStore";
import { useLibrary } from "../library/LibraryContext";
import { t } from "../i18n";
import { ConfirmDialog } from "./ConfirmDialog";
import { clearSettings, RESUME_KEY } from "./settingsReset";
import { ITEMS, stagesOf, TEXT, type ItemId } from "./resetStages";

export function ResetSettings() {
  const { listeningScope } = useLibrary();
  const [flow, setFlow] = useState<{ id: ItemId; stage: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  // 1 項目を消す。設定は、読み込み直して初期値にするので、ここでは消すだけ
  async function runOne(id: Exclude<ItemId, "all">) {
    if (id === "history") await resetListeningHistory();
    else if (id === "lists") await resetProfileData({ lists: true });
    else if (id === "past") await resetProfileData({ past: true });
    else if (id === "game") await resetGame(listeningScope);
    else clearSettings();
  }

  async function run(id: ItemId) {
    setFlow(null);
    setBusy(true);
    setMessage(null);
    const name = t(TEXT[id].name);
    let step: ItemId = id;
    try {
      if (id === "all") {
        // サーバーに頼むゲームの記録を先に行う。つながらなければ、何も消さずに終える
        for (const each of ["game", "history", "lists", "past"] as const) { step = each; await runOne(each); }
        try { localStorage.removeItem(RESUME_KEY); } catch { /* 保存領域が使えなければ、そのまま */ }
        clearSettings();
      } else {
        await runOne(id);
      }
      const reload = id === "settings" || id === "all";
      setMessage({ text: reload ? t("reset.doneReload", { name }) : t("reset.done", { name }), ok: true });
      // 設定は、メモリ上の状態も含めて作り直すため、アプリを読み込み直す
      if (reload) window.setTimeout(() => window.location.reload(), 1500);
    } catch {
      setMessage({ text: step === "game" ? t("reset.gameFailed") : t("reset.failed", { name: t(TEXT[step].name) }), ok: false });
    } finally {
      setBusy(false);
    }
  }

  const stages = flow ? stagesOf(flow.id) : [];
  const current = flow ? stages[flow.stage] : undefined;

  return (
    <section className="set-section" aria-labelledby="reset-heading">
      <div className="set-section-heading">
        <h2 id="reset-heading">{t("reset.heading")}</h2>
      </div>
      <p className="set-note">{t("reset.lead")}</p>
      <div className="set-pref-list">
        {[...ITEMS, "all" as const].map((id) => (
          <div className="set-pref-row" key={id}>
            <span className="set-switch-copy">
              <span className="set-label">{id === "all" ? t("reset.allButtonLabel") : t(TEXT[id].name)}</span>
              <span className="set-switch-description">{t(TEXT[id].note)}</span>
            </span>
            <button type="button" className="btn" disabled={busy} onClick={() => setFlow({ id, stage: 0 })}>
              {t("reset.button")}
            </button>
          </div>
        ))}
      </div>
      {message && <p className={`set-msg ${message.ok ? "ok" : "ng"}`} role="status">{message.text}</p>}
      {flow && current && (
        <ConfirmDialog
          key={`${flow.id}-${flow.stage}`}
          title={current.title}
          message={current.message}
          confirmLabel={current.confirmLabel}
          typeWord={current.typeWord}
          typeLabel={t("reset.type.label")}
          onConfirm={() => (flow.stage + 1 < stages.length ? setFlow({ id: flow.id, stage: flow.stage + 1 }) : void run(flow.id))}
          onCancel={() => setFlow(null)}
        />
      )}
    </section>
  );
}

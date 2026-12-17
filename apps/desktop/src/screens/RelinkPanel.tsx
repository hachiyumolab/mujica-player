// 「移動先を探す」の結果：同じファイル名の候補と、パスを手で入力する欄。ライブラリと、設定の「データ」で使う。
import { useState } from "react";
import type { RelinkCandidates } from "../qiDrive/client";
import { formatSize } from "../qiDrive/paths";
import { t } from "../i18n";

type Props = {
  title: string; // 曲名
  result: RelinkCandidates;
  busy: boolean;
  onPick: (path: string) => void;
  onClose: () => void;
};

export function RelinkPanel({ title, result, busy, onPick, onClose }: Props) {
  const [path, setPath] = useState("");
  return (
    <section className="lib-relink" aria-label={t("lib.relinkSection")}>
      <div className="lib-relink-head">
        <div>
          <strong>{t("lib.relinkTitle", { title })}</strong>
          <div className="lib-relink-note">
            {result.items.length === 0
              ? t("lib.relinkNone")
              : t(result.truncated ? "lib.relinkCandidatesTruncated" : "lib.relinkCandidates")}
          </div>
        </div>
        <button type="button" className="btn" onClick={onClose}>
          {t("lib.close")}
        </button>
      </div>
      {result.items.length > 0 && (
        <ul className="lib-relink-list">
          {result.items.map((c) => (
            <li key={c.path} className="lib-relink-item">
              <span className="lib-relink-path">{c.path}</span>
              <span className="lib-relink-meta">
                {formatSize(c.size)}
                {c.size_matches ? t("lib.sizeMatch") : ""}
                {c.already_registered ? t("lib.alreadyRegistered") : ""}
              </span>
              <button type="button" className="btn" disabled={busy} onClick={() => onPick(c.path)}>
                {t("lib.fixHere")}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="lib-relink-manual"
        onSubmit={(e) => {
          e.preventDefault();
          onPick(path.trim());
        }}
      >
        <input
          placeholder={t("lib.pathPlaceholder")}
          aria-label={t("lib.pathAria")}
          value={path}
          onChange={(e) => setPath(e.target.value)}
        />
        <button type="submit" className="btn" disabled={busy || !path.trim()}>
          {t("lib.fixToPath")}
        </button>
      </form>
    </section>
  );
}

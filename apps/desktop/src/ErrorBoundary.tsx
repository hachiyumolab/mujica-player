// 画面の描画中に例外が起きたときの受け皿。
// これが無いと、React が画面をすべて外してしまい、真っ白のまま操作できなくなる
import { Component, type ReactNode } from "react";
import { t } from "./i18n";

type State = { error: Error | null };

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="empty" role="alert">
        <h2>{t("app.crashTitle")}</h2>
        <p>{t("app.crashBody")}</p>
        <button type="button" className="btn primary" onClick={() => window.location.reload()}>{t("app.crashReload")}</button>
        {/* 原因を伝えてもらえるように、例外の文を小さく見せる */}
        <details>
          <summary>{t("app.crashDetail")}</summary>
          <p>{error.message}</p>
        </details>
      </div>
    );
  }
}

// 操作の結果を知らせる小さな通知（少しすると消える）。プレイリストに曲を入れたときなどは、そのプレイリストを開く「表示」を付ける。
// 通知のどこを押しても移るようにはしない（消そうとして触っただけで、ページが変わるため）
import { CloseIcon, WarningIcon } from "./icons";
import { t } from "./i18n";
import { useLibrary } from "./library/LibraryContext";
import { describeError } from "./qiDrive/errors";

// playlistId：曲を入れた・作ったプレイリスト。undo：削除などを元に戻す処理（あれば「元に戻す」を付ける）
export type Notice = { text: string; playlistId?: string; undo?: () => void; failed?: boolean };
export type Notify = (text: string, playlistId?: string, undo?: () => void, failed?: boolean) => void;

// 失敗の通知。警告の印を付け、読む前に消えないように、閉じるまで残す
export const notifyFailure = (notify: Notify, text: string, undo?: () => void) => notify(text, undefined, undo, true);

// 元に戻す処理を、続けて押されても 1 回だけ動かし、結果を通知する。失敗したら、もう一度押せるようにする
export function undoWith(restore: () => Promise<void>, notify: Notify): () => void;
export function undoWith(restore: (() => Promise<void>) | undefined, notify: Notify): (() => void) | undefined;
export function undoWith(restore: (() => Promise<void>) | undefined, notify: Notify): (() => void) | undefined {
  if (!restore) return undefined;
  let used = false;
  return () => {
    if (used) return;
    used = true;
    restore().then(
      () => notify(t("notice.restored")),
      (error) => notifyFailure(notify, t("notice.restoreFailed", { error: describeError(String(error)) }), undoWith(restore, notify)),
    );
  };
}

export function NoticeToast({ notice, openId, onOpen, onClose, className = "" }: {
  notice: Notice;
  openId: string | null; // いま開いているプレイリスト（同じものなら「表示」は出さない）
  onOpen: (playlistId: string) => void;
  onClose: () => void; // 「元に戻す」を押したら、先に閉じる（結果は、次の通知で知らせる）
  className?: string;
}) {
  const target = useLibrary().playlists.find(({ id }) => id === notice.playlistId);
  return (
    <div className={`toast ${notice.failed ? "failed" : ""} ${className}`} role={notice.failed ? "alert" : "status"}>
      {notice.failed && <WarningIcon className="toast-warn" />}
      {notice.failed ? <span className="toast-text">{notice.text}</span> : notice.text}
      {target && target.id !== openId && (
        <button type="button" className="link" aria-label={t("lib.open", { name: target.name })} onClick={() => onOpen(target.id)}>
          {t("notice.show")}
        </button>
      )}
      {notice.undo && <button type="button" className="link" onClick={() => { onClose(); notice.undo?.(); }}>{t("season.undo")}</button>}
      {notice.failed && <button type="button" className="toast-close" aria-label={t("lib.close")} title={t("lib.close")} onClick={onClose}><CloseIcon /></button>}
    </div>
  );
}

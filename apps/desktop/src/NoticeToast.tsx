// 操作の結果を知らせる小さな通知（少しすると消える）。プレイリストに曲を入れたときなどは、そのプレイリストを開く「表示」を付ける。
// 通知のどこを押しても移るようにはしない（消そうとして触っただけで、ページが変わるため）
import { t } from "./i18n";
import { useLibrary } from "./library/LibraryContext";

export type Notice = { text: string; playlistId?: string }; // playlistId：曲を入れた・作ったプレイリスト
export type Notify = (text: string, playlistId?: string) => void;

export function NoticeToast({ notice, openId, onOpen, className = "" }: {
  notice: Notice;
  openId: string | null; // いま開いているプレイリスト（同じものなら「表示」は出さない）
  onOpen: (playlistId: string) => void;
  className?: string;
}) {
  const target = useLibrary().playlists.find(({ id }) => id === notice.playlistId);
  return (
    <div className={`toast ${className}`} role="status">
      {notice.text}
      {target && target.id !== openId && (
        <button type="button" className="link" aria-label={t("lib.open", { name: target.name })} onClick={() => onOpen(target.id)}>
          {t("notice.show")}
        </button>
      )}
    </div>
  );
}

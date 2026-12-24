// 「プレイリストに追加」のボタン。押すと、追加先を選ぶメニューを開く。再生画面と、クイズの答え合わせ・結果で共通。
import { useCallback, useState, type Ref } from "react";
import { t } from "../i18n";
import { PlusIcon } from "../icons";
import { useLibrary } from "../library/LibraryContext";
import type { Notify } from "../NoticeToast";
import { TrackMenu } from "../screens/TrackMenu";
import { usePlaylistEntries } from "./usePlaylistEntries";

export function AddToPlaylistButton({ trackId, notify, onCreate, ref, wrap, className = "btn", iconOnly = false, title }: {
  trackId: string;
  notify: Notify;
  onCreate: (id: string) => void; // 「新規プレイリスト」を選んだとき
  ref?: Ref<HTMLButtonElement>;
  wrap?: string; // 外側の枠の class
  className?: string;
  iconOnly?: boolean; // ＋だけのボタン（名前は、読み上げと吹き出しに使う）
  title?: string;
}) {
  const { byId, loading } = useLibrary();
  const playlistEntries = usePlaylistEntries(notify);
  const [menu, setMenu] = useState<{ x: number; y: number; opener: HTMLElement } | null>(null);
  const entry = byId.get(trackId);
  const id = entry?.track.id ?? trackId;
  const opener = menu?.opener;
  const closeMenu = useCallback(() => {
    setMenu(null);
    if (document.activeElement?.closest('[role="menu"]')) opener?.focus();
  }, [opener]);

  return (
    <div className={wrap} onKeyDown={(event) => { if (menu && event.key === "Tab") closeMenu(); }}>
      <button
        ref={ref}
        type="button"
        className={className}
        aria-label={iconOnly ? t("now.addToPlaylist") : undefined}
        title={title ?? t("now.addToPlaylist")}
        aria-haspopup="menu"
        aria-expanded={!!menu}
        disabled={!entry || loading}
        onClick={(event) => {
          if (menu) {
            closeMenu();
            return;
          }
          const bounds = event.currentTarget.getBoundingClientRect();
          setMenu({ x: bounds.left, y: bounds.bottom + 4, opener: event.currentTarget });
        }}
      >
        <PlusIcon />{!iconOnly && t("now.addToPlaylist")}
      </button>
      {menu && <TrackMenu {...menu} anchor entries={playlistEntries([id], () => onCreate(id))} onClose={closeMenu} />}
    </div>
  );
}

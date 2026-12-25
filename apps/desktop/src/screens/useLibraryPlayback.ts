// 一覧から聴く操作。曲をキューの形にして、プレーヤーに渡す（再生・シャッフル・次に再生・最後に追加）
import { useCallback } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { t } from "../i18n";
import { burstDopaGlitter } from "../dopagakiBus";
import { useLibrary } from "../library/LibraryContext";
import { getStreamQuality } from "../library/streamQuality";
import type { Notify } from "../NoticeToast";
import { usePlayer, type QueueItem } from "../player/PlayerContext";
import type { CollectionAction } from "./CollectionPlayback";
import { audioUrl, type Track } from "./libraryData";
import type { SeasonId } from "./seasonalData";
import { silentWavBytes } from "./silentWav";
import type { Point } from "./useRowSwipe";

export type LibraryPlayback = ReturnType<typeof useLibraryPlayback>;

// 運ぶ曲の呼び名（1 曲なら曲名、まとめてなら曲数）
export const tracksLabel = (list: Track[]) => (list.length === 1 ? list[0].title : t("common.songCount", { count: list.length }));

export function useLibraryPlayback({ baseUrl, artOf, playable, localPaths, season, allSongs, notify }: {
  baseUrl: string;
  artOf: (id: string, hasCover: boolean) => string | null;
  playable: (track: Track) => boolean;
  localPaths: ReadonlyMap<string, string>; // 端末にある曲の場所
  season: SeasonId | undefined; // 季節の曲のページを見ているときの、その季節（流した曲に、ホームのカードと同じ印を付ける）
  allSongs: Track[] | null; // 「曲」の一覧をそのまま見せているときの、その並び。これを流したときだけ「全曲」として扱う
  notify: Notify;
}) {
  const player = usePlayer();
  const { byId, listeningScope, marks } = useLibrary();

  // 曲をキューの形にする。音声の場所は、参照先と端末の保存状況で決める
  const toItems = useCallback((list: Track[], art = artOf): QueueItem[] => list.map((track) => ({
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album,
    durationSec: track.durationSec,
    art: art(track.id, track.hasCover),
    listening: { scope: listeningScope, track: {
      id: track.id, contentHash: track.contentHash, title: track.title, artist: track.artist, album: track.album, albumArtist: track.albumArtist, genre: track.genre,
    } },
    src: () => {
      const path = localPaths.get(track.id);
      if (path) return convertFileSrc(path);
      const server = byId.get(track.id)?.server;
      if (server) return audioUrl(baseUrl, server.id, getStreamQuality()); // 鳴らすときの設定で決める
      // デモ：曲の長さだけの無音を流す（再生・一時停止・シークは本物と同じに動く）
      return URL.createObjectURL(new Blob([silentWavBytes(track.durationSec || 1)], { type: "audio/wav" }));
    },
  })), [artOf, baseUrl, byId, listeningScope, localPaths]);
  const toQueue = useCallback((list: Track[]) => toItems(list.filter(playable)), [toItems, playable]);
  // 今のページから流す並び（季節の印を付ける）
  const toPageQueue = useCallback((list: Track[], of = season) => toQueue(list).map((item) => ({ ...item, season: of })), [toQueue, season]);

  // 一覧の i 番目から再生する（同じ曲を選び直したときも、頭から流し直す）
  function playFrom(list: Track[], i: number) {
    const track = list[i];
    if (!track) return;
    if (!playable(track)) {
      notify(t("lib.cantPlayHere"));
      return;
    }
    player.requestQueue(toPageQueue(list), list.slice(0, i).filter(playable).length, undefined, list === allSongs);
  }

  function playFirst(list: Track[]) {
    const index = list.findIndex(playable);
    if (index >= 0) playFrom(list, index);
    else notify(t("lib.nothingPlayable"));
  }

  // シャッフルを切って、並びのまま流す。reasons は、発見で混ぜた曲に付ける理由
  function playInOrder(list: Track[], reasons?: ReadonlyMap<string, string>) {
    const items = toQueue(list).map((item) => {
      const discoveryReason = reasons?.get(item.id);
      return discoveryReason ? { ...item, discoveryReason } : item;
    });
    if (items.length) player.requestQueue(items, 0, "straight");
    else notify(t("lib.nothingPlayable"));
  }

  // 一覧やまとまりを、まるごと流す・キューに入れる。全曲のシャッフルだけは、イマイチの曲から始めない
  // outside：サイドバーなど、今のページの外からの操作。季節の印は付けず、結果は渡された通知で知らせる
  function playCollection(action: CollectionAction, list: Track[], outside?: Notify) {
    const say = outside ?? notify;
    const all = list === allSongs;
    const items = outside ? toQueue(list) : toPageQueue(list);
    if (items.length === 0) {
      outside?.(t("lib.nothingPlayable"));
      return;
    }
    if (action === "shuffle") {
      const candidates = items.flatMap((item, index) => !all || !marks.dislike.has(item.id) ? [index] : []);
      if (candidates.length === 0) return;
      player.requestQueue(items, candidates[Math.floor(Math.random() * candidates.length)], "shuffle", all);
    } else if (action === "play" || !player.current) {
      player.requestQueue(items, 0, "straight", action === "play" && all);
    } else if (action === "next") {
      player.playNext(items);
      say(t("lib.queuedNext", { count: items.length }));
    } else {
      player.addToQueue(items);
      say(t("lib.queuedEnd", { count: items.length }));
    }
  }

  // 選んだ曲や払った行の曲をキューへ（next が真なら次に再生、偽なら最後）。入れたら true
  function queueTracks(list: Track[], next: boolean, from?: Point): boolean {
    const items = toQueue(list);
    if (!items.length) {
      notify(t("lib.selectionUnplayable"));
      return false;
    }
    if (next) player.playNext(items);
    else player.addToQueue(items);
    notify(t(next ? "lib.queuedNext" : "lib.queuedEnd", { count: items.length }));
    // 指で払って入れたときは、曲が払った場所からプレーヤーへ飛んでいく（D.P.G.K.モード）
    if (from) burstDopaGlitter({ kind: next ? "queue-next" : "queue-last", ...from, label: tracksLabel(list), row: document.querySelector(".player") });
    return true;
  }

  return { toItems, toQueue, toPageQueue, playFrom, playFirst, playInOrder, playCollection, queueTracks };
}

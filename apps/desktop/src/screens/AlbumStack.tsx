// ジャケットが何種類もあるアルバムやプレイリストの、重ねた絵（アルバムの一覧・プレイリスト・ホームで同じものを使う）。
// 置く場所は呼ぶ側のボタンで、そのボタンに stack のクラスを付ける。見た目は Library.css の lib-stack-card
import type { CSSProperties } from "react";
import { stackLayout } from "./coverStack";
import { pickCovers, type Album } from "./libraryData";
import { t } from "../i18n";

// 重ねる絵の URL（先頭が表の 1 枚）。1 種類しかない、または絵が 2 枚そろわないアルバムは空
export function albumStackOf(album: Album, seed: number, artOf: (id: string, hasCover: boolean) => string | null): string[] {
  if (album.coverTrackIds.length < 2) return [];
  const urls = pickCovers(album.coverTrackIds, seed, album.key).map((id) => artOf(id, true)).filter((url): url is string => url !== null);
  return urls.length > 1 ? urls : [];
}

// 重ねた絵。stack の先頭が表の 1 枚。salt は、並びのばらつき方を決める名前（アルバムやプレイリストごとに違う並びにする）
export function CoverStack({ stack, seed, salt }: { stack: string[]; seed: number; salt: string }) {
  const layout = stackLayout(stack.length, seed, salt);
  return (
    <>
      {/* 奥から手前の順に描く。depth 0 が表の 1 枚 */}
      {stack.map((src, depth) => ({ src, depth, card: layout[depth] })).reverse().map(({ src, depth, card }) => (
        <span key={src} className={depth === 0 ? "lib-stack-card front" : "lib-stack-card"}
          style={{
            "--depth": depth,
            "--left": `${card.left * 100}%`, "--bottom": `${card.bottom * 100}%`, "--size": `${card.size * 100}%`,
            "--tilt": `${card.tilt}deg`,
            "--spread-x": `${card.spreadX * 100}%`, "--spread-y": `${card.spreadY * 100}%`,
            "--spread-tilt": `${card.spreadTilt}deg`, "--spread-scale": card.spreadScale,
          } as CSSProperties}>
          <img src={src} alt="" loading="lazy" draggable={false} />
        </span>
      ))}
    </>
  );
}

export function AlbumStack({ album, stack, seed }: { album: Album; stack: string[]; seed: number }) {
  return (
    <>
      <CoverStack stack={stack} seed={seed} salt={album.key} />
      <span className="lib-stack-count" aria-hidden="true">{t("lib.kindsBadge", { kinds: album.coverTrackIds.length })}</span>
    </>
  );
}

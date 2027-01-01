// 横に持ったスマホの判定：タブレット・縦向き・パソコンの低い窓を、取り違えない
import { test } from "node:test";
import assert from "node:assert/strict";

// 指の端末かどうかは読み込んだときに決まるので、端末ごとに読み込み直す
async function device(touch: boolean) {
  let [width, height] = [0, 0];
  const matchMedia = (query: string) => {
    if (query === "(hover: none)") return { matches: touch };
    assert.equal(query, "(orientation: landscape) and (max-height: 500px)");
    return { matches: width > height && height <= 500 };
  };
  Object.assign(globalThis, { window: { matchMedia } });
  const { phoneLandscape } = await import(`./device.ts?touch=${touch}`) as typeof import("./device");
  return (size: [number, number]) => {
    [width, height] = size;
    return phoneLandscape();
  };
}

test("横に持ったスマホだけを、再生画面の横の並びにする", async () => {
  const phone = await device(true);
  for (const size of [[568, 320], [667, 375], [844, 390], [956, 440]] as [number, number][]) assert.equal(phone(size), true, size.join("x"));
  for (const size of [[390, 844], [820, 1180], [1180, 820]] as [number, number][]) assert.equal(phone(size), false, size.join("x"));
  const desktop = await device(false);
  assert.equal(desktop([900, 500]), false);
});

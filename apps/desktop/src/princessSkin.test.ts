import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { motifOf } from "./dopagakiBackdrop";
import { createDrifters } from "./dopagakiDrifters";
import { THEME_CHOICES } from "./themes";

test("プリンセスは専用の着せ替えになり、4 種類のものが順に漂う", () => {
  assert.equal(motifOf("princess"), "princess");
  const at = createDrifters(() => 0.5);
  const kinds = new Set<string>();
  for (let time = 0; time < 60000; time += 100) for (const drifter of at("princess", time, 100)) kinds.add(drifter.kind);
  assert.deepEqual([...kinds], ["heart", "ribbon", "tiara", "slipper"]);
});

// 色の付いたスキンの文字は、どの面の上でも読める濃さにする（WCAG の 4.5 以上）
test("プリンセスの文字の色は、ライトでもダークでも読める", () => {
  assert.ok(THEME_CHOICES.includes("princess"));
  const css = readFileSync(new URL("./index.css", import.meta.url), "utf8");
  const light = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
    return (high + 0.05) / (low + 0.05);
  };
  for (const tone of ["light", "dark"]) {
    const rules = [...css.matchAll(new RegExp(`\\[data-theme="princess"\\]\\[data-tone="${tone}"\\] \\{([^}]*)\\}`, "g"))].map((m) => m[1]).join("");
    const color = (name: string) => {
      const value = new RegExp(`--${name}: (#[0-9a-f]{6});`).exec(rules)?.[1];
      assert.ok(value, `${tone} --${name}`);
      return value;
    };
    for (const text of ["text", "text-muted", "text-faint", "accent", "link"])
      for (const face of ["bg", "surface", "surface-raised", "field"])
        assert.ok(contrast(color(text), color(face)) >= 4.5, `${tone} ${text} / ${face}`);
    for (const fill of ["accent", "accent-hover", "accent-active", "dpgk-btn-2", "dpgk-btn-3"])
      assert.ok(contrast(color("text-on-accent-button"), color(fill)) >= 4.5, `${tone} ボタン ${fill}`);
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import { beatPulse } from "./stage";

test("拍の弾みは、小節の頭から数えて拍ごとに強くなる", () => {
  for (const beat of [-3, 0, 1, 7]) assert.ok(Math.abs(beatPulse(0.3 + beat * 0.5 + 1e-9, 120, 0.3) - 1) < 1e-6);
  assert.ok(beatPulse(0.3 + 0.49, 120, 0.3) < 0.1);
});

test("速い曲でも、1 秒に 3 回を超えて明滅しない", () => {
  for (const bpm of [60, 128, 150, 151, 200, 300]) {
    let peaks = 0;
    for (let i = 1; i < 10000; i += 1) if (beatPulse(i / 1000, bpm, 0) - beatPulse((i - 1) / 1000, bpm, 0) > 0.3) peaks += 1;
    assert.ok(peaks / 10 <= 3, `${bpm} BPM で 1 秒に ${peaks / 10} 回`);
  }
});

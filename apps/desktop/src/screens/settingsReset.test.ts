// 「設定を初期値に戻す」が、設定だけを消して、データを消さないことを確かめる
import assert from "node:assert/strict";
import test from "node:test";
import { clearSettings, isSettingKey, SETTING_KEYS } from "./settingsReset";

function memoryStorage(initial: Record<string, string>) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    get length() { return map.size; },
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (key: string) => void map.delete(key),
  };
}

test("設定の保存項目だけを消す", () => {
  const storage = memoryStorage({
    "mujica.theme": "dark", "mujica.volume": "0.3", "mujica.view.albums": "{}", "mujica.view.tracks": "{}", "mujica.dopagaki": "{}",
    // 消してはいけないもの
    "mujica.baseUrl": "http://example.invalid", "mujica.game.records": "{}", "mujica.game.board": "{}", "mujica.game.epoch": "{}",
    "mujica.serverBackupAuto": "1", "mujica.serverBackupExportedAt": "1", "mujica.playlistOrder.x": "[]", "mujica.catalog.x": "{}",
    "mujica.pending.x": "[]", "mujica.resume": "{}", "mujica.recent.server": "[]", "他のアプリの項目": "1",
  });
  assert.equal(clearSettings(storage), 5);
  assert.deepEqual([...storage.map.keys()].sort(), [
    "mujica.baseUrl", "mujica.catalog.x", "mujica.game.board", "mujica.game.epoch", "mujica.game.records", "mujica.pending.x",
    "mujica.playlistOrder.x", "mujica.recent.server", "mujica.resume", "mujica.serverBackupAuto", "mujica.serverBackupExportedAt", "他のアプリの項目",
  ].sort());
});

test("何も無ければ 0 件。2 回続けても同じ", () => {
  const storage = memoryStorage({ "mujica.baseUrl": "x" });
  assert.equal(clearSettings(storage), 0);
  assert.equal(clearSettings(storage), 0);
  assert.equal(storage.map.size, 1);
});

test("一覧の項目は、データの項目と重ならない", () => {
  for (const key of SETTING_KEYS) {
    assert.ok(isSettingKey(key));
    assert.ok(!/baseUrl|records|board|epoch|catalog|pending|playlistOrder|serverBackup|resume|recent/.test(key), key);
  }
});

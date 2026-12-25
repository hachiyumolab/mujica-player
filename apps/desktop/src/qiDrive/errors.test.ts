// Mujica API のエラー文の見分け方のテスト。実行: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { describeError, failureList, isConnectionError, isPlaylistChanged } from "./errors.ts";

test("つながらないエラー：Rust 側の「接続できません」の文を見分ける", () => {
  assert.equal(isConnectionError("Mujica API に接続できません: error sending request for url (http://100.64.0.1:3920/api/v1/health)"), true);
  assert.equal(isConnectionError("Error: Mujica API に接続できません: timed out"), true);
});

test("つながらないエラー：応答が返ってきた失敗や、URL の誤りは含めない", () => {
  assert.equal(isConnectionError("Mujica API の応答が失敗しました（HTTP 404）"), false);
  assert.equal(isConnectionError("接続先の URL が正しくありません: relative URL without a base"), false);
});

test("画面に出す文：「Error: 」とエラーの種類を出さない。文の中の括弧は残す", () => {
  assert.equal(describeError("Error: プレイリストが見つかりません（not_found）"), "プレイリストが見つかりません");
  assert.equal(describeError("Mujica API の応答が失敗しました（HTTP 404）"), "Mujica API の応答が失敗しました（HTTP 404）");
});

test("ほかの端末が先に変えていたエラー：種類で見分ける", () => {
  assert.equal(isPlaylistChanged("Error: プレイリストがほかの端末で変更されました。もう一度お試しください（playlist_changed）"), true);
  assert.equal(isPlaylistChanged("プレイリストが見つかりません（not_found）"), false);
});

test("エラー文：英語の詳しい内容は出さず、分かる文にする", () => {
  assert.equal(describeError("Mujica API に接続できません: error sending request for url (http://example.test/)"), "サーバーに接続できません");
  assert.equal(describeError("TypeError: Failed to fetch"), "サーバーに接続できません");
  assert.equal(describeError("プレイリストを操作できません: database or disk is full（storage_error）"), "空き容量が不足しています");
  assert.equal(describeError("プレイリストを操作できません: near \"x\": syntax error"), "プレイリストを操作できません");
  assert.equal(describeError("Error: HTTP 500"), "しばらくしてから、もう一度お試しください");
  assert.equal(describeError("同じ名前があります：朝のしたく"), "同じ名前があります：朝のしたく");
});

test("失敗した項目は、3 件までを並べる", () => {
  assert.equal(failureList(["a", "b"]), "a / b");
  assert.equal(failureList(["a", "b", "c", "d"]), "a / b / c …");
});

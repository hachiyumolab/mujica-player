import assert from "node:assert/strict";
import { test } from "node:test";
import { parseLrc, tidyLyrics } from "./lyricsText";
import { localPathOf } from "./profileStore";

test("改行の書き方をそろえ、前後の空行だけを除く", () => {
  assert.equal(tidyLyrics("\r\n\n　はじめの行\r\n二行目\r\r次の段  \n\n"), "　はじめの行\n二行目\n\n次の段");
});

test("歌詞が無い曲と、空白だけの曲は null にする", () => {
  for (const text of [null, "", " \r\n　\n "]) assert.equal(tidyLyrics(text), null);
});

test("端末のファイルを指す URL だけから、ファイルの場所を取り出す", () => {
  assert.equal(localPathOf("asset://localhost/%2FMusic%2Fa%20b.flac"), "/Music/a b.flac");
  assert.equal(localPathOf("http://asset.localhost/C%3A%5CMusic%5Ca.mp3"), "C:\\Music\\a.mp3");
  assert.equal(localPathOf("http://mujica.test/api/v1/library/tracks/1/audio"), null);
  assert.equal(localPathOf("blob:http://localhost/1"), null);
});

test("LRC は時刻順の行になり、時刻の無い歌詞は null", () => {
  assert.deepEqual(parseLrc("[ti:架空の曲]\n[00:12.50]二行目\n[00:01.00][01:00:05]<00:01.20>くり返し\n[00:20]"), [
    { time: 1, text: "くり返し" },
    { time: 12.5, text: "二行目" },
    { time: 20, text: "" },
    { time: 60.05, text: "くり返し" },
  ]);
  assert.deepEqual(parseLrc("[offset:+500]\n[00:10.000]早め"), [{ time: 9.5, text: "早め" }]);
  assert.equal(parseLrc("はじめの行\n[サビ]\n二行目"), null);
});

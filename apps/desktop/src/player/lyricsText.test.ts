import assert from "node:assert/strict";
import { test } from "node:test";
import { tidyLyrics } from "./lyricsText";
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

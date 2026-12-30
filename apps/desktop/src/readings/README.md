# 検索の読みの表

検索で、漢字の読みと英語のカタカナ読みを調べるための表。`scripts/readings/build.py` で作る（手で書き換えない）。Android も同じファイルを使う。

| ファイル | 内容 | 元の辞書 | ライセンス |
|---|---|---|---|
| `kanji.txt` | 漢字 1 字ごとの読みと、字の読みをつないでも作れない熟語。`*` は人名だけに使う読み | KANJIDIC2、JMdict（[EDRDG](https://www.edrdg.org/edrdg/licence.html)） | CC BY-SA 4.0 |
| `english.txt` | 英単語の音（`sounds.txt` の番号）と、決まったカタカナの書き方 | [CMU Pronouncing Dictionary](https://github.com/cmusphinx/cmudict)、JMdict | CC BY-SA 4.0（CMU 分の条件は下記） |
| `sounds.txt` | ローマ字と、英語の音の番号ごとの、かなの候補 | このリポジトリで作成 | MIT |

`kanji.txt` と `english.txt` は、EDRDG の辞書を加工したものなので、このリポジトリの MIT ライセンスではなく CC BY-SA 4.0 に従う。
This product uses the KANJIDIC2 and JMdict dictionary files. These files are the property of the Electronic Dictionary Research and Development Group, and are used in conformance with the Group's licence.

## CMU Pronouncing Dictionary

```
Copyright (C) 1993-2015 Carnegie Mellon University. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.
   The contents of this file are deemed to be source code.

2. Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in
   the documentation and/or other materials provided with the
   distribution.

This work was supported in part by funding from the Defense Advanced
Research Projects Agency, the Office of Naval Research and the National
Science Foundation of the United States of America, and by member
companies of the Carnegie Mellon Sphinx Speech Consortium. We acknowledge
the contributions of many volunteers to the expansion and improvement of
this dictionary.

THIS SOFTWARE IS PROVIDED BY CARNEGIE MELLON UNIVERSITY ``AS IS'' AND
ANY EXPRESSED OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
PURPOSE ARE DISCLAIMED.  IN NO EVENT SHALL CARNEGIE MELLON UNIVERSITY
NOR ITS EMPLOYEES BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

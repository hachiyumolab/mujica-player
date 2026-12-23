# 引き継ぎ：リズムゲームの実装（2026-12-23）

別の担当（人・AI）が、続きから作れるようにまとめる。開発のルールは [`CLAUDE.md`](../CLAUDE.md)（`AGENTS.md` より新しい）、要件は [`rhythm-game-spec.md`](rhythm-game-spec.md)。

## 依頼

PWA と Android で、リズムゲームを遊べるようにする。要件 15 章の未決の項目は、案のとおりにする（画面の名前は「リズムゲーム」、途中で失敗しない、途中のノーツを外すとコンボが切れる、効果音なし）。追加の依頼は、初回の待ち時間（サーバーでの譜面の作成と、端末の読み込み）をプログレスバーで表すこと。

## 進み具合

| 部分 | 状態 | 場所 |
|---|---|---|
| サーバーの譜面作成 | 完成（PR #271） | `server/src/rhythm/`、[backend.md](backend.md) の `…/chart` |
| 判定と得点 | 完成・テストあり | `apps/desktop/src/game/rhythm/judge.ts` |
| 描画 | 型チェックのみ。画面では未確認 | `game/rhythm/draw.ts`、`glyphs.ts` |
| 色のトークン | **未作成** | `draw.ts` が読む `--rg-*` を CSS に定義する |
| 遊ぶ画面・曲選び・調整・結果 | **未作成** | 下の「残りの作り方」 |
| 記録と同期 | **未作成** | 同上 |
| Android の入口 | **未作成** | 同上 |
| 14 言語の文言、CHANGELOG、マニュアル | **未作成** | |

## 残りの作り方（決めてある方針）

### PWA（`apps/desktop/src/game/rhythm/`）

- 入口：`game/gamePage.ts` に `{ name: "rhythm" }` を足し（親はゲームのホーム）、`screens/Game.tsx` のホームにカードを置く。
- 曲：`screens/Library.tsx` の `gameTracks` に `serverId: byId.get(q.id)?.server?.id ?? null` を足す。遊べるのは、サーバーの ID があり、60〜600 秒の曲。
- 譜面：`GET {base}/api/v1/library/tracks/{serverId}/chart`。`base` は PWA なら空、パソコン版はサーバーの URL（ふつうの `fetch` でよい）。待つ間は `…/chart/progress` を 0.5 秒おきに読む。返る形は `{ bpm, irregular, version, EASY, NORMAL, HARD, EXTREME }`、ノーツは `{ k: "tap"|"hold"|"slide", p: [[ミリ秒, レーン], …] }`。
- 音声：`track.src()` を全部読んでから始める（読んだ量を進み具合にする）。Web Audio で鳴らし、時刻は `AudioContext.currentTime` を基準にする。入力の時刻は `currentTime - (performance.now() - event.timeStamp) / 1000`。
- 判定：`createPlay(chart[難易度])` の `press` / `release` / `tick` を使う。返った `Hit` を `renderer.effect` に渡す。
- 描画：`createRenderer(canvas, ジャケット, 視差効果を減らす設定)`、`resize(幅, 高さ)`、毎フレーム `draw(frame)`。横の位置からレーンは `laneX`。
- 流れる速さ：難易度ごとの秒数（1.6 / 1.3 / 1.0 / 0.8）を、設定の倍率（0.7〜1.5）で割る。
- 画面：`document.body` への全画面のポータル。縦持ちなら CSS で 90 度回し、座標も回して読む（x = clientY、y = 画面の幅 − clientX）。`touch-action: none`。
- 遊ぶ前にプレーヤーを一時停止し、`document.documentElement.dataset.gamePlay` を付ける（`Game.tsx` の `Play` と同じ）。画面が隠れたら一時停止し、再開は 3 秒数えて 2 秒前から。戻る操作は `setBackGuard` で受ける。
- タイミング調整：0.6 秒おきの音を鳴らして 12 回押してもらい、ずれの中央値を保存する。5 ミリ秒刻みの手動の調整も置く。
- キーボード：S・D・F・J・K・L。
- 記録：`game/gameRecords.ts` の仕組みに載せる。置き場所は `[scope, "rhythm", 難易度, "曲のID:譜面の番号"].join("\u0001")`、`correct` = スコア、`answered` = 1,000,000、`planned` = 最大コンボ、`cleared` = フルコンボ。`ranksAbove` は、`rule` が `rhythm` のとき `correct` の大きいほうを上にする。これで同期・バックアップ・リセットが、サーバーの変更なしで効く。
- D.P.G.K. モード：ゲームの演出は `draw.ts` の中だけで描き、保存してある設定は読み書きしない（要件 10 章の「限界突破」は、これで満たす）。
- 入れていない演出：サビの始まり（譜面に区間の情報が無い）、FULL COMBO の全画面演出。

### Android

アプリの中で、サーバーの PWA を開く（ゲーム本体を 2 つ作らない）。

- 横画面固定（`sensorLandscape`）の Activity に WebView を置き、`{サーバーの URL}/?game=rhythm` を開く。JavaScript と DOM storage を有効にし、`mediaPlaybackRequiresUserGesture = false`。開くときに音楽の再生を止める。
- PWA 側は `?game=rhythm` でゲームを直接開く。閉じるボタンは `mujica://close` に移り、WebView 側で受けて終了する。
- 入口はホーム画面のカード。サーバーに接続しているときだけ出す。
- APK は、決まった鍵で署名する。配布とバージョンの変更は、利用者の許可が要る。

## 画面の文言（日本語）

| 画面 | 文言 |
|---|---|
| ゲームのカード | リズムゲーム／曲に合わせてノーツを叩きます |
| 曲を選ぶ | 曲名・アーティストで検索／曲名／アーティスト／ベストスコア／サーバーにある 1〜10 分の曲で遊べます |
| 難易度 | 難易度／ノーツの速さ／タイミング調整／ベストスコア／テンポが変わる曲です／スマートフォンは横向きに持って遊びます／スタート |
| 読み込み | 譜面を作成しています／曲を読み込んでいます／読み込めませんでした：{error}／もう一度 |
| 一時停止 | 一時停止中／再開／最初から／やめる |
| 結果 | スコア／最大コンボ／自己ベスト更新／もう一度／曲を変える |
| 調整 | 音に合わせて画面をタップしてください／あと {count} 回／調整値：{ms} ミリ秒／保存／やり直す／戻る |

## 確かめ方

- 画面：`cd apps/desktop && npx tsc --noEmit -p . && npm test && npm run build:pwa`
- サーバー：`cd server && cargo test`
- 画面の操作は、架空の曲を入れた手元のサーバーで、WebKit と Chromium を使って確かめる。書き換えの要求は、WebKit でも必ず試す（過去に、iPhone だけ全部断られた）。
- 実際の曲のファイル・曲名・画面写真は、リポジトリに入れない。

## ほかに残っていること

- Android アプリに無いもの（PWA とパソコン版だけに入れた）：スターの絞り込み、いいね・お気に入りのページの印、イヤホンが外れたあとの再生、プレイリストの「＋」と選択の操作、再生位置の線、「≡」とメニューの直し、歌詞の表示、削除の「元に戻す」。
- ログイン認証は、まだ決めていない。

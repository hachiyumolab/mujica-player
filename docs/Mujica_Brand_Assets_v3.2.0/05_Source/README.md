# 再生成手順 / Build notes

作業用コピーで実行してください。寸法の基準は 01_Master/Mujica_Icon.svg です。
Run in a working copy. Use the released SVG as the visual reference.

## 作図 / Artwork

Python 3、svgpathtools 1.7 以降、Inkscape CLI を使用します。Inkscape の実行ファイルに PATH を通し、05_Source で次を実行します。

    python -m pip install svgpathtools==1.8.0
    python Artwork/gap.py

出力は Artwork/build/Mujica_Icon.svg。geometry.py が基本形を描き、gap.py がバンドから音符の周囲を切り抜きます。曲線の制御点は source.json に収録しています。Inkscape の版によって小数点以下の丸めが変わる場合があります。
Run the commands above with Inkscape on PATH. Compare the output in Artwork/build with the master before release.

## アイコン / Icon exports

Node.js 24 を使用。出力先を作業用フォルダーに限定します。
The export script reads the approved SVG and writes PNG, ICO and ICNS files to the staging directory.

    npm install
    mkdir -p staging/01_Master staging/02_Icons/{PNG,Windows,macOS}
    cp ../01_Master/Mujica_Icon.svg staging/01_Master/
    node export.mjs staging

## 動画 / Motion

Bash、FFmpeg、Noto Sans CJK JP が必要です。上記の npm install 後に実行します。

    bash Motion/render.sh

出力先は Motion/build。11秒版は animate.mjs と paths.json、解説版は film.mjs と seq.json、cuts.txt、P.json を使用します。動画は今回の確定座標を収録しています。SVG の変更は自動では反映されません。作業用の静止画と章別動画は Motion 内に残ります。
Install FFmpeg and Noto Sans CJK JP. The script renders two MP4 files from the supplied paths and captions. Updating the SVG does not update these paths.

Motion/cuts.txt の各行は、秒数、工程番号、見出し、説明文の順です。工程番号は seq.json の先頭を 1 とし、カンマで結ぶと同時に、空白で区切ると順に描画します。

## 組み合わせロゴ / Lockups

上記の staging/01_Master に Wordmark をコピーして実行します。横組みと縦組みの明暗各版、黒地用シンボルを生成します。

    cp -r ../01_Master/Wordmark staging/01_Master/
    python lockups.py staging/01_Master

The script reads the master icon and outlined wordmarks. It writes four lockups and the transparent symbol into the staging directory.

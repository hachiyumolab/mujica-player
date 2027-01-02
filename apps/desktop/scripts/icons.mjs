// ブランド資料の原版から、アプリのアイコンを作る。使い方（apps/desktop で）: node scripts/icons.mjs
// Windows・Mac・PNG は資料の書き出しをそのまま使い、資料に無い Android・ホーム画面・iOS の分だけを原版の SVG から描く
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("../../..", import.meta.url).pathname;
const brand = join(root, "docs/Mujica_Brand_Assets_v3.2.0");
const tauri = join(root, "apps/desktop/src-tauri/icons");
const pwa = join(root, "apps/desktop/pwa/icons");
const assets = join(root, "apps/desktop/src/assets");
const res = join(root, "apps/android/app/src/main/res");
const tmp = mkdtempSync(join(tmpdir(), "mujica-icons-"));

const master = readFileSync(join(brand, "01_Master/Mujica_Icon.svg"), "utf8");
const [, INK] = master.match(/<rect [^>]*fill="(#\w+)"/);
const art = master.slice(master.indexOf("/>") + 2, master.indexOf("</svg>"));
const path = Object.fromEntries([...art.matchAll(/<path id="(\w+)" fill="(#\w+)" d="([^"]+)"/g)].map(([, id, fill, d]) => [id, { fill, d }]));

// ロゴの文字の色（明るい背景用と暗い背景用）
const wordmarkOf = (ground) => readFileSync(join(brand, `01_Master/Wordmark/Mujica_Wordmark_on_${ground}.svg`), "utf8");
const inkOf = (ground) => wordmarkOf(ground).match(/<g fill="(#\w+)"/)[1];

// 描く範囲（原版の単位）。原版は 42 四方で、中心は (-9.5, -6)
const square = { x: -30.5, y: -27, size: 42 };
// 丸く切り抜かれるアイコンは、絵を囲む円（中心 (-9.28, -4.74)、半径 18.43）の中心に合わせる
const round = (size) => ({ x: -9.28 - size / 2, y: -4.74 - size / 2, size });
const ADAPTIVE = round(63); // Android の安全な範囲は、108 のうち直径 66 の円（63 なら半径 19.25 まで）
const MASKABLE = round(48); // Web の安全な範囲は、一辺の 40% の円（48 なら半径 19.2 まで）
const NOTIFICATION = { x: -27.4, y: -24.5, size: 36 }; // 通知の印は小さいので、余白を詰める

const svg = ({ x, y, size }, ground) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${size} ${size}" width="1024" height="1024">${ground}${art}</svg>`;
const fill = ({ x, y, size }) => `<rect x="${x}" y="${y}" width="${size}" height="${size}" fill="${INK}"/>`;
const circle = ({ x, y, size }) => `<circle cx="${x + size / 2}" cy="${y + size / 2}" r="${size / 2}" fill="${INK}"/>`;

// SVG を、指定した大きさの PNG にする。outputs は { 大きさ: 置き場所 }
function png(source, outputs) {
  const file = join(tmp, "icon.svg");
  writeFileSync(file, source);
  execFileSync("npx", ["tauri", "icon", file, "-o", tmp, "-p", Object.keys(outputs).join(",")], { stdio: "ignore" });
  for (const [size, out] of Object.entries(outputs)) copyFileSync(join(tmp, `${size}x${size}.png`), out);
}

// Android の絵。1 色版は色が付かないので、目とイヤーパッドの内側を抜く
function vector({ x, y, size }, dp, { mono = false, ground = "" } = {}) {
  const shape = (color, d) => `<path android:fillColor="${color}" android:fillType="evenOdd" android:pathData="${d}"/>`;
  const shapes = mono
    ? ["crown", "front", "band0", "band1", "band2", "note"].map((id) => path[id].d).concat(path.face.d + path.eye.d, path.outer.d + path.inner.d).map((d) => shape("#FFFFFF", d))
    : Object.values(path).map((part) => shape(part.fill, part.d));
  return `<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="${dp}dp" android:height="${dp}dp" android:viewportWidth="${size}" android:viewportHeight="${size}">${ground}<group android:translateX="${-x}" android:translateY="${-y}">${shapes.join("")}</group></vector>\n`;
}

// Windows・Mac・PWA（資料の書き出し）
const exported = (size) => join(brand, `02_Icons/PNG/Mujica_${size}.png`);
for (const [size, name] of [[32, "32x32"], [64, "64x64"], [128, "128x128"], [256, "128x128@2x"], [512, "icon"]]) copyFileSync(exported(size), join(tauri, `${name}.png`));
copyFileSync(join(brand, "02_Icons/Windows/Mujica.ico"), join(tauri, "icon.ico"));
copyFileSync(join(brand, "02_Icons/macOS/Mujica.icns"), join(tauri, "icon.icns"));
for (const size of [192, 512]) copyFileSync(exported(size), join(pwa, `icon-${size}.png`));
copyFileSync(join(brand, "01_Master/Mujica_Icon.svg"), join(pwa, "favicon.svg"));

// 画面の中の横組みロゴ（明るい背景用と暗い背景用）
mkdirSync(assets, { recursive: true });
for (const ground of ["light", "dark"]) copyFileSync(join(brand, `01_Master/Lockups/Mujica_Horizontal_on_${ground}.svg`), join(assets, `logo-on-${ground}.svg`));

// ホーム画面（角は端末が丸める）と、丸く切り抜かれるもの
png(svg(square, fill(square)), { 180: join(pwa, "apple-touch-icon.png") });
png(svg(MASKABLE, fill(MASKABLE)), { 192: join(pwa, "icon-maskable-192.png"), 512: join(pwa, "icon-maskable-512.png") });

// Tauri の一式（ストア用・iOS・Android）。大きさは、いまあるファイルに合わせる
const sizeOf = (file) => readFileSync(file).readUInt32BE(16);
const redraw = (source, dir, names) => {
  const sizes = {};
  for (const name of names) (sizes[sizeOf(join(dir, name))] ??= []).push(join(dir, name));
  png(source, Object.fromEntries(Object.entries(sizes).map(([size, [first]]) => [size, first])));
  for (const [first, ...rest] of Object.values(sizes)) for (const out of rest) copyFileSync(first, out);
};
redraw(master, tauri, readdirSync(tauri).filter((name) => /Logo\.png$/.test(name)));
redraw(svg(square, fill(square)), join(tauri, "ios"), readdirSync(join(tauri, "ios")));

// Android
const densities = ["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"];
for (const base of [res, join(tauri, "android")]) {
  redraw(master, base, densities.map((d) => `mipmap-${d}/ic_launcher.png`));
  redraw(svg(round(42), circle(round(42))), base, densities.map((d) => `mipmap-${d}/ic_launcher_round.png`));
}
redraw(svg(ADAPTIVE, ""), join(tauri, "android"), densities.map((d) => `mipmap-${d}/ic_launcher_foreground.png`));
writeFileSync(join(tauri, "android/values/ic_launcher_background.xml"), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <color name="ic_launcher_background">${INK}</color>\n</resources>\n`);
writeFileSync(join(res, "values/mujica_icon_colors.xml"), `<resources><color name="mujica_icon_background">${INK}</color><color name="mujica_wordmark_on_light">${inkOf("light")}</color><color name="mujica_wordmark_on_dark">${inkOf("dark")}</color></resources>\n`);
writeFileSync(join(res, "drawable/ic_launcher_foreground.xml"), vector(ADAPTIVE, 108));
writeFileSync(join(res, "drawable/ic_launcher_monochrome.xml"), vector(ADAPTIVE, 108, { mono: true }));
writeFileSync(join(res, "drawable/ic_notification.xml"), vector(NOTIFICATION, 24, { mono: true }));
// 画面の中のロゴ（角は表示する側で丸める）
writeFileSync(join(res, "drawable/ic_mujica.xml"), vector(square, 96, { ground: `<path android:fillColor="${INK}" android:pathData="M0,0H42V42H0Z"/>` }));
// ロゴの文字。横組みロゴの中と同じ範囲（余白 40 を除いた 640×180）を切り出す。色は表示する側で付ける
const wordmark = wordmarkOf("dark");
const [, tx, ty, sx, sy] = wordmark.match(/<g fill="#\w+" transform="translate\((\S+) (\S+)\) scale\((\S+) (\S+)\)"/);
const letters = [...wordmark.matchAll(/<path transform="translate\((\S+) 0\)" d="([^"]+)"/g)].map(([, x, d]) => `<group android:translateX="${x}"><path android:fillColor="#FFFFFF" android:pathData="${d}"/></group>`);
writeFileSync(join(res, "drawable/ic_mujica_wordmark.xml"), `<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="96dp" android:height="27dp" android:viewportWidth="640" android:viewportHeight="180"><group android:translateX="${tx - 40}" android:translateY="${ty - 40}" android:scaleX="${sx}" android:scaleY="${sy}">${letters.join("")}</group></vector>\n`);
rmSync(tmp, { recursive: true });

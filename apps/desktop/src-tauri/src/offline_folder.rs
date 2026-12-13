// 端末に保存した曲の置き場所を、変える部分。Tauri に依存しない（画面用の受け口は lib.rs に書く）。
//
// 置き場所は、選んだフォルダ（根）の中に、次の 2 つを作る。
//   ・offline           保存した曲と、保存の記録
//   ・offline-analysis  曲の解析結果
// 根は、OS のダイアログで選んだものだけを、設定ファイルに覚える。画面から任意のパスは受け取らない。
// 選ばなければ、アプリのデータフォルダを根にする（これまでと同じ）。
//
// 置き場所を変えるときは、先に新しい場所へ全部写し、大きさを確かめてから、元のファイルを消す。
// 途中で失敗したら、写したものを片付け、元はそのままにする。

use std::{
    fs, io,
    path::{Path, PathBuf},
};

use crate::backup_file;

/// 保存した曲の置き場所（根の中）
pub const OFFLINE: &str = "offline";
/// 解析結果の置き場所（根の中）
pub const ANALYSIS: &str = "offline-analysis";

/// いまの根の状態
#[derive(Debug, PartialEq, Eq)]
pub enum Root {
    /// 設定が無い。アプリのデータフォルダを使う
    Default(PathBuf),
    /// 選んだフォルダを使う
    Custom(PathBuf),
    /// 選んだフォルダが見つからない（外付けのドライブが外れているなど）。別の場所に切り替えず、そのことを伝える
    Missing(PathBuf),
}

impl Root {
    pub fn path(&self) -> &Path {
        match self {
            Root::Default(path) | Root::Custom(path) | Root::Missing(path) => path,
        }
    }
}

/// 設定から、いまの根を決める
pub fn resolve(data_dir: &Path, config: &Path) -> Root {
    let Ok(text) = fs::read_to_string(config) else {
        return Root::Default(data_dir.to_path_buf());
    };
    let text = text.trim();
    if text.is_empty() {
        return Root::Default(data_dir.to_path_buf());
    }
    let folder = PathBuf::from(text);
    if folder.is_dir() { Root::Custom(folder) } else { Root::Missing(folder) }
}

/// 根を覚える
pub fn remember(config: &Path, root: &Path) -> io::Result<()> {
    if let Some(parent) = config.parent() {
        fs::create_dir_all(parent)?;
    }
    let text = root.to_str().ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "フォルダの名前を読み取れません"))?;
    backup_file::save(config, text.as_bytes())
}

/// 覚えた根を忘れる（アプリのデータフォルダに戻す）
pub fn forget(config: &Path) -> io::Result<()> {
    match fs::remove_file(config) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

/// 根の中の、保存した曲の置き場所
pub fn offline_in(root: &Path) -> PathBuf {
    root.join(OFFLINE)
}

/// 写したあとの報告
#[derive(Debug, PartialEq, Eq)]
pub struct Moved {
    /// 写したファイルの数
    pub files: usize,
    /// 写したファイルの大きさの合計（バイト）
    pub bytes: u64,
    /// 元の場所に消せずに残ったファイルの数（新しい場所には、全部ある）
    pub left_behind: usize,
}

// 置き場所の中のファイル（フォルダの中のフォルダは、このアプリが作らないので、数えない）。途中の .part は含めない
fn files_in(dir: &Path) -> io::Result<Vec<PathBuf>> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e),
    };
    let mut files = Vec::new();
    for entry in entries {
        let entry = entry?;
        if entry.file_type()?.is_file() && !entry.file_name().to_string_lossy().ends_with(".part") {
            files.push(entry.path());
        }
    }
    files.sort();
    Ok(files)
}

fn count_files(root: &Path) -> io::Result<usize> {
    Ok(files_in(&offline_in(root))?.len() + files_in(&root.join(ANALYSIS))?.len())
}

/// `inner` が `outer` の中（同じ場所を含む）か
fn is_inside(inner: &Path, outer: &Path) -> bool {
    match (fs::canonicalize(inner), fs::canonicalize(outer)) {
        (Ok(inner), Ok(outer)) => inner.starts_with(outer),
        _ => inner.starts_with(outer),
    }
}

/// 根を `from` から `to` へ移す。`to` は、保存がまだ無い（空の）フォルダだけ受け付ける。
/// `progress` には、写し終えた数と、全部の数を知らせる。戻り値は報告。失敗したときは、`from` はそのままで、`to` に写したものは片付ける。
pub fn move_library(from: &Path, to: &Path, progress: &mut dyn FnMut(usize, usize)) -> Result<Moved, String> {
    if !to.is_dir() {
        return Err("移し先のフォルダが見つかりません。".into());
    }
    if is_inside(to, from) || is_inside(from, to) {
        return Err("いまの保存先と重なるフォルダには、移せません。別のフォルダを選んでください。".into());
    }
    let existing = count_files(to).map_err(|e| format!("移し先を読めません。{e}"))?;
    if existing > 0 {
        return Err("選んだフォルダには、すでに保存した曲があります。保存のないフォルダを選んでください。".into());
    }

    // 写すもの：(元, 先の置き場所の名前)
    let mut plan: Vec<(PathBuf, &str)> = Vec::new();
    for name in [OFFLINE, ANALYSIS] {
        let files = files_in(&from.join(name)).map_err(|e| format!("いまの保存先を読めません。{e}"))?;
        plan.extend(files.into_iter().map(|path| (path, name)));
    }

    progress(0, plan.len());
    let mut copied: Vec<PathBuf> = Vec::new();
    let mut bytes = 0u64;
    let outcome: Result<(), String> = (|| {
        for name in [OFFLINE, ANALYSIS] {
            if plan.iter().any(|(_, n)| *n == name) {
                fs::create_dir_all(to.join(name)).map_err(|e| format!("移し先に置き場所を作れません。{e}"))?;
            }
        }
        for (source, name) in &plan {
            let file_name = source.file_name().ok_or("ファイルの名前を読み取れません。")?;
            let target = to.join(name).join(file_name);
            // 書きかけは残さない（別の名前に写してから、名前を変える）
            let part = to.join(name).join(format!("{}.part", file_name.to_string_lossy()));
            let size = fs::copy(source, &part).map_err(|e| {
                let _ = fs::remove_file(&part);
                format!("「{}」を写せません（空き容量が足りないか、書き込めません）。{e}", file_name.to_string_lossy())
            })?;
            let expected = fs::metadata(source).map(|m| m.len()).unwrap_or(size);
            if size != expected {
                let _ = fs::remove_file(&part);
                return Err(format!("「{}」を写している間に、大きさが変わりました。", file_name.to_string_lossy()));
            }
            fs::rename(&part, &target).map_err(|e| {
                let _ = fs::remove_file(&part);
                format!("「{}」を置けません。{e}", file_name.to_string_lossy())
            })?;
            copied.push(target);
            bytes += size;
            progress(copied.len(), plan.len());
        }
        Ok(())
    })();

    if let Err(message) = outcome {
        // 写したものを片付ける（元は、そのまま）
        for path in &copied {
            let _ = fs::remove_file(path);
        }
        for name in [OFFLINE, ANALYSIS] {
            let _ = fs::remove_dir(to.join(name)); // 空のときだけ消える
        }
        return Err(message);
    }

    Ok(Moved { files: copied.len(), bytes, left_behind: 0 })
}

/// 写し終わったあと、元のファイルを 1 つずつ消す。消せなかった数を返す。空になった置き場所は片付ける
pub fn remove_old(from: &Path) -> usize {
    let mut left = 0;
    for name in [OFFLINE, ANALYSIS] {
        let dir = from.join(name);
        for path in files_in(&dir).unwrap_or_default() {
            if fs::remove_file(&path).is_err() {
                left += 1;
            }
        }
        // 書きかけが残っていれば、その分も消す
        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                if entry.file_name().to_string_lossy().ends_with(".part") {
                    let _ = fs::remove_file(entry.path());
                }
            }
        }
        let _ = fs::remove_dir(&dir); // 空のときだけ消える
    }
    left
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(path: &Path, text: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    fn library(root: &Path) {
        write(&root.join("offline/a1.m4a"), "音 1");
        write(&root.join("offline/b2.flac"), "音 2 は少し長い");
        write(&root.join("offline/index.json"), "{}");
        write(&root.join("offline-analysis/a1.v1.json"), "{\"a\":1}");
    }

    #[test]
    fn 設定が無ければ標準の場所を使い_選んだ場所が無くなれば伝える() {
        let dir = tempfile::tempdir().unwrap();
        let config = dir.path().join("offline_folder.txt");
        assert_eq!(resolve(dir.path(), &config), Root::Default(dir.path().to_path_buf()));

        let drive = dir.path().join("drive");
        fs::create_dir(&drive).unwrap();
        remember(&config, &drive).unwrap();
        assert_eq!(resolve(dir.path(), &config), Root::Custom(drive.clone()));

        fs::remove_dir(&drive).unwrap();
        assert_eq!(resolve(dir.path(), &config), Root::Missing(drive), "標準の場所に切り替えず、無いことを伝える");

        forget(&config).unwrap();
        forget(&config).unwrap(); // 2 回目も失敗しない
        assert_eq!(resolve(dir.path(), &config), Root::Default(dir.path().to_path_buf()));
    }

    #[test]
    fn 全部写してから元を消す() {
        let dir = tempfile::tempdir().unwrap();
        let (from, to) = (dir.path().join("from"), dir.path().join("to"));
        library(&from);
        fs::create_dir(&to).unwrap();

        let moved = move_library(&from, &to, &mut |_, _| {}).unwrap();
        assert_eq!((moved.files, moved.left_behind), (4, 0));
        assert_eq!(moved.bytes, ("音 1".len() + "音 2 は少し長い".len() + "{}".len() + "{\"a\":1}".len()) as u64);
        assert!(from.join("offline/a1.m4a").exists(), "写し終えるまで、元は消さない");
        assert_eq!(fs::read_to_string(to.join("offline/b2.flac")).unwrap(), "音 2 は少し長い");
        assert_eq!(fs::read_to_string(to.join("offline-analysis/a1.v1.json")).unwrap(), "{\"a\":1}");

        assert_eq!(remove_old(&from), 0);
        assert!(!from.join("offline").exists() && !from.join("offline-analysis").exists());
    }

    #[test]
    fn 書きかけの_part_は写さず_元の片付けでは消す() {
        let dir = tempfile::tempdir().unwrap();
        let (from, to) = (dir.path().join("from"), dir.path().join("to"));
        library(&from);
        write(&from.join("offline/c3.m4a.part"), "途中");
        fs::create_dir(&to).unwrap();
        assert_eq!(move_library(&from, &to, &mut |_, _| {}).unwrap().files, 4);
        assert!(!to.join("offline/c3.m4a.part").exists());
        remove_old(&from);
        assert!(!from.join("offline").exists());
    }

    #[test]
    fn 保存が無くても移せる() {
        let dir = tempfile::tempdir().unwrap();
        let (from, to) = (dir.path().join("from"), dir.path().join("to"));
        fs::create_dir_all(&from).unwrap();
        fs::create_dir(&to).unwrap();
        assert_eq!(move_library(&from, &to, &mut |_, _| {}).unwrap(), Moved { files: 0, bytes: 0, left_behind: 0 });
        assert!(!to.join("offline").exists());
    }

    #[test]
    fn 重なる場所や_すでに保存のある場所には移さない() {
        let dir = tempfile::tempdir().unwrap();
        let from = dir.path().join("from");
        library(&from);

        // 同じ場所・中・外
        assert!(move_library(&from, &from, &mut |_, _| {}).is_err());
        assert!(move_library(&from, &from.join("offline"), &mut |_, _| {}).is_err());
        assert!(move_library(&from, dir.path(), &mut |_, _| {}).is_err());
        assert!(move_library(&from, &dir.path().join("無い"), &mut |_, _| {}).is_err());

        // すでに保存のあるフォルダ
        let other = dir.path().join("other");
        write(&other.join("offline/z9.m4a"), "別の保存");
        assert!(move_library(&from, &other, &mut |_, _| {}).unwrap_err().contains("すでに保存"));
        assert_eq!(fs::read_to_string(other.join("offline/z9.m4a")).unwrap(), "別の保存", "移し先の保存は、触らない");
        assert!(from.join("offline/a1.m4a").exists());
    }

    #[test]
    fn 途中で失敗したら_写したものを片付け_元はそのまま() {
        let dir = tempfile::tempdir().unwrap();
        let (from, to) = (dir.path().join("from"), dir.path().join("to"));
        library(&from);
        fs::create_dir(&to).unwrap();
        // 2 番目のファイルの置き場所に、同じ名前のフォルダを置いて、置き換えを失敗させる
        fs::create_dir_all(to.join("offline/b2.flac")).unwrap();
        // 先に数えたときは、フォルダは数えないので、ここまでは通る
        let error = move_library(&from, &to, &mut |_, _| {}).unwrap_err();
        assert!(error.contains("b2.flac"), "{error}");
        assert!(!to.join("offline/a1.m4a").exists(), "写した分は片付ける");
        assert!(to.join("offline/b2.flac").is_dir(), "もともとあったものは、触らない");
        for name in ["offline/a1.m4a", "offline/b2.flac", "offline/index.json", "offline-analysis/a1.v1.json"] {
            assert!(from.join(name).is_file(), "元は、そのまま: {name}");
        }
    }
}

// ウィンドウの大きさ・位置・最大化を覚えて、次に開いたときに戻す。
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{LogicalSize, PhysicalPosition, WebviewWindow, WindowEvent};

const FILE: &str = "window.json";

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
struct State {
    // 大きさは、画面の拡大率で割った値。位置は、画面の画素のまま
    width: f64,
    height: f64,
    x: i32,
    y: i32,
    maximized: bool,
}

/// 前回の状態に戻し、このあとの変化を覚える
pub fn install(window: &WebviewWindow, data_dir: &Path) {
    let path = data_dir.join(FILE);
    if let Some(state) = load(&path) {
        restore(window, state);
    }
    let target = window.clone();
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::CloseRequested { .. } | WindowEvent::Focused(false)) {
            save(&target, &path);
        }
    });
}

/// 終了するときに覚える（メニューやショートカットで終了すると、閉じる知らせが来ないため）
pub fn save_in(window: &WebviewWindow, data_dir: &Path) {
    save(window, &data_dir.join(FILE));
}

fn load(path: &PathBuf) -> Option<State> {
    let state: State = serde_json::from_slice(&std::fs::read(path).ok()?).ok()?;
    (state.width >= 1.0 && state.height >= 1.0).then_some(state)
}

fn restore(window: &WebviewWindow, state: State) {
    let _ = window.set_size(LogicalSize::new(state.width, state.height));
    // 外したモニターの上など、見えない所には戻さない
    let monitors: Vec<_> = window.available_monitors().unwrap_or_default().iter()
        .map(|m| (m.position().x, m.position().y, m.size().width as i32, m.size().height as i32))
        .collect();
    if on_screen(state.x, state.y, &monitors) {
        let _ = window.set_position(PhysicalPosition::new(state.x, state.y));
    }
    if state.maximized {
        let _ = window.maximize();
    }
}

/// ウィンドウの左上の近く（つかんで動かせる所）が、どれかの画面に入っているか
fn on_screen(x: i32, y: i32, monitors: &[(i32, i32, i32, i32)]) -> bool {
    const GRAB: i32 = 100;
    monitors.iter().any(|&(left, top, width, height)| {
        x + GRAB >= left && x + GRAB <= left + width && y >= top - 10 && y + GRAB <= top + height
    })
}

fn save(window: &WebviewWindow, path: &Path) {
    if window.is_minimized().unwrap_or(true) || window.is_fullscreen().unwrap_or(true) {
        return;
    }
    let maximized = window.is_maximized().unwrap_or(false);
    // 最大化しているあいだは、元の大きさと位置を残す
    let state = match load(&path.to_path_buf()).filter(|_| maximized) {
        Some(before) => State { maximized, ..before },
        None => {
            let (Ok(size), Ok(position), Ok(scale)) = (window.inner_size(), window.outer_position(), window.scale_factor()) else {
                return;
            };
            let size = size.to_logical::<f64>(scale);
            State { width: size.width, height: size.height, x: position.x, y: position.y, maximized }
        }
    };
    // 覚えられなくても、使うのには困らない
    if let Ok(bytes) = serde_json::to_vec(&state) {
        let _ = std::fs::write(path, bytes);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 見えない場所には戻さない() {
        let one = [(0, 0, 1920, 1080)];
        assert!(on_screen(200, 100, &one));
        assert!(on_screen(-50, 0, &one));
        assert!(!on_screen(2200, 100, &one)); // 右のモニターを外した
        assert!(on_screen(2200, 100, &[one[0], (1920, 0, 1920, 1080)]));
        assert!(!on_screen(200, 1060, &one));
        assert!(!on_screen(200, 100, &[]));
    }

    #[test]
    fn 壊れた記録は使わない() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE);
        assert_eq!(load(&path), None);
        std::fs::write(&path, b"{").unwrap();
        assert_eq!(load(&path), None);
        let state = State { width: 900.0, height: 700.0, x: 10, y: 20, maximized: false };
        std::fs::write(&path, serde_json::to_vec(&state).unwrap()).unwrap();
        assert_eq!(load(&path), Some(state));
    }
}

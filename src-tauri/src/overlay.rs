use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Position, Size, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

pub const OVERLAY_LABEL: &str = "overlay";

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SavedOverlayPos {
    center_x: f64,
    y: f64,
}

/// Return `(logical_width, logical_height)` for the requested Mochi pill size preset.
pub fn size_for_scale(scale: &str) -> (f64, f64) {
    match scale.trim().to_ascii_lowercase().as_str() {
        "mini" => (176.0, 50.0),
        "standard" => (272.0, 74.0),
        _ => (216.0, 60.0),
    }
}

fn pos_file_path() -> Option<PathBuf> {
    dirs::config_dir().map(|dir| dir.join("Computer-Auto").join("overlay-pos.json"))
}

fn load_saved_pos() -> Option<SavedOverlayPos> {
    let path = pos_file_path()?;
    let raw = std::fs::read_to_string(path).ok()?;
    serde_json::from_str::<SavedOverlayPos>(&raw).ok()
}

fn save_pos(center_x: f64, y: f64) {
    let Some(path) = pos_file_path() else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(payload) = serde_json::to_string_pretty(&SavedOverlayPos { center_x, y }) {
        let _ = std::fs::write(path, payload);
    }
}

fn default_position(app: &AppHandle, width: f64, height: f64) -> (f64, f64) {
    let margin_x = 24.0;
    let margin_bottom = 64.0;

    let monitor = app
        .get_webview_window("main")
        .and_then(|w| w.current_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());

    if let Some(mon) = monitor {
        let scale = mon.scale_factor();
        let pos = mon.position();
        let size = mon.size();
        let left = pos.x as f64 / scale;
        let top = pos.y as f64 / scale;
        let mon_w = size.width as f64 / scale;
        let mon_h = size.height as f64 / scale;
        return (
            (left + mon_w - width - margin_x).max(left + 8.0),
            (top + mon_h - height - margin_bottom).max(top + 8.0),
        );
    }
    (40.0, 40.0)
}

fn resolve_clamped_position(app: &AppHandle, width: f64, height: f64) -> (f64, f64) {
    let Some(saved) = load_saved_pos() else {
        return default_position(app, width, height);
    };

    let monitors = app.available_monitors().unwrap_or_default();
    for mon in &monitors {
        let scale = mon.scale_factor();
        let pos = mon.position();
        let size = mon.size();
        let left = pos.x as f64 / scale;
        let top = pos.y as f64 / scale;
        let right = left + size.width as f64 / scale;
        let bottom = top + size.height as f64 / scale;
        if saved.center_x >= left - 40.0
            && saved.center_x <= right + 40.0
            && saved.y >= top - 40.0
            && saved.y <= bottom + 40.0
        {
            let raw_x = saved.center_x - width / 2.0;
            let x = raw_x.clamp(left + 6.0, (right - width - 6.0).max(left + 6.0));
            let y = saved.y.clamp(top + 6.0, (bottom - height - 6.0).max(top + 6.0));
            return (x, y);
        }
    }

    default_position(app, width, height)
}

/// Apply true capsule/pill corners using DWM + Win32 GDI region clipping so
/// the non-transparent floating WebView2 window never displays square corners.
pub fn round_corners(win: &WebviewWindow) {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Foundation::{BOOL, HWND};
        use windows::Win32::Graphics::Dwm::{
            DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
            DWM_WINDOW_CORNER_PREFERENCE,
        };
        use windows::Win32::Graphics::Gdi::{CreateRoundRectRgn, SetWindowRgn};

        let Ok(raw_hwnd) = win.hwnd() else {
            return;
        };
        let hwnd = HWND(raw_hwnd.0);
        let Ok(size) = win.outer_size() else {
            return;
        };
        let w = size.width as i32;
        let h = size.height as i32;
        if w <= 0 || h <= 0 {
            return;
        }

        unsafe {
            let pref: DWM_WINDOW_CORNER_PREFERENCE = DWMWCP_ROUND;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &pref as *const _ as *const _,
                std::mem::size_of::<DWM_WINDOW_CORNER_PREFERENCE>() as u32,
            );
            let rgn = CreateRoundRectRgn(0, 0, w + 1, h + 1, h, h);
            let _ = SetWindowRgn(hwnd, rgn, BOOL(1));
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = win;
}

/// Re-assert Win32 HWND_TOPMOST without stealing keyboard focus from active apps.
pub fn ensure_topmost(app: &AppHandle) {
    let Some(win) = app.get_webview_window(OVERLAY_LABEL) else {
        return;
    };
    let _ = win.set_always_on_top(true);
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{
            SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
        };

        if let Ok(raw_hwnd) = win.hwnd() {
            unsafe {
                let _ = SetWindowPos(
                    HWND(raw_hwnd.0),
                    HWND_TOPMOST,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                );
            }
        }
    }
}

fn persist_window_center(win: &WebviewWindow) {
    let Ok(scale) = win.scale_factor() else {
        return;
    };
    let Ok(pos) = win.outer_position() else {
        return;
    };
    let Ok(size) = win.outer_size() else {
        return;
    };
    let logical_x = pos.x as f64 / scale;
    let logical_y = pos.y as f64 / scale;
    let logical_w = size.width as f64 / scale;
    save_pos(logical_x + logical_w / 2.0, logical_y);
}

/// Create the floating Mochi + pill overlay window (opaque WebView2 for reliability on Windows).
pub fn create_overlay(app: &AppHandle, enabled: bool, scale: &str) -> Result<(), String> {
    if app.get_webview_window(OVERLAY_LABEL).is_some() {
        return Ok(());
    }

    let (w, h) = size_for_scale(scale);
    let (x, y) = resolve_clamped_position(app, w, h);

    let win = WebviewWindowBuilder::new(
        app,
        OVERLAY_LABEL,
        WebviewUrl::App("index.html?view=overlay".into()),
    )
    .title("Mochi Companion")
    .inner_size(w, h)
    .position(x, y)
    .decorations(false)
    .resizable(false)
    .maximizable(false)
    .minimizable(false)
    .closable(false)
    .skip_taskbar(true)
    .always_on_top(true)
    .focused(false)
    .shadow(false)
    .visible(enabled)
    .build()
    .map_err(|e| format!("Overlay window build failed: {e}"))?;

    round_corners(&win);
    if enabled {
        ensure_topmost(app);
    }

    let win_for_events = win.clone();
    win.on_window_event(move |event| match event {
        WindowEvent::Moved(_) => {
            persist_window_center(&win_for_events);
        }
        WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => {
            round_corners(&win_for_events);
        }
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            let _ = win_for_events.hide();
        }
        _ => {}
    });

    Ok(())
}

pub fn show_overlay(app: &AppHandle) -> Result<(), String> {
    let Some(win) = app.get_webview_window(OVERLAY_LABEL) else {
        return Ok(());
    };
    win.show().map_err(|e| e.to_string())?;
    round_corners(&win);
    ensure_topmost(app);
    Ok(())
}

pub fn hide_overlay(app: &AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window(OVERLAY_LABEL) {
        win.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn toggle_overlay(app: &AppHandle) -> Result<bool, String> {
    let Some(win) = app.get_webview_window(OVERLAY_LABEL) else {
        return Ok(false);
    };
    let visible = win.is_visible().unwrap_or(false);
    if visible {
        win.hide().map_err(|e| e.to_string())?;
        Ok(false)
    } else {
        show_overlay(app)?;
        Ok(true)
    }
}

/// Resize the pill while keeping its horizontal center anchored where the user dragged it.
pub fn apply_scale(app: &AppHandle, scale: &str) -> Result<(), String> {
    let Some(win) = app.get_webview_window(OVERLAY_LABEL) else {
        return Ok(());
    };
    let (new_w, new_h) = size_for_scale(scale);
    let sf = win.scale_factor().unwrap_or(1.0);

    let center_and_y = match (win.outer_position(), win.outer_size()) {
        (Ok(pos), Ok(old_size)) => {
            let old_x = pos.x as f64 / sf;
            let old_y = pos.y as f64 / sf;
            let old_w = old_size.width as f64 / sf;
            Some((old_x + old_w / 2.0, old_y))
        }
        _ => None,
    };

    win.set_size(Size::Logical(LogicalSize::new(new_w, new_h)))
        .map_err(|e| e.to_string())?;

    if let Some((center_x, old_y)) = center_and_y {
        let mut target_x = center_x - new_w / 2.0;
        let mut target_y = old_y;
        if let Ok(Some(mon)) = win.current_monitor() {
            let m_sf = mon.scale_factor();
            let left = mon.position().x as f64 / m_sf;
            let top = mon.position().y as f64 / m_sf;
            let right = left + mon.size().width as f64 / m_sf;
            let bottom = top + mon.size().height as f64 / m_sf;
            target_x = target_x.clamp(left + 6.0, (right - new_w - 6.0).max(left + 6.0));
            target_y = target_y.clamp(top + 6.0, (bottom - new_h - 6.0).max(top + 6.0));
        }
        let _ = win.set_position(Position::Logical(LogicalPosition::new(target_x, target_y)));
        save_pos(target_x + new_w / 2.0, target_y);
    }

    round_corners(&win);
    if win.is_visible().unwrap_or(false) {
        ensure_topmost(app);
    }
    let _ = app.emit("mascot://scale", scale);
    Ok(())
}

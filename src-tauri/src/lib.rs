pub mod engine;
pub mod overlay;

use engine::{
    check_update_impl, install_update_impl, list_models_impl, load_and_sync_settings,
    run_openrouter_fallback, save_settings_to_disk, test_connection_impl, try_native_command,
    AppSettings, SidecarBridge, APP_VERSION,
};
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, LogicalSize, Manager, RunEvent, Size, State};

pub struct AppState {
    pub settings: Mutex<AppSettings>,
    pub bridge: Mutex<Option<SidecarBridge>>,
    pub mic_active: Mutex<bool>,
    pub continuous: Mutex<bool>,
}

fn emit_bridge(app: &AppHandle, payload: Value) {
    if payload.get("event").and_then(|v| v.as_str()) == Some("state") {
        if matches!(
            payload.get("state").and_then(|v| v.as_str()),
            Some("listening" | "processing" | "executing" | "guardrail")
        ) {
            overlay::ensure_topmost(app);
        }
    }
    let _ = app.emit("bridge-event", payload);
}

fn send_or_fallback<F>(app: &AppHandle, state: &AppState, cmd: Value, fallback: F) -> Result<Value, String>
where
    F: FnOnce() -> Result<Value, String>,
{
    if let Ok(guard) = state.bridge.lock() {
        if let Some(ref bridge) = *guard {
            if bridge.send_cmd(cmd).is_ok() {
                return Ok(json!({ "ok": true, "mode": "python-bridge" }));
            }
        }
    }
    let _ = app;
    fallback()
}

#[tauri::command]
fn get_initial_state(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    let settings_json = {
        let s = state.settings.lock().map_err(|_| "Settings lock error")?;
        s.to_frontend_json()
    };

    if let Ok(guard) = state.bridge.lock() {
        if let Some(ref bridge) = *guard {
            let _ = bridge.send_cmd(json!({ "cmd": "get_state" }));
        }
    }

    let mic = *state.mic_active.lock().map_err(|_| "Mic lock error")?;
    let continuous = *state.continuous.lock().map_err(|_| "Continuous lock error")?;
    let bridge_connected = state
        .bridge
        .lock()
        .map(|g| g.as_ref().map(|b| b.is_alive()).unwrap_or(false))
        .unwrap_or(false);

    emit_bridge(
        &app,
        json!({
            "event": "settings",
            "data": settings_json.clone()
        }),
    );

    Ok(json!({
        "state": if mic { "listening" } else { "ready" },
        "text": if bridge_connected { "Nova Ready" } else { "Nova Standalone Ready" },
        "detail": "",
        "mic_active": mic,
        "continuous": continuous,
        "bridge_connected": bridge_connected,
        "app_version": APP_VERSION,
        "settings": settings_json,
    }))
}

#[tauri::command]
fn run_command(app: AppHandle, state: State<'_, AppState>, text: String) -> Result<Value, String> {
    let trimmed = text.trim().to_string();
    if trimmed.is_empty() {
        return Err("Command cannot be empty".to_string());
    }

    send_or_fallback(
        &app,
        &state,
        json!({ "cmd": "run_command", "text": trimmed.clone() }),
        || {
            let settings = state
                .settings
                .lock()
                .map_err(|_| "Settings lock error")?
                .clone();
            let app_bg = app.clone();
            std::thread::spawn(move || {
                emit_bridge(
                    &app_bg,
                    json!({
                        "event": "state",
                        "state": "processing",
                        "text": trimmed.clone(),
                        "detail": "Executing natively..."
                    }),
                );

                let outcome = match try_native_command(&trimmed) {
                    Some(res) => res,
                    None => run_openrouter_fallback(&trimmed, &settings),
                };

                match outcome {
                    Ok(msg) => {
                        emit_bridge(
                            &app_bg,
                            json!({ "event": "log", "line": msg.clone(), "kind": "action" }),
                        );
                        emit_bridge(
                            &app_bg,
                            json!({ "event": "state", "state": "ready", "text": msg, "detail": "" }),
                        );
                    }
                    Err(err) => {
                        emit_bridge(
                            &app_bg,
                            json!({ "event": "log", "line": err.clone(), "kind": "error" }),
                        );
                        emit_bridge(
                            &app_bg,
                            json!({ "event": "state", "state": "error", "text": err, "detail": "" }),
                        );
                    }
                }
            });
            Ok(json!({ "ok": true, "mode": "rust-native" }))
        },
    )
}

#[tauri::command]
fn toggle_mic(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    let mut mic = state.mic_active.lock().map_err(|_| "Mic lock error")?;
    *mic = !*mic;
    let active = *mic;
    drop(mic);

    send_or_fallback(
        &app,
        &state,
        json!({ "cmd": "toggle_mic" }),
        || {
            emit_bridge(
                &app,
                json!({
                    "event": "state",
                    "state": if active { "listening" } else { "ready" },
                    "text": if active { "Listening..." } else { "Ready" },
                    "detail": if active { "Python bridge offline; type a command below." } else { "" }
                }),
            );
            Ok(json!({ "ok": true, "mic_active": active }))
        },
    )
}

#[tauri::command]
fn set_continuous(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<Value, String> {
    if let Ok(mut c) = state.continuous.lock() {
        *c = enabled;
    }
    send_or_fallback(
        &app,
        &state,
        json!({ "cmd": "set_continuous", "enabled": enabled }),
        || Ok(json!({ "ok": true, "continuous": enabled })),
    )
}

#[tauri::command]
fn trigger_panic(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    if let Ok(mut mic) = state.mic_active.lock() {
        *mic = false;
    }
    if let Ok(mut c) = state.continuous.lock() {
        *c = false;
    }
    send_or_fallback(
        &app,
        &state,
        json!({ "cmd": "panic" }),
        || {
            emit_bridge(
                &app,
                json!({
                    "event": "log",
                    "line": "PANIC STOP triggered",
                    "kind": "error"
                }),
            );
            emit_bridge(
                &app,
                json!({
                    "event": "state",
                    "state": "ready",
                    "text": "Stopped",
                    "detail": "Emergency stop"
                }),
            );
            Ok(json!({ "ok": true }))
        },
    )
}

#[tauri::command]
fn confirm_guardrail(
    app: AppHandle,
    state: State<'_, AppState>,
    approved: bool,
) -> Result<Value, String> {
    send_or_fallback(
        &app,
        &state,
        json!({ "cmd": "confirm_guardrail", "approved": approved }),
        || {
            emit_bridge(
                &app,
                json!({
                    "event": "state",
                    "state": "ready",
                    "text": if approved { "Action approved" } else { "Action cancelled" },
                    "detail": ""
                }),
            );
            Ok(json!({ "ok": true, "approved": approved }))
        },
    )
}

#[tauri::command]
fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: Value,
) -> Result<Value, String> {
    let updated_json = {
        let mut s = state.settings.lock().map_err(|_| "Settings lock error")?;
        save_settings_to_disk(&settings, &mut s)?;
        s.to_frontend_json()
    };

    if let Ok(guard) = state.bridge.lock() {
        if let Some(ref bridge) = *guard {
            let _ = bridge.send_cmd(json!({ "cmd": "save_settings", "settings": settings }));
        }
    }

    emit_bridge(
        &app,
        json!({
            "event": "settings",
            "data": updated_json.clone()
        }),
    );

    if let Some(enabled) = settings.get("overlay_enabled").and_then(|v| v.as_bool()) {
        if enabled {
            let _ = overlay::show_overlay(&app);
        } else {
            let _ = overlay::hide_overlay(&app);
        }
    }
    if let Some(scale) = settings.get("mascot_scale").and_then(|v| v.as_str()) {
        let _ = overlay::apply_scale(&app, scale);
    }
    let _ = app.emit("mascot://customization", updated_json.clone());

    Ok(updated_json)
}

#[tauri::command]
fn download_model(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    send_or_fallback(
        &app,
        &state,
        json!({ "cmd": "download_model" }),
        || {
            emit_bridge(
                &app,
                json!({
                    "event": "log",
                    "line": "Offline Parakeet downloader requires Python runtime.",
                    "kind": "info"
                }),
            );
            Err("Python bridge not available for model download".to_string())
        },
    )
}

#[tauri::command]
fn cancel_download(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    send_or_fallback(
        &app,
        &state,
        json!({ "cmd": "cancel_download" }),
        || Ok(json!({ "ok": true })),
    )
}

#[tauri::command]
fn list_models(
    state: State<'_, AppState>,
    base_url: Option<String>,
    api_key: Option<String>,
) -> Result<Value, String> {
    let (saved_base, saved_key) = {
        let s = state.settings.lock().map_err(|_| "Settings lock error")?;
        (s.vision_api_base.clone(), s.vision_api_key.clone())
    };
    let effective_base = base_url
        .filter(|b| !b.trim().is_empty())
        .unwrap_or(saved_base);
    let effective_key = api_key
        .filter(|k| !k.trim().is_empty())
        .unwrap_or(saved_key);
    list_models_impl(&effective_base, &effective_key)
}

#[tauri::command]
fn test_connection(
    state: State<'_, AppState>,
    base_url: Option<String>,
    api_key: Option<String>,
    model: Option<String>,
) -> Result<Value, String> {
    let (saved_base, saved_key, saved_model) = {
        let s = state.settings.lock().map_err(|_| "Settings lock error")?;
        (
            s.vision_api_base.clone(),
            s.vision_api_key.clone(),
            s.vision_model.clone(),
        )
    };
    let effective_base = base_url
        .filter(|b| !b.trim().is_empty())
        .unwrap_or(saved_base);
    let effective_key = api_key
        .filter(|k| !k.trim().is_empty())
        .unwrap_or(saved_key);
    let effective_model = model
        .filter(|m| !m.trim().is_empty())
        .unwrap_or(saved_model);
    test_connection_impl(&effective_base, &effective_key, &effective_model)
}

#[tauri::command]
fn remove_queued(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<Value, String> {
    send_or_fallback(
        &app,
        &state,
        json!({ "cmd": "remove_queued", "id": id }),
        || Ok(json!({ "ok": true })),
    )
}

#[tauri::command]
fn clear_queue(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    send_or_fallback(
        &app,
        &state,
        json!({ "cmd": "clear_queue" }),
        || {
            emit_bridge(&app, json!({ "event": "queue", "pending": [], "running": Value::Null }));
            Ok(json!({ "ok": true }))
        },
    )
}

#[tauri::command]
fn list_learned(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    send_or_fallback(
        &app,
        &state,
        json!({ "cmd": "list_learned" }),
        || {
            emit_bridge(&app, json!({ "event": "learned", "data": [] }));
            Ok(json!({ "ok": true }))
        },
    )
}

#[tauri::command]
fn approve_learned(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<Value, String> {
    send_or_fallback(
        &app,
        &state,
        json!({ "cmd": "approve_learned", "id": id }),
        || Ok(json!({ "ok": true })),
    )
}

#[tauri::command]
fn toggle_learned(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    enabled: bool,
) -> Result<Value, String> {
    send_or_fallback(
        &app,
        &state,
        json!({ "cmd": "toggle_learned", "id": id, "enabled": enabled }),
        || Ok(json!({ "ok": true })),
    )
}

#[tauri::command]
fn delete_learned(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<Value, String> {
    send_or_fallback(
        &app,
        &state,
        json!({ "cmd": "delete_learned", "id": id }),
        || Ok(json!({ "ok": true })),
    )
}

#[tauri::command]
fn get_mcp_config(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    send_or_fallback(
        &app,
        &state,
        json!({ "cmd": "get_mcp_config" }),
        || {
            let root = engine::locate_bridge_root()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_else(|| ".".to_string());
            let snippet = serde_json::to_string_pretty(&json!({
                "mcpServers": {
                    "computer-auto": {
                        "command": "python",
                        "args": ["-m", "src.mcp_server"],
                        "cwd": root
                    }
                }
            }))
            .unwrap_or_default();
            emit_bridge(&app, json!({ "event": "mcp_config", "data": snippet }));
            Ok(json!({ "ok": true }))
        },
    )
}

#[tauri::command]
async fn check_update() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(check_update_impl)
        .await
        .map_err(|e| format!("Update check task error: {e}"))?
}

#[tauri::command]
async fn install_update(app: AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || install_update_impl(&app))
        .await
        .map_err(|e| format!("Install update task error: {e}"))?
}

#[tauri::command]
fn set_always_on_top(app: AppHandle, pinned: bool) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        win.set_always_on_top(pinned).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn set_compact_mode(app: AppHandle, compact: bool) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        let size = if compact {
            LogicalSize::new(420.0, 560.0)
        } else {
            LogicalSize::new(1020.0, 740.0)
        };
        win.set_size(Size::Logical(size)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn minimize_win(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        win.minimize().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn close_win(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        win.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn toggle_overlay_inner(app: &AppHandle) -> Result<bool, String> {
    let visible = overlay::toggle_overlay(app)?;
    let patch = json!({ "overlay_enabled": visible });
    let state = app.state::<AppState>();
    let updated_json = {
        let mut s = state.settings.lock().map_err(|_| "Settings lock error")?;
        save_settings_to_disk(&patch, &mut s)?;
        s.to_frontend_json()
    };
    if let Ok(guard) = state.bridge.lock() {
        if let Some(ref bridge) = *guard {
            let _ = bridge.send_cmd(json!({ "cmd": "save_settings", "settings": patch }));
        }
    }
    emit_bridge(
        app,
        json!({
            "event": "settings",
            "data": updated_json.clone()
        }),
    );
    let _ = app.emit("mascot://customization", updated_json);
    Ok(visible)
}

#[tauri::command]
fn show_overlay(app: AppHandle) -> Result<(), String> {
    overlay::show_overlay(&app)
}

#[tauri::command]
fn hide_overlay(app: AppHandle) -> Result<(), String> {
    overlay::hide_overlay(&app)
}

#[tauri::command]
fn toggle_overlay(app: AppHandle) -> Result<bool, String> {
    toggle_overlay_inner(&app)
}

#[tauri::command]
fn set_overlay_size(
    app: AppHandle,
    state: State<'_, AppState>,
    scale: String,
) -> Result<(), String> {
    let clean = match scale.trim().to_ascii_lowercase().as_str() {
        "mini" => "mini",
        "standard" => "standard",
        _ => "compact",
    };
    let patch = json!({ "mascot_scale": clean });
    let updated_json = {
        let mut s = state.settings.lock().map_err(|_| "Settings lock error")?;
        save_settings_to_disk(&patch, &mut s)?;
        s.to_frontend_json()
    };
    if let Ok(guard) = state.bridge.lock() {
        if let Some(ref bridge) = *guard {
            let _ = bridge.send_cmd(json!({ "cmd": "save_settings", "settings": patch }));
        }
    }
    overlay::apply_scale(&app, clean)?;
    emit_bridge(
        &app,
        json!({
            "event": "settings",
            "data": updated_json.clone()
        }),
    );
    let _ = app.emit("mascot://customization", updated_json);
    Ok(())
}

#[tauri::command]
fn open_main_window(app: AppHandle) -> Result<(), String> {
    show_and_focus_main(&app);
    Ok(())
}

fn show_and_focus_main(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "tray_show", "Show / Hide Studio", true, None::<&str>)?;
    let overlay_item = MenuItem::with_id(app, "tray_overlay", "Toggle Floating Mochi", true, None::<&str>)?;
    let mic_item = MenuItem::with_id(app, "tray_mic", "Toggle Mic", true, None::<&str>)?;
    let panic_item = MenuItem::with_id(app, "tray_panic", "Panic Stop", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "tray_quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show_item, &overlay_item, &mic_item, &panic_item, &quit_item])?;

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .menu(&menu)
        .tooltip("Computer-Auto v2.0")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "tray_show" => {
                if let Some(win) = app.get_webview_window("main") {
                    if win.is_visible().unwrap_or(false) {
                        let _ = win.hide();
                    } else {
                        show_and_focus_main(app);
                    }
                }
            }
            "tray_overlay" => {
                let _ = toggle_overlay_inner(app);
            }
            "tray_mic" => {
                let state = app.state::<AppState>();
                let _ = toggle_mic(app.clone(), state);
            }
            "tray_panic" => {
                let state = app.state::<AppState>();
                let _ = trigger_panic(app.clone(), state);
            }
            "tray_quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_and_focus_main(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_settings = load_and_sync_settings();

    let app = tauri::Builder::default()
        .manage(AppState {
            settings: Mutex::new(initial_settings.clone()),
            bridge: Mutex::new(None),
            mic_active: Mutex::new(false),
            continuous: Mutex::new(false),
        })
        .setup(|app| {
            setup_tray(app.handle())?;

            let settings_snapshot = {
                let state = app.state::<AppState>();
                let s = state.settings.lock().expect("settings lock").clone();
                s
            };

            let handle = app.handle().clone();
            if let Some(bridge) = SidecarBridge::spawn(handle.clone(), &settings_snapshot) {
                let _ = bridge.send_cmd(json!({ "cmd": "get_state" }));
                let state = app.state::<AppState>();
                if let Ok(mut guard) = state.bridge.lock() {
                    *guard = Some(bridge);
                };
            }

            let _ = overlay::create_overlay(
                &handle,
                settings_snapshot.overlay_enabled,
                &settings_snapshot.mascot_scale,
            );
            show_and_focus_main(&handle);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_initial_state,
            run_command,
            toggle_mic,
            set_continuous,
            trigger_panic,
            confirm_guardrail,
            save_settings,
            list_models,
            test_connection,
            remove_queued,
            clear_queue,
            list_learned,
            approve_learned,
            toggle_learned,
            delete_learned,
            get_mcp_config,
            download_model,
            cancel_download,
            check_update,
            install_update,
            set_always_on_top,
            set_compact_mode,
            minimize_win,
            close_win,
            show_overlay,
            hide_overlay,
            toggle_overlay,
            set_overlay_size,
            open_main_window,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Computer-Auto Tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let state = app_handle.state::<AppState>();
            if let Ok(guard) = state.bridge.lock() {
                if let Some(ref bridge) = *guard {
                    bridge.shutdown();
                }
            };
        }
    });
}

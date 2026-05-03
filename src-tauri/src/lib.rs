use std::{
    process::{Child, Command},
    sync::Mutex,
};

use tauri::{Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};

struct SidecarState {
    child: Mutex<Option<Child>>,
}

#[tauri::command]
async fn sidecar_health() -> Result<serde_json::Value, String> {
    sidecar_request("GET".to_string(), "/health".to_string(), None).await
}

#[tauri::command]
async fn sidecar_get(path: String) -> Result<serde_json::Value, String> {
    sidecar_request("GET".to_string(), path, None).await
}

#[tauri::command]
async fn sidecar_post(path: String, body: serde_json::Value) -> Result<serde_json::Value, String> {
    sidecar_request("POST".to_string(), path, Some(body)).await
}

async fn sidecar_request(
    method: String,
    path: String,
    body: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let path = if path.starts_with('/') { path } else { format!("/{path}") };
    let url = format!("http://127.0.0.1:43117{path}");
    let client = reqwest::Client::new();
    let request = match method.as_str() {
        "POST" => client.post(url).json(&body.unwrap_or_else(|| serde_json::json!({}))),
        _ => client.get(url),
    };
    let response = request.send().await.map_err(|error| error.to_string())?;
    response.json::<serde_json::Value>().await.map_err(|error| error.to_string())
}

#[tauri::command]
fn clamp_pet_window(window: tauri::Window) -> Result<(), String> {
    clamp_window_to_screen(&window)
}

#[tauri::command]
fn start_pet_drag(window: tauri::Window) -> Result<(), String> {
    window.start_dragging().map_err(|error| error.to_string())
}

#[tauri::command]
fn open_target(kind: String, target: String) -> Result<(), String> {
    match kind.as_str() {
        "url" => {
            if !(target.starts_with("http://") || target.starts_with("https://")) {
                return Err("????? http:// ? https:// ??".to_string());
            }
            Command::new("powershell")
                .args(["-NoProfile", "-Command", "Start-Process -FilePath $args[0]"])
                .arg(target)
                .spawn()
                .map_err(|error| error.to_string())?;
        }
        "file" | "folder" => {
            Command::new("powershell")
                .args(["-NoProfile", "-Command", "Start-Process -LiteralPath $args[0]"])
                .arg(target)
                .spawn()
                .map_err(|error| error.to_string())?;
        }
        _ => return Err("??????".to_string()),
    }
    Ok(())
}

#[tauri::command]
fn show_pet_menu(window: tauri::Window) -> Result<(), String> {
    let app = window.app_handle();
    let position = window.outer_position().map_err(|error| error.to_string())?;
    let size = window.outer_size().map_err(|error| error.to_string())?;
    let menu_width = 190.0;
    let menu_height = 250.0;
    let mut x = position.x + size.width as i32 - 18;
    let mut y = position.y + ((size.height as f64 - menu_height) / 2.0).round() as i32;

    if let Some(monitor) = window
        .current_monitor()
        .map_err(|error| error.to_string())?
        .or_else(|| window.primary_monitor().ok().flatten())
    {
        let mp = monitor.position();
        let ms = monitor.size();
        let max_x = mp.x + ms.width as i32 - menu_width as i32;
        let max_y = mp.y + ms.height as i32 - menu_height as i32;
        if x > max_x {
            x = position.x - menu_width as i32 + 18;
        }
        x = x.clamp(mp.x, max_x.max(mp.x));
        y = y.clamp(mp.y, max_y.max(mp.y));
    }

    if let Some(menu) = app.get_webview_window("pet-menu") {
        menu.set_position(PhysicalPosition::new(x, y))
            .map_err(|error| error.to_string())?;
        menu.show().map_err(|error| error.to_string())?;
        menu.set_focus().map_err(|error| error.to_string())?;
        return Ok(());
    }

    WebviewWindowBuilder::new(
        app,
        "pet-menu",
        WebviewUrl::App("index.html?window=menu".into()),
    )
    .title("Desktop Pet Menu")
    .inner_size(menu_width, menu_height)
    .position(x as f64, y as f64)
    .resizable(false)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(true)
    .build()
    .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
fn hide_pet_menu(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(menu) = app.get_webview_window("pet-menu") {
        menu.hide().map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn pet_menu_action(app: tauri::AppHandle, action: String) -> Result<(), String> {
    if let Some(menu) = app.get_webview_window("pet-menu") {
        let _ = menu.hide();
    }
    app.emit("pet-menu-event", action)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn get_active_window() -> Result<serde_json::Value, String> {
    #[cfg(target_os = "windows")]
    {
        let script = r#"
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class Win32 {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
}
"@
$h = [Win32]::GetForegroundWindow()
$sb = New-Object System.Text.StringBuilder 512
[void][Win32]::GetWindowText($h, $sb, $sb.Capacity)
$pidValue = 0
[void][Win32]::GetWindowThreadProcessId($h, [ref]$pidValue)
$name = ''
try { $name = (Get-Process -Id $pidValue -ErrorAction Stop).ProcessName } catch {}
[pscustomobject]@{ title = $sb.ToString(); app = $name; pid = $pidValue } | ConvertTo-Json -Compress
"#;
        let output = Command::new("powershell")
            .args(["-NoProfile", "-Command", script])
            .output()
            .map_err(|error| error.to_string())?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).to_string());
        }
        serde_json::from_slice(&output.stdout).map_err(|error| error.to_string())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(serde_json::json!({ "title": "", "app": "unsupported", "pid": 0 }))
    }
}

fn clamp_window_to_screen(window: &tauri::Window) -> Result<(), String> {
    let window_position = window.outer_position().map_err(|error| error.to_string())?;
    set_window_position_clamped(window, window_position.x, window_position.y)
}

fn set_window_position_clamped(window: &tauri::Window, x: i32, y: i32) -> Result<(), String> {
    let monitor = window
        .current_monitor()
        .map_err(|error| error.to_string())?
        .or_else(|| window.primary_monitor().ok().flatten())
        .ok_or_else(|| "??????????".to_string())?;

    let window_size = window.outer_size().map_err(|error| error.to_string())?;
    let monitor_position = monitor.position();
    let monitor_size = monitor.size();

    let min_x = monitor_position.x;
    let min_y = monitor_position.y;
    let max_x = monitor_position.x + monitor_size.width as i32 - window_size.width as i32;
    let max_y = monitor_position.y + monitor_size.height as i32 - window_size.height as i32;

    let next_x = x.clamp(min_x, max_x.max(min_x));
    let next_y = y.clamp(min_y, max_y.max(min_y));

    window
        .set_position(PhysicalPosition::new(next_x, next_y))
        .map_err(|error| error.to_string())?;

    Ok(())
}

fn spawn_sidecar() -> Option<Child> {
    if std::env::var("DESKTOP_PET_SKIP_SIDECAR").ok().as_deref() == Some("1") {
        return None;
    }

    Command::new("node")
        .args(["--no-warnings", "sidecar/src/server.mjs"])
        .spawn()
        .ok()
}

pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_global_shortcut::Builder::new().build());
    }

    builder
        .setup(|app| {
            let child = spawn_sidecar();
            app.manage(SidecarState { child: Mutex::new(child) });
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_decorations(false);
                let _ = window.set_always_on_top(true);
                let _ = window.set_shadow(false);
            }
            #[cfg(desktop)]
            {
                use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
                let shortcut_groups: [(&str, &[&str]); 4] = [
                    ("command", &["ctrl+space", "ctrl+alt+space"]),
                    ("toggle_pet", &["ctrl+shift+p", "ctrl+alt+p"]),
                    ("toggle_reminder", &["ctrl+shift+r", "ctrl+alt+r"]),
                    ("today_summary", &["ctrl+alt+y", "ctrl+shift+y", "ctrl+shift+s", "ctrl+alt+s"]),
                ];
                for (payload, candidates) in shortcut_groups {
                    let mut registered = false;
                    let mut last_error = String::new();
                    for shortcut in candidates {
                        let payload = payload.to_string();
                        match app.global_shortcut().on_shortcut(*shortcut, move |app, _shortcut, event| {
                            if event.state == ShortcutState::Pressed {
                                let _ = app.emit("pet-shortcut", payload.as_str());
                            }
                        }) {
                            Ok(_) => {
                                registered = true;
                                break;
                            }
                            Err(error) => {
                                last_error = error.to_string();
                            }
                        }
                    }
                    if !registered {
                        eprintln!("global shortcut unavailable for {payload}: {last_error}");
                    }
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::Moved(_) => {
                let _ = clamp_window_to_screen(window);
            }
            tauri::WindowEvent::CloseRequested { .. } => {
                if let Some(state) = window.try_state::<SidecarState>() {
                    if let Ok(mut child) = state.child.lock() {
                        if let Some(mut child) = child.take() {
                            let _ = child.kill();
                        }
                    }
                }
            }
            tauri::WindowEvent::Focused(false) if window.label() == "pet-menu" => {
                let _ = window.hide();
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            sidecar_health,
            sidecar_get,
            sidecar_post,
            clamp_pet_window,
            start_pet_drag,
            open_target,
            show_pet_menu,
            hide_pet_menu,
            pet_menu_action,
            get_active_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

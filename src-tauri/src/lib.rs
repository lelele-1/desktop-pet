use std::{
    process::{Child, Command},
    sync::Mutex,
};

use tauri::{Manager, PhysicalPosition};

struct SidecarState {
    child: Mutex<Option<Child>>,
}

#[tauri::command]
async fn sidecar_health() -> Result<serde_json::Value, String> {
    let response = reqwest::get("http://127.0.0.1:43117/health")
        .await
        .map_err(|error| error.to_string())?;

    response
        .json::<serde_json::Value>()
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn clamp_pet_window(window: tauri::Window) -> Result<(), String> {
    clamp_window_to_screen(&window)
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
        .ok_or_else(|| "无法获取当前屏幕信息".to_string())?;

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
        .arg("sidecar/src/server.mjs")
        .spawn()
        .ok()
}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let child = spawn_sidecar();
            app.manage(SidecarState {
                child: Mutex::new(child),
            });
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_decorations(false);
                let _ = window.set_always_on_top(true);
                let _ = window.set_shadow(false);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            match event {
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
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            sidecar_health,
            clamp_pet_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

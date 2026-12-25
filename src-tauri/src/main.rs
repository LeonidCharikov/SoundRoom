#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::UpdaterExt;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateInfoPayload {
    version: String,
    current_version: String,
    notes: String,
    date: Option<String>,
}

#[derive(Clone, Serialize)]
struct UpdateProgressPayload {
    downloaded: u64,
    total: Option<u64>,
    percent: Option<u8>,
}

#[tauri::command]
async fn check_for_update(app: AppHandle) -> Result<Option<UpdateInfoPayload>, String> {
    let updater = app
        .updater()
        .map_err(|e| format!("Updater plugin unavailable: {e}"))?;

    match updater.check().await {
        Ok(Some(update)) => Ok(Some(UpdateInfoPayload {
            version: update.version.clone(),
            current_version: update.current_version.clone(),
            notes: update.body.clone().unwrap_or_default(),
            date: update.date.map(|d| d.to_string()),
        })),
        Ok(None) => Ok(None),
        Err(e) => Err(format!("Failed to check for updates: {e}")),
    }
}

#[tauri::command]
async fn download_and_install_update(app: AppHandle) -> Result<(), String> {
    let updater = app
        .updater()
        .map_err(|e| format!("Updater plugin unavailable: {e}"))?;

    let update = updater
        .check()
        .await
        .map_err(|e| format!("Failed to check for updates: {e}"))?
        .ok_or_else(|| "No update available.".to_string())?;

    let mut downloaded_total: u64 = 0;
    let progress_app = app.clone();

    update
        .download_and_install(
            move |chunk_length, content_length| {
                downloaded_total += chunk_length as u64;
                let percent = content_length.map(|total| {
                    if total == 0 {
                        0
                    } else {
                        ((downloaded_total.saturating_mul(100)) / total).min(100) as u8
                    }
                });
                let _ = progress_app.emit(
                    "soundroom://update-progress",
                    UpdateProgressPayload {
                        downloaded: downloaded_total,
                        total: content_length,
                        percent,
                    },
                );
            },
            || {},
        )
        .await
        .map_err(|e| format!("Failed to install update: {e}"))?;

    app.restart();
}

#[tauri::command]
fn get_app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
fn window_minimize(window: tauri::Window) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn window_toggle_maximize(window: tauri::Window) -> Result<bool, String> {
    let currently_max = window.is_maximized().map_err(|e| e.to_string())?;
    if currently_max {
        window.unmaximize().map_err(|e| e.to_string())?;
        Ok(false)
    } else {
        window.maximize().map_err(|e| e.to_string())?;
        Ok(true)
    }
}

#[tauri::command]
fn window_is_maximized(window: tauri::Window) -> Result<bool, String> {
    window.is_maximized().map_err(|e| e.to_string())
}

#[tauri::command]
fn window_close(window: tauri::Window) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            check_for_update,
            download_and_install_update,
            get_app_version,
            window_minimize,
            window_toggle_maximize,
            window_is_maximized,
            window_close
        ])
        .run(tauri::generate_context!())
        .expect("error while running Soundroom desktop application");
}

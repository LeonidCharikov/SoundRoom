#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::process::Command;
use std::time::{Duration, Instant};
use tauri::webview::WebviewBuilder;
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Url, WebviewUrl,
    WebviewWindowBuilder,
};
use tauri_plugin_updater::UpdaterExt;

const SPOTIFY_LOOPBACK_ADDR: &str = "127.0.0.1:43821";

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

#[derive(Clone, Serialize)]
struct SpotifyOAuthCallbackPayload {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
}

fn is_allowed_music_url(raw: &str) -> bool {
    if !raw.starts_with("https://") || raw.len() > 2048 {
        return false;
    }
    let after_scheme = &raw["https://".len()..];
    let host = after_scheme
        .split(['/', '?', '#'])
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    matches!(
        host.as_str(),
        "www.youtube.com"
            | "youtube.com"
            | "open.spotify.com"
            | "itunes.apple.com"
            | "soundcloud.com"
            | "de1.api.radio-browser.info"
            | "fi1.api.radio-browser.info"
            | "at1.api.radio-browser.info"
    )
}

const MAX_PROXY_RESPONSE_BYTES: usize = 4 * 1024 * 1024;

#[tauri::command]
async fn proxy_http_get(url: String) -> Result<String, String> {
    if !is_allowed_music_url(&url) {
        return Err("Blocked URL host.".to_string());
    }

    let redirect_policy = reqwest::redirect::Policy::custom(|attempt| {
        if attempt.previous().len() >= 3 {
            return attempt.error("Too many redirects.");
        }
        if !is_allowed_music_url(attempt.url().as_str()) {
            return attempt.error("Blocked redirect to untrusted host.");
        }
        attempt.follow()
    });

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .redirect(redirect_policy)
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let user_agent = if url.contains("radio-browser.info") {
        "Soundroom/1.0 (+https://github.com/LeonidCharikov/Soundroom)"
    } else {
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    };

    let mut resp = client
        .get(&url)
        .header("User-Agent", user_agent)
        .header("Accept-Language", "en-US,en;q=0.9")
        .send()
        .await
        .map_err(|e| format!("Network request failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Upstream returned HTTP {}", resp.status().as_u16()));
    }

    if let Some(len) = resp.content_length() {
        if len as usize > MAX_PROXY_RESPONSE_BYTES {
            return Err("Upstream response exceeded size limit.".to_string());
        }
    }

    let mut body_bytes = Vec::new();
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Failed to read response: {e}"))?
    {
        if body_bytes.len().saturating_add(chunk.len()) > MAX_PROXY_RESPONSE_BYTES {
            return Err("Upstream response exceeded size limit.".to_string());
        }
        body_bytes.extend_from_slice(&chunk);
    }

    String::from_utf8(body_bytes).map_err(|_| "Upstream response was not valid UTF-8.".to_string())
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
        } else if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = &input[i + 1..i + 3];
            if let Ok(val) = u8::from_str_radix(hex, 16) {
                out.push(val);
                i += 3;
                continue;
            }
            out.push(bytes[i]);
            i += 1;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn parse_oauth_query(request_line: &str) -> SpotifyOAuthCallbackPayload {
    let mut code = None;
    let mut state = None;
    let mut error = None;

    let path_and_query = request_line.split_whitespace().nth(1).unwrap_or("");
    if let Some((_, query)) = path_and_query.split_once('?') {
        for pair in query.split('&') {
            if let Some((k, v)) = pair.split_once('=') {
                let decoded = percent_decode(v);
                match k {
                    "code" => code = Some(decoded),
                    "state" => state = Some(decoded),
                    "error" => error = Some(decoded),
                    _ => {}
                }
            }
        }
    }

    SpotifyOAuthCallbackPayload { code, state, error }
}

fn open_in_system_browser(url: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let status = Command::new("powershell")
            .args([
                "-NoProfile",
                "-WindowStyle",
                "Hidden",
                "-Command",
                "Start-Process -FilePath $env:SOUNDROOM_OAUTH_URL",
            ])
            .env("SOUNDROOM_OAUTH_URL", url)
            .spawn();
        if status.is_err() {
            Command::new("rundll32")
                .args(["url.dll,FileProtocolHandler", url])
                .spawn()
                .map_err(|e| format!("Failed to open browser: {e}"))?;
        }
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("Failed to open browser: {e}"))?;
        return Ok(());
    }

    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("Failed to open browser: {e}"))?;
        return Ok(());
    }
}

#[tauri::command]
fn start_spotify_oauth_loopback(app: AppHandle, auth_url: String) -> Result<(), String> {
    if !auth_url.starts_with("https://accounts.spotify.com/authorize?") {
        return Err("Invalid Spotify authorization URL.".to_string());
    }

    let listener = TcpListener::bind(SPOTIFY_LOOPBACK_ADDR).map_err(|e| {
        format!("Could not bind local OAuth callback port 43821 ({e}). Close any pending login and retry.")
    })?;
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("Failed to configure OAuth callback listener: {e}"))?;

    open_in_system_browser(&auth_url)?;

    std::thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(180);
        while Instant::now() < deadline {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
                    let mut buf = [0u8; 4096];
                    let n = stream.read(&mut buf).unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let first_line = req.lines().next().unwrap_or("");

                    if first_line.contains("/callback") {
                        let payload = parse_oauth_query(first_line);
                        let ok = payload.code.is_some() && payload.error.is_none();
                        let body = if ok {
                            "<!doctype html><html><body style=\"background:#090A0D;color:#F3F4F6;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0\"><div style=\"text-align:center\"><h2>Spotify Connected</h2><p style=\"color:#9CA3AF\">You can close this tab and return to Soundroom.</p></div></body></html>"
                        } else {
                            "<!doctype html><html><body style=\"background:#090A0D;color:#F3F4F6;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0\"><div style=\"text-align:center\"><h2>Sign-In Cancelled</h2><p style=\"color:#9CA3AF\">You can close this tab and return to Soundroom.</p></div></body></html>"
                        };
                        let response = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                            body.len(),
                            body
                        );
                        let _ = stream.write_all(response.as_bytes());
                        let _ = stream.flush();
                        let _ = app.emit("soundroom://spotify-oauth-callback", payload);
                        break;
                    } else {
                        let _ = stream.write_all(
                            b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                        );
                    }
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(120));
                }
                Err(_) => break,
            }
        }
    });

    Ok(())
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

const EMBEDDED_WEB_PLAYER_LABEL: &str = "embedded-web-player";

const MINI_PLAYER_SERVICES: &[(&str, &str, &str)] = &[
    ("apple_music", "Apple Music — Soundroom Mini Player", "https://music.apple.com/"),
    ("spotify", "Spotify — Soundroom Mini Player", "https://open.spotify.com/"),
    ("youtube_music", "YouTube Music — Soundroom Mini Player", "https://music.youtube.com/"),
    ("soundcloud", "SoundCloud — Soundroom Mini Player", "https://soundcloud.com/"),
    ("tidal", "TIDAL — Soundroom Mini Player", "https://listen.tidal.com/"),
    ("deezer", "Deezer — Soundroom Mini Player", "https://www.deezer.com/"),
];

fn lookup_mini_player_service(service_id: &str) -> Option<(&'static str, &'static str, &'static str)> {
    MINI_PLAYER_SERVICES
        .iter()
        .copied()
        .find(|(id, _, _)| *id == service_id)
}

fn is_allowed_web_player_nav(nav_url: &Url) -> bool {
    matches!(nav_url.scheme(), "https" | "about" | "blob" | "data")
}

#[tauri::command]
async fn open_embedded_web_player(
    app: AppHandle,
    service_id: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let (_, _, url_str) = lookup_mini_player_service(service_id.trim())
        .ok_or_else(|| "Unsupported web player service.".to_string())?;
    let parsed_url: Url = url_str
        .parse()
        .map_err(|e| format!("Invalid service URL: {e}"))?;

    let safe_x = if x.is_finite() { x.max(0.0) } else { 0.0 };
    let safe_y = if y.is_finite() { y.max(0.0) } else { 0.0 };
    let safe_w = if width.is_finite() { width.max(240.0) } else { 640.0 };
    let safe_h = if height.is_finite() { height.max(180.0) } else { 360.0 };

    if let Some(existing) = app.get_webview(EMBEDDED_WEB_PLAYER_LABEL) {
        let _ = existing.set_position(LogicalPosition::new(safe_x, safe_y));
        let _ = existing.set_size(LogicalSize::new(safe_w, safe_h));
        let _ = existing.navigate(parsed_url);
        let _ = existing.show();
        return Ok(());
    }

    let main_window = app
        .get_window("main")
        .ok_or_else(|| "Main Soundroom window unavailable.".to_string())?;

    // External HTTPS webviews receive zero Tauri IPC capabilities by default (no remote.urls
    // in capabilities/default.json). Must run inside an async command to avoid WebView2 STA deadlocks.
    let builder = WebviewBuilder::new(EMBEDDED_WEB_PLAYER_LABEL, WebviewUrl::External(parsed_url))
        .on_navigation(is_allowed_web_player_nav);

    main_window
        .add_child(
            builder,
            LogicalPosition::new(safe_x, safe_y),
            LogicalSize::new(safe_w, safe_h),
        )
        .map_err(|e| format!("Could not embed web player inside Soundroom: {e}"))?;

    Ok(())
}

#[tauri::command]
async fn update_embedded_web_player_bounds(
    app: AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
) -> Result<(), String> {
    if let Some(webview) = app.get_webview(EMBEDDED_WEB_PLAYER_LABEL) {
        if !visible || width < 40.0 || height < 40.0 {
            let _ = webview.hide();
            return Ok(());
        }
        let safe_x = if x.is_finite() { x.max(0.0) } else { 0.0 };
        let safe_y = if y.is_finite() { y.max(0.0) } else { 0.0 };
        let safe_w = if width.is_finite() { width.max(40.0) } else { 640.0 };
        let safe_h = if height.is_finite() { height.max(40.0) } else { 360.0 };
        let _ = webview.set_position(LogicalPosition::new(safe_x, safe_y));
        let _ = webview.set_size(LogicalSize::new(safe_w, safe_h));
        let _ = webview.show();
    }
    Ok(())
}

#[tauri::command]
async fn hide_embedded_web_player(app: AppHandle) -> Result<(), String> {
    if let Some(webview) = app.get_webview(EMBEDDED_WEB_PLAYER_LABEL) {
        let _ = webview.hide();
    }
    Ok(())
}

#[tauri::command]
async fn set_embedded_web_player_zoom(app: AppHandle, zoom: f64) -> Result<(), String> {
    if let Some(webview) = app.get_webview(EMBEDDED_WEB_PLAYER_LABEL) {
        let clamped = if zoom.is_finite() {
            zoom.clamp(0.5, 1.5)
        } else {
            1.0
        };
        let _ = webview.set_zoom(clamped);
    }
    Ok(())
}

#[tauri::command]
async fn close_embedded_web_player(app: AppHandle) -> Result<(), String> {
    if let Some(webview) = app.get_webview(EMBEDDED_WEB_PLAYER_LABEL) {
        if let Ok(blank) = Url::parse("about:blank") {
            let _ = webview.navigate(blank);
        }
        let _ = webview.close();
    }
    Ok(())
}

#[tauri::command]
async fn open_mini_web_player(
    app: AppHandle,
    service_id: String,
    always_on_top: Option<bool>,
) -> Result<(), String> {
    let (id, title, url_str) = lookup_mini_player_service(service_id.trim())
        .ok_or_else(|| "Unsupported web player service.".to_string())?;
    let label = format!("mini-player-{id}");
    let pinned = always_on_top.unwrap_or(false);

    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.set_always_on_top(pinned);
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let parsed_url: Url = url_str
        .parse()
        .map_err(|e| format!("Invalid service URL: {e}"))?;

    // Must run in an async command on Windows so WebView2 initialization never deadlocks the UI thread.
    WebviewWindowBuilder::new(&app, label, WebviewUrl::External(parsed_url))
        .title(title)
        .inner_size(980.0, 680.0)
        .min_inner_size(400.0, 500.0)
        .resizable(true)
        .decorations(true)
        .focused(true)
        .always_on_top(pinned)
        .on_navigation(is_allowed_web_player_nav)
        .build()
        .map_err(|e| format!("Could not open Mini Web Player window: {e}"))?;

    Ok(())
}

#[tauri::command]
fn set_mini_web_player_always_on_top(
    app: AppHandle,
    service_id: String,
    always_on_top: bool,
) -> Result<(), String> {
    let (id, _, _) = lookup_mini_player_service(service_id.trim())
        .ok_or_else(|| "Unsupported web player service.".to_string())?;
    let label = format!("mini-player-{id}");
    if let Some(win) = app.get_webview_window(&label) {
        win.set_always_on_top(always_on_top)
            .map_err(|e| format!("Failed to update window pin state: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn close_mini_web_player(app: AppHandle, service_id: String) -> Result<(), String> {
    let (id, _, _) = lookup_mini_player_service(service_id.trim())
        .ok_or_else(|| "Unsupported web player service.".to_string())?;
    let label = format!("mini-player-{id}");
    if let Some(win) = app.get_webview_window(&label) {
        win.close().map_err(|e| format!("Failed to close mini player: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn list_open_mini_web_players(app: AppHandle) -> Vec<String> {
    MINI_PLAYER_SERVICES
        .iter()
        .filter_map(|(id, _, _)| {
            let label = format!("mini-player-{id}");
            app.get_webview_window(&label).map(|_| (*id).to_string())
        })
        .collect()
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            proxy_http_get,
            start_spotify_oauth_loopback,
            check_for_update,
            download_and_install_update,
            get_app_version,
            window_minimize,
            window_toggle_maximize,
            window_is_maximized,
            window_close,
            open_embedded_web_player,
            update_embedded_web_player_bounds,
            hide_embedded_web_player,
            set_embedded_web_player_zoom,
            close_embedded_web_player,
            open_mini_web_player,
            set_mini_web_player_always_on_top,
            close_mini_web_player,
            list_open_mini_web_players
        ])
        .run(tauri::generate_context!())
        .expect("error while running Soundroom desktop application");
}

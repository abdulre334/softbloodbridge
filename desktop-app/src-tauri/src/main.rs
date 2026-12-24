//! The Windows program: one window, one database, no network port. Everything the window asks for passes through
//! the commands below, and the rules themselves live in sbb-core.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod log;
mod shell;

use shell::{AppState, Failure, Options};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

type Answer<T> = Result<T, Failure>;

/// Every screen reads and writes through this one door. The session stays on this side and is never given to the page.
#[tauri::command(async)]
fn api(app: AppHandle, state: State<AppState>, method: String, path: String, body: Value) -> Answer<Value> {
    if path.len() > 4000 || !path.starts_with('/') || !["GET", "POST", "PATCH", "PUT", "DELETE"].contains(&method.as_str()) { return Err(Failure::new("BAD_REQUEST", "The request could not be read.")) }
    let reply = state.lock().handle(&method, &path, body)?;
    Ok(match reply {
        sbb_core::Reply::Json(status, body) => json!({ "status": status, "body": body }),
        sbb_core::Reply::File { mime, data, .. } if mime.starts_with("image/") => { use base64::Engine; json!({ "status": 200, "image": format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(data)) }) }
        sbb_core::Reply::File { name, data, .. } => {
            // The person picks the place in a normal Windows dialog. The page never learns more than the file name.
            let kind = name.rsplit('.').next().unwrap_or("").to_string();
            let Some(target) = app.dialog().file().set_file_name(&name).add_filter(kind.to_uppercase(), &[kind.as_str()]).blocking_save_file().and_then(|p| p.into_path().ok()) else { return Ok(json!({ "status": 200, "saved": null })) };
            std::fs::write(&target, data).map_err(|e| Failure::new("FILE", format!("The file could not be saved: {e}")))?;
            json!({ "status": 200, "saved": target.file_name().map(|n| n.to_string_lossy()) })
        }
    })
}

#[tauri::command(async)]
fn app_info(app: AppHandle, state: State<AppState>) -> Value { let mut v = state.lock().info(); v["version"] = app.package_info().version.to_string().into(); v }

/// Copies the database. With `choose`, the person picks the file in a Windows dialog.
#[tauri::command(async)]
fn backup_now(app: AppHandle, state: State<AppState>, choose: bool) -> Answer<Option<String>> {
    state.lock().may_manage()?;
    let name = format!("SoftBloodBridge {}.sbbackup", sbb_core::backup::stamp());
    let target = if choose { app.dialog().file().set_title("Save a backup").set_file_name(&name).add_filter("SoftBloodBridge backup", &["sbbackup"]).blocking_save_file().and_then(|p| p.into_path().ok()) } else { Some(state.lock().backup_folder().join(name)) };
    let Some(target) = target else { return Ok(None) };
    state.lock().backup(&target)?;
    Ok(Some(target.to_string_lossy().into_owned()))
}

/// Restores a backup after checking it. `file` is a name from the backup folder; without it the person picks a file.
#[tauri::command(async)]
fn restore_backup(app: AppHandle, state: State<AppState>, file: Option<String>) -> Answer<Option<Value>> {
    state.lock().may_manage()?;
    let source = match file {
        // Only a plain file name from the list, never a path.
        Some(n) if n.ends_with(".sbbackup") && !n.contains(['/', '\\', ':']) && !n.contains("..") => Some(state.lock().backup_folder().join(n)),
        Some(_) => return Err(Failure::new("BAD_REQUEST", "Choose a backup from the list.")),
        None => app.dialog().file().set_title("Choose a backup").add_filter("SoftBloodBridge backup", &["sbbackup"]).blocking_pick_file().and_then(|p| p.into_path().ok()),
    };
    match source { Some(s) => state.lock().restore(&s).map(Some), None => Ok(None) }
}

#[tauri::command(async)]
fn backup_options(app: AppHandle, state: State<AppState>, daily: bool, keep: usize, change_folder: bool) -> Answer<()> {
    state.lock().may_manage()?;
    let folder = if change_folder { app.dialog().file().set_title("Choose the backup folder").blocking_pick_folder().and_then(|p| p.into_path().ok()) } else { None };
    let mut s = state.lock();
    let folder = folder.or_else(|| s.options.backup_folder.clone());
    s.save_options(Options { daily_backup: daily, keep_backups: keep.clamp(1, 365), backup_folder: folder })
}

/// Opens one of two known folders in Windows Explorer.
#[tauri::command]
fn open_place(app: AppHandle, state: State<AppState>, place: String) -> Answer<()> {
    let s = state.lock();
    let folder = match place.as_str() { "backups" => s.backup_folder(), "logs" => s.folder.join("logs"), _ => return Err(Failure::new("BAD_REQUEST", "Unknown folder.")) };
    let _ = std::fs::create_dir_all(&folder);
    app.opener().open_path(folder.to_string_lossy(), None::<&str>).map_err(|e| Failure::new("OPEN", e.to_string()))
}

/// Opens a fixed address in the browser. The page can only name it, not choose the address.
#[tauri::command]
fn open_link(app: AppHandle, name: String) -> Answer<()> {
    let url = match name.as_str() { "studio" => "https://dev-abdulrehman.netlify.app/", _ => return Err(Failure::new("BAD_REQUEST", "Unknown link.")) };
    app.opener().open_url(url, None::<&str>).map_err(|e| Failure::new("OPEN", e.to_string()))
}

fn title(app: &AppHandle, demo: bool) { if let Some(w) = app.get_webview_window("main") { let _ = w.set_title(if demo { "SoftBloodBridge (demo data)" } else { "SoftBloodBridge" }); } }

/// Changes between your own records and the separate demo database.
#[tauri::command(async)]
fn switch_mode(app: AppHandle, state: State<AppState>, demo: bool) -> Answer<()> { let r = state.lock().switch(demo); title(&app, demo); r }

/// Urgent messages appear as Windows notifications, without names or medical details beyond what the message list shows.
#[tauri::command]
fn alert(app: AppHandle, title: String, body: String) -> Answer<()> {
    let cut = |s: String, n: usize| s.chars().take(n).collect::<String>();
    app.notification().builder().title(cut(title, 120)).body(cut(body, 240)).show().map_err(|e| Failure::new("NOTIFY", e.to_string()))
}

/// Without this message a missing Windows component would look like a program that does nothing.
fn cannot_start(reason: &str) {
    log::error(&format!("the window could not start: {reason}"));
    rfd::MessageDialog::new().set_level(rfd::MessageLevel::Error).set_title("SoftBloodBridge")
        .set_description(format!("SoftBloodBridge could not open its window. Your records are safe.\n\nThe usual reason is that the Microsoft Edge WebView2 Runtime is missing. It is free: search for \"WebView2 Runtime\" on microsoft.com, install the Evergreen version and start the program again.\n\nDetails: {reason}")).show();
}

fn main() {
    let result = tauri::Builder::default()
        // A second start brings the open window to the front, so two copies never use one database.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| { if let Some(w) = app.get_webview_window("main") { let _ = w.unminimize(); let _ = w.set_focus(); } }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![api, app_info, backup_now, restore_backup, backup_options, open_place, open_link, switch_mode, alert])
        .setup(|app| {
            let folder = std::env::var_os("SBB_DATA").map(Into::into).map_or_else(|| app.path().app_local_data_dir(), Ok)?;
            log::start(&folder.join("logs"));
            log::info(&format!("SoftBloodBridge {} started", app.package_info().version));
            app.manage(AppState::open(folder.clone()));
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("SoftBloodBridge").inner_size(1360.0, 860.0).min_inner_size(900.0, 620.0).data_directory(folder.join("webview"))
                .background_color(tauri::window::Color(10, 22, 38, 255))
                // The window shows this program and nothing else. Any other address is refused.
                .on_navigation(|url| matches!((url.scheme(), url.host_str()), ("tauri", _) | ("http" | "https", Some("tauri.localhost"))) || cfg!(debug_assertions) && url.host_str() == Some("localhost"))
                .build();
            if let Err(e) = window { cannot_start(&e.to_string()); std::process::exit(1); }
            shell::housekeeping(app.handle().clone());
            Ok(())
        })
        .build(tauri::generate_context!());
    match result {
        Ok(app) => app.run(|app, event| if let tauri::RunEvent::Exit = event { app.state::<AppState>().lock().close(); log::info("closed"); }),
        Err(e) => cannot_start(&e.to_string()),
    }
}

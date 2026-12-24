// Only these commands exist for the window, and the capability file allows them one by one.
const COMMANDS: &[&str] = &["api", "app_info", "backup_now", "restore_backup", "backup_options", "open_place", "open_link", "switch_mode", "alert"];

fn main() {
    let attributes = tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS));
    if let Err(e) = tauri_build::try_build(attributes) { panic!("the build configuration is not valid: {e:#}"); }
}

//! A small log file for problems. It holds times, function names and error texts, never names, passwords or medical values.
use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::Path;
use std::sync::{Mutex, OnceLock};

const LARGEST: u64 = 1_000_000;
static FILE: OnceLock<Mutex<File>> = OnceLock::new();

pub fn start(folder: &Path) {
    let _ = std::fs::create_dir_all(folder);
    let path = folder.join("softbloodbridge.log");
    if std::fs::metadata(&path).is_ok_and(|m| m.len() > LARGEST) { let _ = std::fs::rename(&path, folder.join("softbloodbridge.old.log")); }
    if let Ok(f) = OpenOptions::new().create(true).append(true).open(path) { let _ = FILE.set(Mutex::new(f)); }
    std::panic::set_hook(Box::new(|p| error(&format!("the program stopped: {p}"))));
}
fn line(level: &str, text: &str) {
    if let Some(f) = FILE.get() { if let Ok(mut f) = f.lock() { let _ = writeln!(f, "{} {level} {}", sbb_core::db::now(), text.replace(['\r', '\n'], " ")); } }
}
pub fn info(text: &str) { line("INFO ", text); }
pub fn error(text: &str) { line("ERROR", text); }

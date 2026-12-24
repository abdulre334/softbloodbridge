//! Backups are complete copies of the database in one file. A restore checks the file first and keeps the old data.
use crate::db::{self, APPLICATION_ID, SCHEMA_VERSION};
use crate::error::{bad, Fail, Res};
use crate::App;
use rusqlite::{Connection, OpenFlags};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

pub const EXTENSION: &str = "sbbackup";

/// Writes a consistent copy next to the target, checks it, then moves it into place. A failed backup never replaces a good one.
pub fn write(c: &Connection, target: &Path) -> Res<()> {
    if let Some(dir) = target.parent() { std::fs::create_dir_all(dir)?; }
    let part = target.with_extension("part");
    let _ = std::fs::remove_file(&part);
    c.execute("vacuum into ?", [part.to_string_lossy()])?;
    let checked = check(&part);
    if checked.is_err() { let _ = std::fs::remove_file(&part); }
    checked?;
    std::fs::rename(&part, target)?;
    Ok(())
}
/// Refuses files that are not a complete SoftBloodBridge database. Says what is inside.
pub fn check(file: &Path) -> Res<Value> {
    let refuse = |why: &str| bad(format!("This file cannot be restored. {why}"));
    let c = Connection::open_with_flags(file, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX).map_err(|_| refuse("It could not be opened."))?;
    let number = |sql: &str| c.query_row(sql, [], |r| r.get::<_, i64>(0)).map_err(|_| refuse("It is not a SoftBloodBridge backup, or it is damaged."));
    if number("pragma application_id")? != APPLICATION_ID { return Err(refuse("It is not a SoftBloodBridge backup.")) }
    let version = number("pragma user_version")?;
    if version > SCHEMA_VERSION { return Err(refuse("It was made by a newer version. Update the program first.")) }
    let state: String = c.query_row("pragma integrity_check", [], |r| r.get(0)).map_err(|_| refuse("It is damaged."))?;
    if state != "ok" { return Err(refuse("It is damaged.")) }
    if c.prepare("pragma foreign_key_check").and_then(|mut s| s.exists([])).unwrap_or(true) { return Err(refuse("Its records do not fit together.")) }
    Ok(json!({ "version": version, "users": number("select count(*) from users")?, "donors": number("select count(*) from donors")?, "units": number("select count(*) from blood_units")?, "organizations": number("select count(*) from organizations")? }))
}
pub fn stamp() -> String { db::now()[..23].replace([':', '.'], "-") }

impl App {
    pub fn backup(&self, target: &Path) -> Res<()> { write(&self.conn, target) }
    /// Automatic daily copy. Keeps the newest `keep` files and never touches other files in the folder.
    pub fn daily_backup(&self, folder: &Path, keep: usize) -> Res<Option<PathBuf>> {
        std::fs::create_dir_all(folder)?;
        let mut old: Vec<PathBuf> = std::fs::read_dir(folder)?.flatten().map(|e| e.path()).filter(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("auto-") && n.ends_with(EXTENSION))).collect();
        old.sort();
        let today = format!("auto-{}", db::today());
        if old.iter().any(|p| p.to_string_lossy().contains(&today)) || !self.has_accounts()? { return Ok(None) }
        let target = folder.join(format!("auto-{}.{EXTENSION}", stamp()));
        self.backup(&target)?;
        old.push(target.clone());
        for p in old.iter().take(old.len().saturating_sub(keep)) { let _ = std::fs::remove_file(p); }
        Ok(Some(target))
    }
    /// Replaces the open database with a checked backup. The current data is kept in a "before-restore" file first.
    pub fn restore(&mut self, file: &Path, safety_folder: &Path) -> Res<PathBuf> {
        check(file)?;
        let kept = safety_folder.join(format!("before-restore-{}.{EXTENSION}", stamp()));
        self.backup(&kept)?;
        let source = Connection::open_with_flags(file, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        rusqlite::backup::Backup::new(&source, &mut self.conn)?.run_to_completion(1000, std::time::Duration::ZERO, None)?;
        drop(source);
        self.conn.flush_prepared_statement_cache();
        db::migrate(&mut self.conn)?;
        self.conn.execute("delete from sessions", [])?;
        Ok(kept)
    }
    /// Quick health check for the Data page.
    pub fn verify(&self) -> Res<()> {
        let s: String = self.conn.query_row("pragma quick_check", [], |r| r.get(0))?;
        if s == "ok" { Ok(()) } else { Err(Fail { internal: Some(s), ..Fail::new(500, "DB_DAMAGED", "The database file is damaged. Restore the latest backup.") }) }
    }
    /// Folds the write-ahead log into the main file, so the folder holds one complete file after closing.
    pub fn close(&self) { let _ = self.conn.execute_batch("pragma optimize; pragma wal_checkpoint(truncate);"); }
}

//! The open database, who is signed in, and backup options. One lock guards all of it.
use crate::log;
use sbb_core::{backup, App, Reply};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;
use tauri::{AppHandle, Manager};

#[derive(Debug, Serialize)]
pub struct Failure { pub code: String, pub message: String }
impl Failure { pub fn new(code: &str, message: impl Into<String>) -> Self { Self { code: code.into(), message: message.into() } } }
impl From<sbb_core::error::Fail> for Failure {
    fn from(f: sbb_core::error::Fail) -> Self { if let Some(i) = &f.internal { log::error(i); } Self::new(f.code, f.message) }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Options { pub daily_backup: bool, pub keep_backups: usize, pub backup_folder: Option<PathBuf> }
impl Default for Options { fn default() -> Self { Self { daily_backup: true, keep_backups: 14, backup_folder: None } } }

pub struct Shell { pub folder: PathBuf, pub options: Options, app: Option<App>, problem: Option<String>, session: Option<String>, demo: bool, last_backup_problem: Option<String> }
pub struct AppState(Mutex<Shell>);

impl AppState {
    pub fn open(folder: PathBuf) -> Self {
        let options = std::fs::read(folder.join("options.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        let mut s = Shell { folder, options, app: None, problem: None, session: None, demo: false, last_backup_problem: None };
        s.load();
        Self(Mutex::new(s))
    }
    /// A panic in one command must not lock everyone out, so a poisoned lock is still used.
    pub fn lock(&self) -> MutexGuard<'_, Shell> { self.0.lock().unwrap_or_else(|p| p.into_inner()) }
}

impl Shell {
    fn file(&self) -> PathBuf { if self.demo { self.folder.join("demo").join("demo.db") } else { self.folder.join("softbloodbridge.db") } }
    fn load(&mut self) {
        self.session = None;
        self.app = None;
        match App::open(&self.file()) {
            Ok(a) => { self.problem = None; self.app = Some(a); }
            Err(f) => { log::error(&format!("database: {:?}", f)); self.problem = Some(f.message); }
        }
    }
    fn app(&mut self) -> Result<&mut App, Failure> { let p = self.problem.clone(); self.app.as_mut().ok_or_else(|| Failure::new("DB_DAMAGED", p.unwrap_or_else(|| "The database is not open.".into()))) }

    pub fn handle(&mut self, method: &str, path: &str, body: Value) -> Result<Reply, Failure> {
        let session = self.session.clone();
        let o = self.app()?.handle(session.as_deref(), method, path, body);
        if let Some(p) = &o.problem { log::error(&format!("{method} {}: {p}", path.split('?').next().unwrap_or(""))); }
        if let Some(s) = o.session { self.session = s; }
        Ok(o.reply)
    }

    /// Backups hold every record of every organization, so only the platform administrator may handle them.
    /// Before the first account exists, or when the database cannot be opened, whoever is at the computer may restore.
    pub fn may_manage(&mut self) -> Result<(), Failure> {
        if self.demo { return Err(Failure::new("DEMO", "Demo data is not backed up. Open your own records first.")) }
        let session = self.session.clone();
        let Some(app) = &self.app else { return Ok(()) };
        if !app.has_accounts()? || app.allowed(session.as_deref(), "platform.settings")? { return Ok(()) }
        Err(Failure::new("FORBIDDEN", "Only the platform administrator can do this. Log in with that account."))
    }
    pub fn backup_folder(&self) -> PathBuf { self.options.backup_folder.clone().unwrap_or_else(|| self.folder.join("backups")) }
    pub fn backup(&mut self, target: &Path) -> Result<(), Failure> {
        let session = self.session.clone();
        let app = self.app()?;
        app.backup(target)?;
        app.note(session.as_deref(), "platform.backup", Value::Null)?;
        self.last_backup_problem = None;
        Ok(())
    }
    pub fn restore(&mut self, file: &Path) -> Result<Value, Failure> {
        let summary = backup::check(file)?;
        let safety = self.backup_folder();
        if let Some(app) = self.app.as_mut() {
            app.restore(file, &safety)?;
        } else {
            // The database could not be opened. Set the damaged file aside, never delete it, and put the checked copy in its place.
            let (now, target) = (backup::stamp(), self.file());
            for end in ["", "-wal", "-shm"] { let p = PathBuf::from(format!("{}{end}", target.display())); if p.exists() { std::fs::rename(&p, format!("{}.damaged-{now}{end}", target.display())).map_err(sbb_core::error::Fail::from)?; } }
            std::fs::copy(file, &target).map_err(sbb_core::error::Fail::from)?;
            self.load();
        }
        self.session = None;
        self.app()?.note(None, "platform.restore", summary.clone())?;
        log::info("a backup was restored");
        Ok(summary)
    }
    pub fn save_options(&mut self, o: Options) -> Result<(), Failure> {
        if let Some(f) = &o.backup_folder { std::fs::create_dir_all(f).map_err(|e| Failure::new("FILE", format!("This folder cannot be used: {e}")))?; }
        std::fs::write(self.folder.join("options.json"), serde_json::to_vec_pretty(&o).unwrap_or_default()).map_err(|e| Failure::new("FILE", format!("The options could not be saved: {e}")))?;
        self.options = o;
        Ok(())
    }
    /// The demo has its own file and is rebuilt once a day, so its dates stay current. Real records are never touched.
    pub fn switch(&mut self, demo: bool) -> Result<(), Failure> {
        if let Some(a) = &self.app { a.close(); }
        self.demo = demo;
        if demo {
            self.app = None;
            let today = &backup::stamp()[..10];
            let mark = self.folder.join("demo").join("made-on.txt");
            if std::fs::read_to_string(&mark).ok().as_deref() != Some(today) { let _ = std::fs::remove_dir_all(self.folder.join("demo")); }
            self.load();
            let app = self.app()?;
            if !app.has_accounts()? { app.load_demo()?; app.run_jobs()?; let _ = std::fs::write(mark, today); }
        } else { self.load(); }
        Ok(())
    }
    pub fn info(&mut self) -> Value {
        let base = json!({ "demo": self.demo, "problem": self.problem, "manage": false });
        if self.demo || self.may_manage().is_err() { return base }
        let mut backups: Vec<Value> = std::fs::read_dir(self.backup_folder()).into_iter().flatten().flatten().filter_map(|e| {
            let (name, meta) = (e.file_name().to_string_lossy().into_owned(), e.metadata().ok()?);
            let when = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64;
            name.ends_with(".sbbackup").then(|| json!({ "name": name, "size": meta.len(), "at": when }))
        }).collect();
        backups.sort_by_key(|b| std::cmp::Reverse(b["at"].as_u64()));
        backups.truncate(50);
        json!({ "demo": self.demo, "problem": self.problem, "manage": true, "folder": self.folder, "backupFolder": self.backup_folder(), "backups": backups, "options": self.options, "backupProblem": self.last_backup_problem })
    }
    fn hourly(&mut self) {
        let (folder, options, demo) = (self.backup_folder(), self.options.clone(), self.demo);
        let Some(app) = self.app.as_mut() else { return };
        if let Err(f) = app.run_jobs() { log::error(&format!("housekeeping: {f:?}")); }
        if options.daily_backup && !demo {
            match app.daily_backup(&folder, options.keep_backups) { Ok(Some(_)) => { self.last_backup_problem = None; log::info("daily backup written"); } Ok(None) => {} Err(f) => { log::error(&format!("daily backup: {f:?}")); self.last_backup_problem = Some(f.message); } }
        }
    }
    pub fn close(&mut self) { if let Some(a) = &self.app { a.close(); } }
}

/// Alerts, expiry and the daily backup: shortly after the start, then every hour while the program is open. Nothing runs after it closes.
pub fn housekeeping(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(3));
        loop { app.state::<AppState>().lock().hourly(); std::thread::sleep(Duration::from_secs(3600)); }
    });
}

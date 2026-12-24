use serde_json::{json, Map, Value};
use std::collections::BTreeMap;

pub type Res<T> = Result<T, Fail>;

/// Every failure leaves the core as { error: { code, message, fields? } }. Internals go to the log, never to the screen.
#[derive(Debug)]
pub struct Fail { pub status: u16, pub code: &'static str, pub message: String, pub fields: BTreeMap<String, String>, pub internal: Option<String> }

impl Fail {
    pub fn new(status: u16, code: &'static str, message: impl Into<String>) -> Self { Self { status, code, message: message.into(), fields: BTreeMap::new(), internal: None } }
    pub fn internal(what: impl Into<String>) -> Self {
        Self { internal: Some(what.into()), ..Self::new(500, "INTERNAL", "Something went wrong. The problem was written to the log.") }
    }
    pub fn body(&self) -> Value {
        let mut e = Map::from_iter([("code".to_string(), json!(self.code)), ("message".to_string(), json!(self.message))]);
        if !self.fields.is_empty() { e.insert("fields".into(), json!(self.fields)); }
        json!({ "error": e })
    }
}
pub fn bad(message: impl Into<String>) -> Fail { Fail::new(400, "BAD_REQUEST", message) }
/// One wrong field, shown next to that field.
pub fn field(name: &str, message: impl Into<String>) -> Fail { let mut f = bad("Check the highlighted fields."); f.fields.insert(name.into(), message.into()); f }
pub fn forbidden(message: impl Into<String>) -> Fail { Fail::new(403, "FORBIDDEN", message) }
pub fn denied() -> Fail { forbidden("You do not have permission to do this.") }
pub fn not_found(what: &str) -> Fail { Fail::new(404, "NOT_FOUND", format!("{what} not found.")) }
/// A rule or the current state of the record does not allow the action.
pub fn conflict(message: impl Into<String>) -> Fail { Fail::new(409, "CONFLICT", message) }

impl From<rusqlite::Error> for Fail {
    fn from(e: rusqlite::Error) -> Self {
        use rusqlite::ErrorCode::*;
        match e.sqlite_error_code() {
            Some(ConstraintViolation) if e.to_string().contains("UNIQUE") => conflict("That record already exists, or someone else changed it first. Refresh and try again."),
            Some(DatabaseBusy | DatabaseLocked) => conflict("The database is busy. Try again in a moment."),
            Some(DiskFull) => Fail { internal: Some(e.to_string()), ..Fail::new(507, "DISK_FULL", "The disk is full. Free some space, then try again. Nothing was saved.") },
            Some(DatabaseCorrupt | NotADatabase) => Fail { internal: Some(e.to_string()), ..Fail::new(500, "DB_DAMAGED", "The database file is damaged. Restore the latest backup.") },
            Some(ReadOnly | CannotOpen | PermissionDenied) => Fail { internal: Some(e.to_string()), ..Fail::new(500, "DB_ACCESS", "The database file cannot be opened or written. Check that the disk is not read-only.") },
            _ => Fail::internal(e.to_string()),
        }
    }
}
impl From<std::io::Error> for Fail { fn from(e: std::io::Error) -> Self { Fail { message: format!("The file could not be used: {e}"), ..Fail::internal(e.to_string()) } } }

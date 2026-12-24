//! SoftBloodBridge core. One `App` owns one database file. The desktop window talks to it through `App::handle`
//! with a method, a path and JSON, and every rule and permission is checked here, not in the interface.
pub mod backup;
pub mod db;
pub mod demo;
pub mod domain;
pub mod error;
mod auth;
mod donations;
mod donors;
mod export;
mod form;
mod inventory;
mod jobs;
mod lab;
mod notify;
mod organizations;
mod patients;
mod platform;
mod public;
mod reports;
mod requests;
mod transfers;

use db::{Get, Row, Sql};
use error::{denied, not_found, Fail, Res};
use form::Form;
use rusqlite::Connection;
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::Instant;

pub struct App { pub(crate) conn: Connection, path: PathBuf, slow_down: bool, limits: HashMap<String, (Instant, u32)>, dummy_hash: String }

#[derive(Debug)]
pub enum Reply { Json(u16, Value), File { mime: String, name: String, data: Vec<u8> } }
/// `session` is set when the call signed someone in (Some(Some(token))) or out (Some(None)).
pub struct Outcome { pub reply: Reply, pub session: Option<Option<String>>, pub problem: Option<String> }

pub(crate) struct Auth { pub user: Row, pub org: Option<Row>, pub permissions: HashSet<String>, pub donor_id: Option<String>, pub session_id: String, pub token_hash: String }

/// One request: the open transaction, who is asking, and what they sent.
pub(crate) struct Ctx<'a> {
    pub c: &'a Connection, pub auth: Option<Auth>, pub query: BTreeMap<String, String>, pub body: Value,
    pub session: Option<Option<String>>, pub keep: bool, pub dummy_hash: &'a str,
}
pub(crate) fn ok(data: impl Into<Value>) -> Res<Reply> { Ok(Reply::Json(200, json!({ "data": data.into() }))) }
pub(crate) fn created(data: impl Into<Value>) -> Res<Reply> { Ok(Reply::Json(201, json!({ "data": data.into() }))) }

pub(crate) struct Page { page: i64, size: i64, pub q: Option<String>, sort: Option<(String, bool)> }

impl Ctx<'_> {
    pub fn me(&self) -> Res<&Auth> { self.auth.as_ref().ok_or_else(|| Fail::new(401, "UNAUTHENTICATED", "Log in to continue.")) }
    pub fn can(&self, p: &str) -> bool { self.auth.as_ref().is_some_and(|a| a.permissions.contains(p)) }
    pub fn uid(&self) -> &str { self.auth.as_ref().map_or("", |a| a.user.s("id")) }
    pub fn org_row(&self) -> Res<&Row> { self.auth.as_ref().and_then(|a| a.org.as_ref()).ok_or_else(denied) }
    /// Organization of the signed-in staff member. Every organization-owned query filters on this.
    pub fn org(&self) -> Res<&str> { Ok(self.org_row()?.s("id")) }

    /// The caller needs at least one of the permissions, and an approved organization for operational work.
    pub fn need(&self, any: &[&str]) -> Res<()> {
        let me = self.me()?;
        let held: Vec<&&str> = any.iter().filter(|p| me.permissions.contains(**p)).collect();
        if held.is_empty() { return Err(denied()) }
        if held.iter().all(|p| p.starts_with("platform.")) { return Ok(()) }
        let status = self.org_row()?.s("status");
        if status == "ACTIVE" || (status == "PENDING" && held.iter().all(|p| p.starts_with("org."))) { return Ok(()) }
        Err(Fail::new(403, "ORG_INACTIVE", if status == "PENDING" { "Your organization is waiting for approval by the platform administrator." } else { "Your organization is suspended. Contact the platform administrator." }))
    }
    pub fn role(&self, role: &str) -> Res<()> { if self.me()?.user.s("role") == role { Ok(()) } else { Err(denied()) } }

    pub fn form(&self) -> Form { Form::new(&self.body) }
    pub fn filters(&self) -> Form { Form::new(&Value::Object(self.query.iter().map(|(k, v)| (k.clone(), Value::String(v.clone()))).collect())) }
    pub fn paging(&self, f: &Form) -> Res<Page> {
        let page = Page {
            page: f.opt_int("page", 1, 100_000).unwrap_or(1), size: f.opt_int("pageSize", 1, 100).unwrap_or(20), q: f.opt_text("q", 100),
            sort: match self.query.get("sort").map(|s| s.split_once(':').unwrap_or((s, ""))) {
                Some((k, d @ ("asc" | "desc"))) if !k.is_empty() && k.chars().all(|c| c.is_ascii_alphabetic()) => Some((k.into(), d == "desc")),
                Some(_) => { f.err("sort", "This sort order does not exist."); None } None => None,
            },
        };
        f.done()?;
        Ok(page)
    }
    /// Runs a list query with paging. `columns` is the allow-list for sorting; anything else keeps the usual order.
    pub fn list(&self, q: Sql, p: &Page, columns: &[(&str, &str)], usual: &str) -> Res<Reply> {
        let (rows, total) = self.page(q, p, columns, usual)?;
        Ok(Self::paged(rows, p, total))
    }
    pub fn paged(rows: Vec<Row>, p: &Page, total: i64) -> Reply { Reply::Json(200, json!({ "data": rows, "page": p.page, "pageSize": p.size, "total": total })) }
    pub fn page(&self, q: Sql, p: &Page, columns: &[(&str, &str)], usual: &str) -> Res<(Vec<Row>, i64)> {
        let total = db::count(self.c, &Sql { text: format!("select count(*) from ({})", q.text), args: q.args.clone() })?;
        let chosen = p.sort.as_ref().and_then(|(k, desc)| columns.iter().find(|(name, _)| name == k).map(|(_, col)| format!("{col} {} nulls last, ", if *desc { "desc" } else { "asc" }))).unwrap_or_default();
        let q = q.add(&format!(" order by {chosen}{usual} limit ? offset ?"), args![p.size, (p.page - 1) * p.size]);
        Ok((db::all(self.c, &q)?, total))
    }

    /// Records who did what. Never put passwords, codes or medical values in `details`.
    pub fn audit(&self, action: &str, entity: &str, id: Option<&str>, details: Value) -> Res<()> {
        self.audit_for(action, entity, id, details, self.auth.as_ref().and_then(|a| a.org.as_ref()).map(|o| o.s("id")))
    }
    pub fn audit_for(&self, action: &str, entity: &str, id: Option<&str>, details: Value, org: Option<&str>) -> Res<()> {
        let user = self.auth.as_ref().map(|a| &a.user);
        db::insert(self.c, "audit_logs", json!({ "action": action, "entity": entity, "entityId": id, "details": details, "userId": user.map(|u| u.s("id")), "userEmail": user.map(|u| u.s("email")), "organizationId": org }))?;
        Ok(())
    }
    pub fn org_settings(&self, org: &str) -> Res<Row> { org_settings(self.c, org) }
}
pub(crate) fn org_settings(c: &Connection, org: &str) -> Res<Row> {
    db::one(c, &Sql::new("select * from organization_settings where organization_id = ?", args![org]))?.ok_or_else(|| not_found("Organization"))
}

impl App {
    /// Opens (or creates) a database and brings it up to date. A copy is kept before any upgrade.
    pub fn open(path: &Path) -> Res<Self> {
        if let Some(dir) = path.parent() { std::fs::create_dir_all(dir)?; }
        let mut conn = db::open(path)?;
        let before = db::version(&conn)?;
        if before > 0 && before < db::SCHEMA_VERSION { backup::write(&conn, &path.with_file_name(format!("before-upgrade-v{before}-{}.sbbackup", db::today())))?; }
        db::migrate(&mut conn)?;
        // Nobody stays signed in after the program closes.
        conn.execute("delete from sessions", [])?;
        Ok(Self { conn, path: path.into(), slow_down: true, limits: HashMap::new(), dummy_hash: auth::hash("not-a-real-password")? })
    }
    pub fn has_accounts(&self) -> Res<bool> { db::exists(&self.conn, "select 1 from users limit 1", vec![]) }
    pub fn connection(&self) -> &Connection { &self.conn }
    pub fn path(&self) -> &Path { &self.path }
    /// For automated tests, which send hundreds of requests in a few seconds.
    pub fn without_limits(mut self) -> Self { self.slow_down = false; self }

    /// Checks a permission for work outside `handle`, such as backups.
    pub fn allowed(&self, session: Option<&str>, permission: &str) -> Res<bool> {
        Ok(match session { Some(t) => auth::load(&self.conn, t)?.is_some_and(|a| a.permissions.contains(permission)), None => false })
    }
    pub fn note(&self, session: Option<&str>, action: &str, details: Value) -> Res<()> {
        let auth = match session { Some(t) => auth::load(&self.conn, t)?, None => None };
        Ctx { c: &self.conn, auth, query: BTreeMap::new(), body: Value::Null, session: None, keep: false, dummy_hash: "" }.audit(action, "system", None, details)
    }

    fn limited(&mut self, method: &str, path: &str, body: &Value, session: Option<&str>) -> Res<()> {
        if !self.slow_down { return Ok(()) }
        let email = body.get("email").and_then(Value::as_str).unwrap_or("").to_lowercase();
        let (key, minutes, most, message) = match (method, path) {
            ("POST", "/auth/login") => (format!("login|{email}"), 15, 10, "Too many login attempts. Wait 15 minutes and try again."),
            ("POST", "/auth/forgot-password" | "/auth/reset-password" | "/auth/invite-details" | "/auth/accept-invite") => (path.to_string(), 60, 40, "Too many attempts. Wait an hour and try again."),
            ("POST", "/public/contact") => ("contact".into(), 60, 5, "You have sent several messages. Wait an hour and try again."),
            ("POST", "/requests" | "/me/requests") => (format!("request|{}", session.unwrap_or("")), 60, 10, "You have sent many blood requests this hour. Contact the organization directly."),
            _ => return Ok(()),
        };
        self.limits.retain(|_, (start, _)| start.elapsed().as_secs() < 3600);
        let slot = self.limits.entry(key).or_insert((Instant::now(), 0));
        if slot.0.elapsed().as_secs() >= minutes * 60 { *slot = (Instant::now(), 0); }
        slot.1 += 1;
        if slot.1 > most { return Err(Fail::new(429, "RATE_LIMITED", message)) }
        Ok(())
    }

    /// Answers one request inside one transaction: everything is saved, or nothing is.
    pub fn handle(&mut self, session: Option<&str>, method: &str, url: &str, body: Value) -> Outcome {
        let (path, search) = url.split_once('?').unwrap_or((url, ""));
        let result = self.limited(method, path, &body, session).and_then(|()| {
            // Take the write lock at the start, so a request never fails halfway because of another one.
            let tx = self.conn.transaction_with_behavior(if method == "GET" && !path.starts_with("/patients/") { rusqlite::TransactionBehavior::Deferred } else { rusqlite::TransactionBehavior::Immediate })?;
            let auth = match session { Some(t) => auth::load(&tx, t)?, None => None };
            let mut ctx = Ctx { c: &tx, auth, query: parse_query(search), body, session: None, keep: false, dummy_hash: &self.dummy_hash };
            let reply = route(&mut ctx, method, path);
            let (new_session, keep) = (ctx.session.take(), ctx.keep);
            drop(ctx);
            if reply.is_ok() || keep { tx.commit()?; }
            reply.map(|r| (r, new_session))
        });
        match result {
            Ok((reply, session)) => Outcome { reply, session, problem: None },
            Err(f) => Outcome { reply: Reply::Json(f.status, f.body()), session: None, problem: f.internal },
        }
    }
    pub fn run_jobs(&mut self) -> Res<()> { let tx = self.conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?; jobs::run(&tx)?; tx.commit()?; Ok(()) }
}

fn parse_query(s: &str) -> BTreeMap<String, String> {
    let decode = |s: &str| {
        let b = s.as_bytes();
        let (mut out, mut i) = (Vec::with_capacity(b.len()), 0);
        while i < b.len() {
            match b[i] {
                b'+' => out.push(b' '),
                b'%' if i + 2 < b.len() && s.get(i + 1..i + 3).is_some_and(|h| u8::from_str_radix(h, 16).is_ok()) => { out.push(u8::from_str_radix(&s[i + 1..i + 3], 16).unwrap_or(0)); i += 2 }
                x => out.push(x),
            }
            i += 1;
        }
        String::from_utf8_lossy(&out).into_owned()
    };
    // "?status=" means "no filter".
    s.split('&').filter_map(|p| p.split_once('=')).map(|(k, v)| (decode(k), decode(v))).filter(|(_, v)| !v.is_empty()).collect()
}

/// Record ids are checked here, so a handler only ever sees a real one.
fn id(s: &str) -> Res<&str> { if s.len() == 36 && uuid::Uuid::try_parse(s).is_ok() { Ok(s) } else { Err(not_found("Record")) } }

fn route(c: &mut Ctx, method: &str, path: &str) -> Res<Reply> {
    let parts: Vec<&str> = path.trim_matches('/').split('/').collect();
    match (method, parts.as_slice()) {
        ("GET", ["health"]) => ok(json!({ "status": "ok" })),

        ("GET", ["public", "config"]) => public::config(c),
        ("GET", ["public", "stats"]) => public::stats(c),
        ("GET", ["public", "organizations"]) => public::organizations(c),
        ("GET", ["public", "availability"]) => public::availability(c),
        ("GET", ["public", "emergencies"]) => public::emergencies(c),
        ("POST", ["public", "contact"]) => public::contact(c),
        ("GET", ["public", "files", x]) => public::file(c, id(x)?),

        ("GET", ["auth", "setup"]) => auth::setup_needed(c),
        ("POST", ["auth", "setup"]) => auth::setup(c),
        ("POST", ["auth", "register", "donor"]) => auth::register_donor(c),
        ("POST", ["auth", "register", "patient"]) => auth::register_patient(c),
        ("POST", ["auth", "register", "organization"]) => auth::register_organization(c),
        ("POST", ["auth", "login"]) => auth::login(c),
        ("POST", ["auth", "logout"]) => auth::logout(c),
        ("GET", ["auth", "me"]) => auth::me(c),
        ("POST", ["auth", "forgot-password"]) => auth::forgot(c),
        ("POST", ["auth", "reset-password"]) => auth::reset(c),
        ("POST", ["auth", "invite-details"]) => auth::invite_details(c),
        ("POST", ["auth", "accept-invite"]) => auth::accept_invite(c),
        ("PATCH", ["auth", "profile"]) => auth::profile(c),
        ("POST", ["auth", "change-password"]) => auth::change_password(c),

        ("GET", ["dashboard"]) => reports::dashboard(c),
        ("GET", ["dashboard", "system"]) => reports::system(c),
        ("GET", ["reports"]) => reports::index(c),
        ("GET", ["reports", key]) => reports::show(c, key),
        ("GET", ["search"]) => reports::search(c),

        ("GET", ["organization", "directory"]) => organizations::directory(c),
        ("GET", ["organization"]) => organizations::show(c),
        ("PATCH", ["organization"]) => organizations::save(c),
        ("PUT", ["organization", "logo"]) => organizations::logo(c),
        ("PATCH", ["organization", "settings"]) => organizations::settings(c),
        ("GET", ["organization", "departments"]) => organizations::departments(c),
        ("POST", ["organization", "departments"]) => organizations::add_department(c),
        ("PATCH", ["organization", "departments", x]) => organizations::edit_department(c, id(x)?),
        ("GET", ["staff"]) => organizations::staff(c),
        ("GET", ["staff", "invitations"]) => organizations::invitations(c),
        ("POST", ["staff", "invitations"]) => organizations::invite(c),
        ("DELETE", ["staff", "invitations", x]) => organizations::cancel_invite(c, id(x)?),
        ("PATCH", ["staff", x]) => organizations::edit_staff(c, id(x)?),
        ("POST", ["staff", x, "reset-link"]) => organizations::reset_code(c, id(x)?),

        ("GET", ["donors"]) => donors::list(c),
        ("POST", ["donors"]) => donors::create(c),
        ("GET", ["donors", "search"]) => donors::search(c),
        ("GET", ["donors", x]) => donors::show(c, id(x)?),
        ("PATCH", ["donors", x]) => donors::edit(c, id(x)?),
        ("PUT", ["donors", x, "consents"]) => donors::consents(c, id(x)?),
        ("POST", ["donors", x, "verification"]) => donors::verification(c, id(x)?),
        ("POST", ["donors", x, "screenings"]) => donors::screening(c, id(x)?),
        ("POST", ["donors", x, "contact-requests"]) => donors::contact(c, id(x)?),
        ("GET", ["me", "donor"]) => donors::mine(c),
        ("PATCH", ["me", "donor"]) => donors::edit_mine(c),
        ("PUT", ["me", "donor", "consents"]) => donors::my_consents(c),
        ("POST", ["me", "donor", "organizations"]) => donors::join(c),
        ("POST", ["me", "donor", "contact-requests", x]) => donors::respond(c, id(x)?),

        ("GET", ["donations"]) => donations::list(c),
        ("POST", ["donations"]) => donations::create(c),
        ("GET", ["donations", x]) => donations::show(c, id(x)?),

        ("GET", ["inventory", "summary"]) => inventory::summary(c),
        ("GET", ["inventory", "outlook"]) => inventory::outlook(c),
        ("GET", ["inventory", "units"]) => inventory::units(c),
        ("GET", ["inventory", "transactions"]) => inventory::transactions(c),
        ("GET", ["inventory", "units", x]) => inventory::unit(c, id(x)?),
        ("POST", ["inventory", "units", x, "release"]) => inventory::release(c, id(x)?),
        ("POST", ["inventory", "units", x, "quarantine"]) => inventory::take_out(c, id(x)?, "QUARANTINED"),
        ("POST", ["inventory", "units", x, "discard"]) => inventory::take_out(c, id(x)?, "DISCARDED"),
        ("POST", ["inventory", "units", x, "move"]) => inventory::relocate(c, id(x)?),
        ("POST", ["inventory", "units", x, "separate"]) => inventory::separate(c, id(x)?),

        ("GET", ["lab", "samples"]) => lab::list(c),
        ("GET", ["lab", "samples", x]) => lab::show(c, id(x)?),
        ("POST", ["lab", "samples", x, "results"]) => lab::results(c, id(x)?),
        ("POST", ["lab", "samples", x, "verify"]) => lab::verify_many(c, id(x)?),
        ("POST", ["lab", "samples", x, "tests"]) => lab::order(c, id(x)?),
        ("POST", ["lab", "tests", x, "assign"]) => lab::assign(c, id(x)?),
        ("POST", ["lab", "tests", x, "result"]) => lab::result(c, id(x)?),
        ("POST", ["lab", "tests", x, "verify"]) => lab::verify(c, id(x)?),

        ("GET", ["requests"]) => requests::list(c),
        ("POST", ["requests"]) => requests::create(c),
        ("GET", ["requests", "queue"]) => requests::queue(c),
        ("GET", ["requests", x]) => requests::show(c, id(x)?),
        ("POST", ["requests", x, "verification"]) => requests::verification(c, id(x)?),
        ("POST", ["requests", x, "review"]) => requests::review(c, id(x)?),
        ("POST", ["requests", x, "cancel"]) => requests::cancel(c, id(x)?),
        ("GET", ["requests", x, "candidates"]) => requests::candidates(c, id(x)?),
        ("POST", ["requests", x, "reservations"]) => requests::reserve(c, id(x)?),
        ("POST", ["reservations", x, "release"]) => requests::release(c, id(x)?),
        ("POST", ["reservations", x, "crossmatch"]) => requests::crossmatch(c, id(x)?),
        ("POST", ["reservations", x, "issue"]) => requests::issue(c, id(x)?),
        ("GET", ["me", "requests"]) => requests::my_list(c),
        ("POST", ["me", "requests"]) => requests::my_create(c),
        ("GET", ["me", "requests", x]) => requests::my_show(c, id(x)?),
        ("POST", ["me", "requests", x, "cancel"]) => requests::my_cancel(c, id(x)?),

        ("GET", ["transfers"]) => transfers::list(c),
        ("POST", ["transfers"]) => transfers::create(c),
        ("GET", ["transfers", x]) => transfers::show(c, id(x)?),
        ("POST", ["transfers", x, "receive"]) => transfers::receive(c, id(x)?),
        ("POST", ["transfers", x, "cancel"]) => transfers::cancel(c, id(x)?),

        ("GET", ["patients"]) => patients::list(c),
        ("POST", ["patients"]) => patients::create(c),
        ("GET", ["patients", x]) => patients::show(c, id(x)?),
        ("PATCH", ["patients", x]) => patients::edit(c, id(x)?),

        ("GET", ["notifications"]) => notify::list(c),
        ("GET", ["notifications", "unread-count"]) => notify::unread(c),
        ("POST", ["notifications", "read-all"]) => notify::read_all(c),
        ("POST", ["notifications", x, "read"]) => notify::read(c, id(x)?),

        ("GET", ["platform", "organizations"]) => platform::organizations(c),
        ("POST", ["platform", "organizations"]) => platform::add_organization(c),
        ("POST", ["platform", "organizations", x, "status"]) => platform::organization_status(c, id(x)?),
        ("GET", ["platform", "users"]) => platform::users(c),
        ("PATCH", ["platform", "users", x]) => platform::edit_user(c, id(x)?),
        ("POST", ["platform", "users", x, "reset-link"]) => platform::reset_code(c, id(x)?),
        ("POST", ["platform", "administrators"]) => platform::add_administrator(c),
        ("GET", ["platform", "roles"]) => platform::roles(c),
        ("PUT", ["platform", "roles", code]) => platform::edit_role(c, code),
        ("GET", ["platform", "settings"]) => platform::settings(c),
        ("PUT", ["platform", "settings"]) => platform::save_settings(c),
        ("GET", ["platform", "messages"]) => platform::messages(c),
        ("POST", ["platform", "messages", x, "handled"]) => platform::handled(c, id(x)?),
        ("GET", ["audit"]) => platform::audit_log(c),

        _ => Err(Fail::new(404, "NOT_FOUND", "There is no such function in this version.")),
    }
}
/// Keeps the listed keys of a row.
pub(crate) fn only(r: &Row, keys: &[&str]) -> Map<String, Value> { keys.iter().map(|k| (k.to_string(), r.v(k).clone())).collect() }

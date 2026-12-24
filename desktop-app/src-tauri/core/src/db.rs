//! SQLite access: opening, migrations, and small helpers that turn rows into JSON.
use crate::error::{conflict, Fail, Res};
use chrono::{DateTime, Duration, SecondsFormat, Utc};
use rusqlite::functions::FunctionFlags;
use rusqlite::types::{Value as Sq, ValueRef};
use rusqlite::{params_from_iter, Connection};
use serde_json::{Map, Value};
use std::path::Path;

/// "SBBd" in the file header marks the file as ours, so a restore can refuse other databases.
pub const APPLICATION_ID: i64 = 0x5342_4264;
const MIGRATIONS: &[&str] = &[include_str!("../migrations/001_init.sql")];
pub const SCHEMA_VERSION: i64 = MIGRATIONS.len() as i64;

pub type Row = Map<String, Value>;

/* Time */
pub fn iso(t: DateTime<Utc>) -> String { t.to_rfc3339_opts(SecondsFormat::Millis, true) }
pub fn now() -> String { iso(Utc::now()) }
pub fn from_now(d: Duration) -> String { iso(Utc::now() + d) }
pub fn parse_time(s: &str) -> Option<DateTime<Utc>> { DateTime::parse_from_rfc3339(s).ok().map(|t| t.with_timezone(&Utc)) }
pub fn plus(s: &str, d: Duration) -> String { parse_time(s).map(|t| iso(t + d)).unwrap_or_else(|| s.into()) }
pub fn today() -> String { now()[..10].to_string() }

/* Values bound to a statement */
pub trait Bind { fn bind(&self) -> Sq; }
impl Bind for str { fn bind(&self) -> Sq { Sq::Text(self.into()) } }
impl Bind for String { fn bind(&self) -> Sq { Sq::Text(self.clone()) } }
impl Bind for i64 { fn bind(&self) -> Sq { Sq::Integer(*self) } }
impl Bind for f64 { fn bind(&self) -> Sq { Sq::Real(*self) } }
impl Bind for bool { fn bind(&self) -> Sq { Sq::Integer(*self as i64) } }
impl<T: Bind + ?Sized> Bind for &T { fn bind(&self) -> Sq { (**self).bind() } }
impl<T: Bind> Bind for Option<T> { fn bind(&self) -> Sq { self.as_ref().map_or(Sq::Null, Bind::bind) } }
impl Bind for Value {
    fn bind(&self) -> Sq {
        match self {
            Value::Null => Sq::Null,
            Value::Bool(b) => Sq::Integer(*b as i64),
            Value::Number(n) => n.as_i64().map(Sq::Integer).unwrap_or_else(|| Sq::Real(n.as_f64().unwrap_or(0.0))),
            Value::String(s) => Sq::Text(s.clone()),
            other => Sq::Text(other.to_string()),
        }
    }
}
#[macro_export]
macro_rules! args { ($($x:expr),* $(,)?) => { vec![$($crate::db::Bind::bind(&$x)),*] }; }

/// A statement built in pieces. User input only ever travels as a bound value.
#[derive(Clone)]
pub struct Sql { pub text: String, pub args: Vec<Sq> }
impl Sql {
    pub fn new(text: &str, args: Vec<Sq>) -> Self { Self { text: text.into(), args } }
    pub fn add(mut self, text: &str, args: Vec<Sq>) -> Self { self.text.push_str(text); self.args.extend(args); self }
    /// Adds a condition when the filter has a value.
    pub fn when<T: Bind>(self, value: &Option<T>, text: &str) -> Self {
        match value { Some(v) => { let n = text.matches('?').count(); let v = v.bind(); self.add(text, vec![v; n]) } None => self }
    }
    pub fn join(self, other: Sql) -> Self { let Sql { text, args } = other; self.add(&text, args) }
}

fn camel(name: &str) -> String {
    let mut out = String::with_capacity(name.len());
    let mut up = false;
    for c in name.chars() { if c == '_' { up = true } else if up { out.push(c.to_ascii_uppercase()); up = false } else { out.push(c) } }
    out
}
fn snake(name: &str) -> String {
    let mut out = String::with_capacity(name.len() + 4);
    for c in name.chars() { if c.is_ascii_uppercase() { out.push('_'); out.push(c.to_ascii_lowercase()) } else { out.push(c) } }
    out
}

#[derive(Clone, Copy, PartialEq)]
enum Kind { Plain, Bool, Json }

/// Runs a query. Column names become camelCase. A name ending in `?` is a yes/no value and `:json` is parsed.
pub fn all(c: &Connection, q: &Sql) -> Res<Vec<Row>> {
    let mut st = c.prepare_cached(&q.text)?;
    let cols: Vec<(String, Kind)> = st.columns().map(|col| {
        let n = col.name();
        if let Some(n) = n.strip_suffix('?') { return (n.into(), Kind::Bool) }
        if let Some(n) = n.strip_suffix(":json") { return (n.into(), Kind::Json) }
        let kind = match col.decl_type() { Some("BOOLEAN") => Kind::Bool, Some("JSON") => Kind::Json, _ => Kind::Plain };
        (camel(n), kind)
    }).collect();
    let mut rows = st.query(params_from_iter(q.args.iter()))?;
    let mut out = Vec::new();
    while let Some(r) = rows.next()? {
        let mut m = Map::with_capacity(cols.len());
        for (i, (name, kind)) in cols.iter().enumerate() {
            let v = match r.get_ref(i)? {
                ValueRef::Null => Value::Null,
                ValueRef::Integer(n) if *kind == Kind::Bool => Value::Bool(n != 0),
                ValueRef::Integer(n) => n.into(),
                ValueRef::Real(f) => f.into(),
                ValueRef::Text(t) if *kind == Kind::Json => serde_json::from_slice(t).unwrap_or(Value::Null),
                ValueRef::Text(t) => String::from_utf8_lossy(t).into_owned().into(),
                ValueRef::Blob(_) => Value::Null,
            };
            m.insert(name.clone(), v);
        }
        out.push(m);
    }
    Ok(out)
}
pub fn one(c: &Connection, q: &Sql) -> Res<Option<Row>> { Ok(all(c, q)?.into_iter().next()) }
pub fn run(c: &Connection, text: &str, args: Vec<Sq>) -> Res<usize> { Ok(c.prepare_cached(text)?.execute(params_from_iter(args))?) }
pub fn count(c: &Connection, q: &Sql) -> Res<i64> { Ok(c.prepare_cached(&q.text)?.query_row(params_from_iter(q.args.iter()), |r| r.get(0))?) }
pub fn exists(c: &Connection, text: &str, args: Vec<Sq>) -> Res<bool> { Ok(one(c, &Sql::new(text, args))?.is_some()) }
pub fn find(c: &Connection, table: &str, id: &str) -> Res<Option<Row>> { one(c, &Sql::new(&format!("select * from {table} where id = ?"), crate::args![id])) }

/// Inserts a record from trusted keys (set in code, never taken from input) and returns the stored row.
pub fn insert(c: &Connection, table: &str, data: Value) -> Res<Row> {
    let Value::Object(mut m) = data else { return Err(Fail::internal("insert needs an object")) };
    let own_id = !matches!(table, "audit_logs" | "inventory_transactions" | "request_status_history" | "organization_settings" | "hospitals" | "blood_banks" | "staff" | "donor_organizations" | "donor_consents" | "transfer_items" | "system_settings" | "role_permissions" | "roles" | "permissions" | "blood_groups" | "blood_components");
    if own_id && !m.contains_key("id") { m.insert("id".into(), uuid::Uuid::new_v4().to_string().into()); }
    let names: Vec<String> = m.keys().map(|k| snake(k)).collect();
    let text = format!("insert into {table} ({}) values ({}) returning *", names.join(", "), vec!["?"; names.len()].join(", "));
    let args = m.values().map(Bind::bind).collect();
    one(c, &Sql { text, args })?.ok_or_else(|| Fail::internal("insert returned nothing"))
}
/// Updates by primary key column. Keys come from code, never from input.
pub fn update(c: &Connection, table: &str, key: &str, id: &str, data: Value) -> Res<()> {
    let Value::Object(m) = data else { return Err(Fail::internal("update needs an object")) };
    let set: Vec<String> = m.keys().map(|k| format!("{} = ?", snake(k))).collect();
    let mut args: Vec<Sq> = m.values().map(Bind::bind).collect();
    args.push(id.bind());
    run(c, &format!("update {table} set {} where {key} = ?", set.join(", ")), args)?;
    Ok(())
}

pub fn next_no(c: &Connection, prefix: &str, seq: &str) -> Res<String> {
    let n = count(c, &Sql::new("update counters set value = value + 1 where name = ? returning value", crate::args![seq]))?;
    Ok(format!("{prefix}{}-{n:06}", &now()[2..4]))
}

/// Short access to fields of a row.
pub trait Get {
    fn v(&self, k: &str) -> &Value;
    fn s(&self, k: &str) -> &str { self.v(k).as_str().unwrap_or("") }
    fn opt(&self, k: &str) -> Option<&str> { self.v(k).as_str() }
    fn i(&self, k: &str) -> i64 { self.v(k).as_i64().unwrap_or(0) }
    fn b(&self, k: &str) -> bool { self.v(k).as_bool().unwrap_or(false) }
}
impl Get for Row { fn v(&self, k: &str) -> &Value { self.get(k).unwrap_or(&Value::Null) } }

/* Opening and migrating */
fn local(ts: Option<String>, tz: String, format: String) -> Option<String> {
    let t = parse_time(&ts?)?;
    let tz: chrono_tz::Tz = tz.parse().unwrap_or(chrono_tz::UTC);
    let pattern = match format.as_str() { "month" => "%Y-%m", "year" => "%Y", "day" => "%Y-%m-%d", _ => "%Y-%m-%d %H:%M" };
    Some(t.with_timezone(&tz).format(pattern).to_string())
}

pub fn open(path: &Path) -> Res<Connection> {
    let c = Connection::open(path)?;
    c.busy_timeout(std::time::Duration::from_secs(5))?;
    c.set_prepared_statement_cache_capacity(256);
    c.execute_batch("pragma journal_mode = wal; pragma synchronous = full; pragma foreign_keys = on; pragma trusted_schema = off; pragma secure_delete = on;")?;
    let volatile = FunctionFlags::SQLITE_UTF8;
    let pure = volatile | FunctionFlags::SQLITE_DETERMINISTIC;
    c.create_scalar_function("now", 0, volatile, |_| Ok(now()))?;
    c.create_scalar_function("has", 2, pure, |x| {
        let (hay, needle): (Option<String>, String) = (x.get(0)?, x.get(1)?);
        Ok(hay.is_some_and(|h| h.to_lowercase().contains(&needle.to_lowercase())))
    })?;
    c.create_scalar_function("local", 3, pure, |x| Ok(local(x.get(0)?, x.get(1)?, x.get(2)?)))?;
    Ok(c)
}
pub fn version(c: &Connection) -> Res<i64> { Ok(c.query_row("pragma user_version", [], |r| r.get(0))?) }

/// Applies pending migrations, each in its own transaction, then makes sure reference data exists.
pub fn migrate(c: &mut Connection) -> Res<()> {
    let from = version(c)?;
    if from > SCHEMA_VERSION { return Err(conflict("This database was made by a newer version of SoftBloodBridge. Install the latest version to open it.")) }
    for (i, sql) in MIGRATIONS.iter().enumerate().skip(from as usize) {
        let tx = c.transaction()?;
        tx.execute_batch(sql)?;
        tx.execute_batch(&format!("pragma user_version = {}; pragma application_id = {APPLICATION_ID};", i + 1))?;
        tx.commit()?;
    }
    let tx = c.transaction()?;
    crate::domain::reference_data(&tx)?;
    tx.commit()?;
    Ok(())
}

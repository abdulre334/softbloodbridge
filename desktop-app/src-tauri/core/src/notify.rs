//! Messages inside the program. The window shows urgent ones as Windows notifications too.
use crate::db::{all, count, insert, now, run, Get, Sql};
use crate::error::{not_found, Res};
use crate::{args, ok, Ctx, Reply};
use rusqlite::types::Value as Sq;
use rusqlite::Connection;
use serde_json::{json, Value};
use std::collections::BTreeSet;

#[derive(Clone)]
pub struct Message { kind: &'static str, title: String, body: String, link: Option<String>, urgent: bool, once: Option<String> }
impl Message {
    pub fn new(kind: &'static str, title: impl Into<String>, body: impl Into<String>) -> Self { Self { kind, title: title.into(), body: body.into(), link: None, urgent: false, once: None } }
    pub fn link(mut self, to: impl Into<String>) -> Self { self.link = Some(to.into()); self }
    pub fn urgent(mut self, yes: bool) -> Self { self.urgent = yes; self }
    /// The same person gets a message with this key only one time.
    pub fn once(mut self, key: impl Into<String>) -> Self { self.once = Some(key.into()); self }
}

pub fn users(c: &Connection, ids: impl IntoIterator<Item = String>, m: &Message, except: Option<&str>) -> Res<()> {
    for id in ids.into_iter().collect::<BTreeSet<_>>() {
        if Some(id.as_str()) == except { continue }
        if let Some(key) = &m.once { if count(c, &Sql::new("select count(*) from notifications where user_id = ? and dedupe_key = ?", args![id, key]))? > 0 { continue } }
        insert(c, "notifications", json!({ "userId": id, "type": m.kind, "title": m.title, "body": m.body, "link": m.link, "urgent": m.urgent, "dedupeKey": m.once }))?;
    }
    Ok(())
}
fn ids(c: &Connection, text: &str, a: Vec<Sq>) -> Res<Vec<String>> { Ok(all(c, &Sql::new(text, a))?.iter().map(|r| r.s("id").to_string()).collect()) }

/// Everyone in an organization whose role holds the permission.
pub fn org(c: &Connection, org: &str, permission: &str, m: &Message, except: Option<&str>) -> Res<()> {
    let to = ids(c, "select u.id from users u join role_permissions p on p.role_code = u.role_code and p.permission_code = ? where u.organization_id = ? and u.status = 'ACTIVE'", args![permission, org])?;
    users(c, to, m, except)
}
pub fn blood_banks(c: &Connection, permission: &str, m: &Message, except: Option<&str>) -> Res<()> {
    let to = ids(c, "select u.id from users u join organizations o on o.id = u.organization_id and o.type = 'BLOOD_BANK' and o.status = 'ACTIVE' join role_permissions p on p.role_code = u.role_code and p.permission_code = ? where u.status = 'ACTIVE'", args![permission])?;
    users(c, to, m, except)
}
pub fn platform(c: &Connection, m: &Message) -> Res<()> { let to = ids(c, "select id from users where role_code = 'SUPER_ADMIN' and status = 'ACTIVE'", vec![])?; users(c, to, m, None) }
pub fn donor(c: &Connection, donor: &str, m: &Message) -> Res<()> { let to = ids(c, "select user_id as id from donors where id = ? and user_id is not null", args![donor])?; users(c, to, m, None) }

pub fn list(c: &mut Ctx) -> Res<Reply> {
    c.me()?;
    let f = c.filters();
    let (kind, unread, p) = (f.opt_text("type", 40), f.opt_flag("unread").filter(|x| *x), c.paging(&f)?);
    let q = Sql::new("select * from notifications n where n.user_id = ?", args![c.uid()]).when(&kind, " and n.type = ?").add(if unread.is_some() { " and n.read_at is null" } else { "" }, vec![]);
    c.list(q, &p, &[], "created_at desc, id")
}
pub fn unread(c: &mut Ctx) -> Res<Reply> {
    c.me()?;
    let n = count(c.c, &Sql::new("select count(*) from notifications where user_id = ? and read_at is null", args![c.uid()]))?;
    // The newest urgent message lets the window raise a Windows notification.
    let urgent = all(c.c, &Sql::new("select id, title, body, link from notifications where user_id = ? and read_at is null and urgent order by created_at desc limit 1", args![c.uid()]))?;
    ok(json!({ "count": n, "urgent": urgent.first() }))
}
pub fn read_all(c: &mut Ctx) -> Res<Reply> { c.me()?; run(c.c, "update notifications set read_at = ? where user_id = ? and read_at is null", args![now(), c.uid()])?; ok(Value::Null) }
pub fn read(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.me()?;
    let f = c.form();
    let read = f.flag_or("read", true);
    f.done()?;
    if run(c.c, "update notifications set read_at = ? where id = ? and user_id = ?", args![read.then(now), id, c.uid()])? == 0 { return Err(not_found("Notification")) }
    ok(Value::Null)
}

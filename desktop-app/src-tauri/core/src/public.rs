//! What a visitor can read without an account. Return only fields that are meant to be public.
use crate::auth::needs_setup;
use crate::db::{all, insert, now, one, Get, Sql};
use crate::domain::ORG_TYPES;
use crate::error::{not_found, Res};
use crate::notify::{platform as notify_platform, Message};
use crate::platform::system;
use crate::{args, created, ok, Ctx, Reply};
use chrono::Duration;
use serde_json::{json, Value};

pub fn config(c: &mut Ctx) -> Res<Reply> {
    let mut s = system(c.c)?;
    s.insert("needsSetup".into(), needs_setup(c.c)?.into());
    ok(s)
}
pub fn stats(c: &mut Ctx) -> Res<Reply> {
    let totals = one(c.c, &Sql::new("select (select count(*) from organizations where type = 'HOSPITAL' and status = 'ACTIVE' and public_listing) as hospitals, (select count(*) from organizations where type = 'BLOOD_BANK' and status = 'ACTIVE' and public_listing) as bloodBanks, (select count(*) from donors) as donors", vec![]))?;
    // Only released, unexpired units of organizations that chose to publish their stock.
    let groups = all(c.c, &Sql::new("select g.code as bloodGroup, count(u.id) as units, count(distinct u.organization_id) as organizations from blood_groups g left join (select u.id, u.blood_group, u.organization_id from blood_units u join organizations o on o.id = u.organization_id and o.status = 'ACTIVE' and o.public_listing and o.public_stock where u.status = 'AVAILABLE' and u.expires_at > ?) u on u.blood_group = g.code group by g.code", args![now()]))?;
    ok(json!({ "totals": totals, "groups": groups }))
}
pub fn organizations(c: &mut Ctx) -> Res<Reply> {
    let f = c.filters();
    let (kind, country, city, p) = (f.opt_pick("type", &ORG_TYPES, "Choose one of the options."), f.opt_country("country"), f.opt_text("city", 100), c.paging(&f)?);
    let q = Sql::new("select o.id, o.type, o.name, o.description, o.address, o.city, o.country, o.latitude, o.longitude, o.phone, o.email, o.website, o.logo_file_id, o.is_demo, b.opening_hours, b.accepts_walk_ins, h.emergency_department
        from organizations o left join blood_banks b on b.organization_id = o.id left join hospitals h on h.organization_id = o.id where o.status = 'ACTIVE' and o.public_listing", vec![])
        .when(&kind, " and o.type = ?").when(&country, " and o.country = ?").when(&city, " and has(o.city, ?)").when(&p.q, " and (has(o.name, ?) or has(o.city, ?))");
    c.list(q, &p, &[], "o.name, o.id")
}
/// Rough levels instead of exact numbers, so published stock cannot be read as a guarantee.
pub fn availability(c: &mut Ctx) -> Res<Reply> {
    let f = c.filters();
    let (group, component, country, city, p) = (f.group("bloodGroup"), f.opt_component("component"), f.opt_country("country"), f.opt_text("city", 100), c.paging(&f)?);
    let q = Sql::new("select o.id, o.name, o.type, o.address, o.city, o.country, o.phone, o.latitude, o.longitude, o.is_demo, u.component, count(*) as units from blood_units u join organizations o on o.id = u.organization_id
        where o.status = 'ACTIVE' and o.public_listing and o.public_stock and u.status = 'AVAILABLE' and u.expires_at > ? and u.blood_group = ?", args![now(), group])
        .when(&component, " and u.component = ?").when(&country, " and o.country = ?").when(&city, " and has(o.city, ?)").add(" group by o.id, u.component", vec![]);
    let (mut rows, total) = c.page(q, &p, &[], "units desc, o.name, u.component")?;
    for r in &mut rows { let n = r.i("units"); r.remove("units"); r.insert("level".into(), (if n >= 10 { "GOOD" } else if n >= 3 { "LIMITED" } else { "LOW" }).into()); }
    Ok(Ctx::paged(rows, &p, total))
}
/// Verified, published emergencies. Contact goes through the organization; patient details are never selected.
pub fn emergencies(c: &mut Ctx) -> Res<Reply> {
    let f = c.filters();
    let (group, country, city, p) = (f.opt_group("bloodGroup"), f.opt_country("country"), f.opt_text("city", 100), c.paging(&f)?);
    if !system(c.c)?.b("publicEmergencyBoard") { return Ok(Ctx::paged(vec![], &p, 0)) }
    let q = Sql::new("select r.id, r.request_no, r.hospital_name, r.city, r.country, r.required_by, r.created_at, r.status, o.phone, r.is_demo,
          (select json_group_array(json_object('bloodGroup', i.blood_group, 'component', i.component, 'needed', i.quantity - i.fulfilled_quantity)) from request_items i where i.request_id = r.id and i.fulfilled_quantity < i.quantity) as \"items:json\"
        from blood_requests r join organizations o on o.id = coalesce(r.requester_org_id, r.fulfiller_org_id)
        where r.priority = 'EMERGENCY' and r.public_visible and r.verification_status = 'VERIFIED' and r.status in ('PENDING','UNDER_REVIEW','APPROVED','PARTIALLY_FULFILLED') and r.required_by > ? and o.status = 'ACTIVE'", args![crate::db::from_now(-Duration::hours(24))])
        .when(&group, " and exists (select 1 from request_items i where i.request_id = r.id and i.blood_group = ?)").when(&country, " and r.country = ?").when(&city, " and has(r.city, ?)");
    c.list(q, &p, &[], "r.required_by, r.id")
}
pub fn contact(c: &mut Ctx) -> Res<Reply> {
    let f = c.form();
    let m = json!({ "name": f.text("name", 120), "email": f.email("email"), "subject": f.text("subject", 160), "message": f.text("message", 3000) });
    f.done()?;
    notify_platform(c.c, &Message::new("PLATFORM", format!("Message: {}", m["subject"].as_str().unwrap_or("")), format!("From {}", m["name"].as_str().unwrap_or(""))).link("/app/admin/messages"))?;
    insert(c.c, "contact_messages", m)?;
    created(Value::Null)
}
/// Organization logos. Only images that passed the signature check are ever stored.
pub fn file(c: &mut Ctx, id: &str) -> Res<Reply> {
    use rusqlite::OptionalExtension;
    let (mime, data): (String, Vec<u8>) = c.c.query_row("select mime, data from files where id = ?", [id], |r| Ok((r.get(0)?, r.get(1)?))).optional()?.ok_or_else(|| not_found("File"))?;
    Ok(Reply::File { mime, name: "logo".into(), data })
}

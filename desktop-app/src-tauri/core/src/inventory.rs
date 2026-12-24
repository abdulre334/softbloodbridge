use crate::db::{all, find, insert, next_no, now, one, plus, run, update, Get, Row, Sql};
use crate::domain::{low, COMPONENTS};
use crate::error::{bad, conflict, not_found, Res};
use crate::notify::{org as notify_org, Message};
use crate::organizations::own_department;
use crate::{args, created, ok, org_settings, Ctx, Reply};
use chrono::Duration;
use rusqlite::Connection;
use serde_json::{json, Value};

/// The only status changes that exist. Anything else is refused.
fn allowed(from: &str) -> &'static [&'static str] {
    match from {
        "QUARANTINED" => &["AVAILABLE", "DISCARDED", "EXPIRED", "PROCESSED"],
        "AVAILABLE" => &["RESERVED", "IN_TRANSIT", "QUARANTINED", "DISCARDED", "EXPIRED", "PROCESSED"],
        "RESERVED" => &["AVAILABLE", "IN_TRANSIT", "ISSUED", "QUARANTINED", "DISCARDED", "EXPIRED"],
        "IN_TRANSIT" => &["AVAILABLE", "RESERVED", "QUARANTINED", "EXPIRED"],
        "EXPIRED" => &["DISCARDED"],
        _ => &[],
    }
}
/// Only released, unexpired units count as stock.
pub const USABLE: &str = "u.status = 'AVAILABLE' and u.expires_at > now()";

pub fn load(c: &Connection, id: &str, org: Option<&str>) -> Res<Row> { find(c, "blood_units", id)?.filter(|u| org.is_none_or(|o| u.s("organizationId") == o)).ok_or_else(|| not_found("Blood unit")) }
pub fn load_many(c: &Connection, ids: &[String], org: Option<&str>) -> Res<Vec<Row>> { let mut ids = ids.to_vec(); ids.sort(); ids.dedup(); ids.iter().map(|id| load(c, id, org)).collect() }

#[derive(Default)]
pub struct Why<'a> { pub reason: Option<String>, pub request: Option<&'a str>, pub transfer: Option<&'a str>, pub set: Option<Value> }
impl Why<'_> { pub fn say(reason: impl Into<String>) -> Self { Self { reason: Some(reason.into()), ..Self::default() } } }

pub fn record(c: &Connection, unit: &Row, org: &str, kind: &str, to: &str, by: Option<&str>, why: &Why) -> Res<()> {
    insert(c, "inventory_transactions", json!({ "unitId": unit.s("id"), "organizationId": org, "type": kind, "fromStatus": unit.s("status"), "toStatus": to, "reason": why.reason, "requestId": why.request, "transferId": why.transfer, "performedBy": by }))?;
    Ok(())
}
/// Single entry point for every status change: checks the rule, updates the unit and writes the ledger.
pub fn change(c: &Connection, unit: &Row, to: &str, kind: &str, by: Option<&str>, why: Why) -> Res<Row> {
    let no = unit.s("unitNo");
    if !allowed(unit.s("status")).contains(&to) { return Err(conflict(format!("Unit {no} is {}, so this action is not possible.", low(unit.s("status"))))) }
    if ["AVAILABLE", "RESERVED", "IN_TRANSIT", "ISSUED"].contains(&to) && unit.s("expiresAt") <= now().as_str() { return Err(conflict(format!("Unit {no} has expired."))) }
    let mut data = json!({ "status": to });
    // Quarantine cancels the clinical release. Someone has to authorize it again.
    if to == "QUARANTINED" { data["releasedAt"] = Value::Null; data["releasedBy"] = Value::Null; }
    if let Some(Value::Object(extra)) = &why.set { for (k, v) in extra { data[k] = v.clone(); } }
    update(c, "blood_units", "id", unit.s("id"), data)?;
    let updated = load(c, unit.s("id"), None)?;
    record(c, unit, updated.s("organizationId"), kind, to, by, &why)?;
    Ok(updated)
}
/// Ends the live reservation of a unit, if there is one.
pub fn close_reservation(c: &Connection, unit: &str) -> Res<()> { run(c, "update reservations set status = 'RELEASED', closed_at = ? where unit_id = ? and status = 'ACTIVE'", args![now(), unit])?; Ok(()) }

/// Pulls every unit of a donation that is still in stock back into quarantine, wherever it is.
pub fn recall(c: &Connection, donation: &str, reason: &str, by: Option<&str>) -> Res<()> {
    for unit in all(c, &Sql::new("select * from blood_units where donation_id = ? and status in ('AVAILABLE','RESERVED','ISSUED')", args![donation]))? {
        let (id, no, org, link) = (unit.s("id"), unit.s("unitNo"), unit.s("organizationId"), format!("/app/inventory/{}", unit.s("id")));
        if unit.s("status") == "ISSUED" {
            notify_org(c, org, "inventory.issue", &Message::new("INVENTORY", "Issued unit needs follow-up", format!("{no} was already issued. {reason} Start your look-back procedure.")).link(link).urgent(true), None)?;
            continue;
        }
        close_reservation(c, id)?;
        change(c, &unit, "QUARANTINED", "QUARANTINED", by, Why::say(reason))?;
        notify_org(c, org, "inventory.manage", &Message::new("INVENTORY", "Unit pulled back into quarantine", format!("{no}: {reason}")).link(link).urgent(true), None)?;
    }
    Ok(())
}

pub fn stock(c: &Connection, org: &str) -> Res<Value> {
    let s = org_settings(c, org)?;
    let (threshold, soon) = (s.i("lowStockThreshold"), crate::db::from_now(Duration::days(s.i("expiryWarningDays"))));
    let mut rows = all(c, &Sql::new("select blood_group, component, count(*) filter (where status = 'AVAILABLE') as available, count(*) filter (where status = 'RESERVED') as reserved, count(*) filter (where status = 'QUARANTINED') as quarantined,
        count(*) filter (where status = 'AVAILABLE' and expires_at < ?) as expiring_soon, coalesce(sum(volume_ml) filter (where status = 'AVAILABLE'), 0) as available_ml, count(*) as live
        from blood_units where organization_id = ? and expires_at > now() group by blood_group, component", args![soon, org]))?;
    // A group that ran out completely has to stay visible, so it still counts as low.
    for r in all(c, &Sql::new("select distinct blood_group, component from blood_units where organization_id = ?", args![org]))? {
        if !rows.iter().any(|x| x.s("bloodGroup") == r.s("bloodGroup") && x.s("component") == r.s("component")) {
            rows.push(json!({ "bloodGroup": r.s("bloodGroup"), "component": r.s("component"), "available": 0, "reserved": 0, "quarantined": 0, "expiringSoon": 0, "availableMl": 0 }).as_object().cloned().unwrap_or_default());
        }
    }
    for r in &mut rows { r.remove("live"); let is_low = r.i("available") < threshold; r.insert("low".into(), is_low.into()); }
    Ok(json!({ "threshold": threshold, "rows": rows }))
}
/// Alerts the organization once a day per blood group and component that falls below its threshold.
pub fn alert_low(c: &Connection, org: &str, only: Option<(&str, &str)>) -> Res<()> {
    let s = stock(c, org)?;
    for r in s["rows"].as_array().into_iter().flatten().filter_map(Value::as_object).filter(|r| r.b("low")) {
        let (g, k) = (r.s("bloodGroup"), r.s("component"));
        if only.is_some_and(|(og, ok)| og != g || ok != k) { continue }
        notify_org(c, org, "inventory.manage", &Message::new("LOW_STOCK", format!("Low stock: {g} {}", low(k)), format!("{} available. The alert level is {}.", r.i("available"), s["threshold"])).link("/app/inventory").once(format!("low:{g}:{k}:{}", crate::db::today())), None)?;
    }
    Ok(())
}

/* Reading */
pub fn summary(c: &mut Ctx) -> Res<Reply> { c.need(&["inventory.view"])?; ok(stock(c.c, c.org()?)?) }
/// Available units by component and days left, to plan use before expiry.
pub fn outlook(c: &mut Ctx) -> Res<Reply> {
    c.need(&["inventory.view"])?;
    let day = |n| crate::db::from_now(Duration::days(n));
    let (d3, d7, d14, d30) = (day(3), day(7), day(14), day(30));
    ok(json!(all(c.c, &Sql::new(&format!("select u.component, count(*) filter (where u.expires_at <= ?) as d3, count(*) filter (where u.expires_at > ? and u.expires_at <= ?) as d7, count(*) filter (where u.expires_at > ? and u.expires_at <= ?) as d14,
        count(*) filter (where u.expires_at > ? and u.expires_at <= ?) as d30, count(*) filter (where u.expires_at > ?) as later from blood_units u where u.organization_id = ? and {USABLE} group by u.component"), args![d3, d3, d7, d7, d14, d14, d30, d30, c.org()?]))?))
}
pub fn units(c: &mut Ctx) -> Res<Reply> {
    c.need(&["inventory.view"])?;
    let f = c.filters();
    let (group, component, status, testing) = (f.opt_group("bloodGroup"), f.opt_component("component"), f.opt_text("status", 40), f.opt_text("testing", 40));
    let (within, p) = (f.opt_int("expiringDays", 1, 365).map(|d| crate::db::from_now(Duration::days(d))), c.paging(&f)?);
    let mut q = Sql::new("select u.id, u.unit_no, u.blood_group, u.component, u.volume_ml, u.collected_at, u.expires_at, u.status, d.testing_status, d.donation_no, u.storage_location, p.name as department
        from blood_units u join donations d on d.id = u.donation_id left join departments p on p.id = u.department_id where u.organization_id = ?", args![c.org()?]).when(&group, " and u.blood_group = ?").when(&component, " and u.component = ?");
    // "Available" always means usable now, even if the expiry job has not run yet.
    q = if status.as_deref() == Some("AVAILABLE") || within.is_some() { q.add(&format!(" and {USABLE}"), vec![]) } else { q };
    if status.as_deref() != Some("AVAILABLE") { q = q.when(&status, " and u.status = ?"); }
    q = q.when(&testing, " and d.testing_status = ?").when(&within, " and u.expires_at < ?").when(&p.q, " and (has(u.unit_no, ?) or has(d.donation_no, ?) or has(u.storage_location, ?))");
    c.list(q, &p, &[("unit", "u.unit_no"), ("group", "u.blood_group"), ("component", "u.component"), ("volume", "u.volume_ml"), ("expires", "u.expires_at"), ("status", "u.status")], "u.status in ('AVAILABLE','RESERVED','QUARANTINED','IN_TRANSIT') desc, u.expires_at, u.id")
}
pub fn transactions(c: &mut Ctx) -> Res<Reply> {
    c.need(&["inventory.view"])?;
    let f = c.filters();
    let (kind, p) = (f.opt_text("type", 40), c.paging(&f)?);
    let q = Sql::new("select t.id, t.unit_id, u.unit_no, u.blood_group, u.component, t.type, t.from_status, t.to_status, t.reason, s.full_name as by, t.created_at from inventory_transactions t join blood_units u on u.id = t.unit_id left join users s on s.id = t.performed_by where t.organization_id = ?", args![c.org()?])
        .when(&kind, " and t.type = ?").when(&p.q, " and has(u.unit_no, ?)");
    c.list(q, &p, &[], "t.id desc")
}
/// A unit is visible to the organization that holds it and to the one that collected it (for look-back).
pub fn unit(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["inventory.view"])?;
    let org = c.org()?;
    let mut u = one(c.c, &Sql::new("select u.*, h.name as holder, o.name as origin, p.name as department, s.full_name as released_by_name from blood_units u join organizations h on h.id = u.organization_id join organizations o on o.id = u.origin_organization_id
        left join departments p on p.id = u.department_id left join users s on s.id = u.released_by where u.id = ? and (u.organization_id = ? or u.origin_organization_id = ?)", args![id, org, org]))?.ok_or_else(|| not_found("Blood unit"))?;
    let donation = one(c.c, &Sql::new("select id, donation_no, testing_status, external_source, organization_id from donations where id = ?", args![u.s("donationId")]))?;
    // Names of other organizations' staff stay private.
    let history = all(c.c, &Sql::new("select t.id, t.type, t.from_status, t.to_status, t.reason, t.created_at, case when t.organization_id = ? then s.full_name end as by, o.name as organization, r.request_no, x.transfer_no from inventory_transactions t join organizations o on o.id = t.organization_id
        left join users s on s.id = t.performed_by left join blood_requests r on r.id = t.request_id left join transfers x on x.id = t.transfer_id where t.unit_id = ? order by t.id", args![org, id]))?;
    let related = all(c.c, &Sql::new("select id, unit_no, component, status, coalesce(id = ?, false) as \"parent?\" from blood_units where donation_id = ? and (organization_id = ? or origin_organization_id = ?) and id <> ? order by unit_no", args![u.v("parentUnitId"), u.s("donationId"), org, org, id]))?;
    let held = u.s("organizationId") == org;
    for (k, v) in [("donation", json!(donation)), ("held", held.into()), ("history", json!(history)), ("related", json!(related))] { u.insert(k.into(), v); }
    ok(u)
}

/* Actions */
pub fn release(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["inventory.release"])?;
    let f = c.form();
    f.confirm("confirmed", "Confirm that you reviewed the results.");
    f.done()?;
    let u = load(c.c, id, Some(c.org()?))?;
    let d = find(c.c, "donations", u.s("donationId"))?.unwrap_or_default();
    if u.s("status") != "QUARANTINED" { return Err(conflict("Only quarantined units can be released.")) }
    if d.s("testingStatus") != "PASSED" { return Err(conflict("This unit cannot be released until every required laboratory test is verified and passed.")) }
    if d.s("bloodGroup") != u.s("bloodGroup") { return Err(conflict("The unit label does not match the verified blood group.")) }
    let done = change(c.c, &u, "AVAILABLE", "RELEASED", Some(c.uid()), Why { set: Some(json!({ "releasedAt": now(), "releasedBy": c.uid() })), ..Why::default() })?;
    c.audit("unit.release", "blood_unit", Some(id), json!({ "unitNo": u.s("unitNo") }))?;
    ok(done)
}
/// Quarantine or discard, both with a reason.
pub fn take_out(c: &mut Ctx, id: &str, to: &str) -> Res<Reply> {
    c.need(&["inventory.manage"])?;
    let f = c.form();
    let reason = f.text("reason", 300);
    f.done()?;
    let org = c.org()?;
    let u = load(c.c, id, Some(org))?;
    close_reservation(c.c, id)?;
    change(c.c, &u, to, to, Some(c.uid()), Why::say(reason.clone()))?;
    alert_low(c.c, org, Some((u.s("bloodGroup"), u.s("component"))))?;
    c.audit(if to == "DISCARDED" { "unit.discard" } else { "unit.quarantine" }, "blood_unit", Some(id), json!({ "unitNo": u.s("unitNo"), "reason": reason }))?;
    ok(Value::Null)
}
/// Internal move between storage places or hospital departments.
pub fn relocate(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["inventory.manage"])?;
    let f = c.form();
    let (place, department, reason) = (f.text("storageLocation", 120), f.opt_uuid("departmentId"), f.opt_text("reason", 300));
    f.done()?;
    let org = c.org()?;
    let u = load(c.c, id, Some(org))?;
    if !["QUARANTINED", "AVAILABLE", "RESERVED", "EXPIRED"].contains(&u.s("status")) { return Err(conflict("This unit is no longer in your storage.")) }
    let mut text = format!("Moved to {place}");
    if let Some(d) = own_department(c, &department)? { text += &format!(", {}", d.s("name")); }
    if let Some(r) = reason { text += &format!(". {r}"); }
    update(c.c, "blood_units", "id", id, json!({ "storageLocation": place, "departmentId": department }))?;
    record(c.c, &u, org, "MOVED", u.s("status"), Some(c.uid()), &Why::say(text))?;
    ok(Value::Null)
}
/// Splits a whole blood unit into components. Each component goes through release on its own.
pub fn separate(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["inventory.manage"])?;
    let f = c.form();
    let parts: Vec<(String, i64, Option<String>)> = f.list("components", 6, "Add at least one component.").iter().map(|x| (x.pick("component", &COMPONENTS[1..]), x.int("volumeMl", 10, 1000), x.opt_text("storageLocation", 120))).collect();
    f.done()?;
    let org = c.org()?;
    let u = load(c.c, id, Some(org))?;
    if u.s("component") != "WHOLE_BLOOD" { return Err(conflict("Only whole blood can be separated.")) }
    if u.s("expiresAt") <= now().as_str() { return Err(conflict("This unit has expired.")) }
    if parts.iter().map(|p| p.1).sum::<i64>() > u.i("volumeMl") { return Err(bad(format!("The components add up to more than the {} mL in this unit.", u.i("volumeMl")))) }
    let shelf = c.org_settings(org)?;
    change(c.c, &u, "PROCESSED", "SEPARATED", Some(c.uid()), Why::say(format!("Separated into {} component(s)", parts.len())))?;
    let mut made = Vec::new();
    for (component, volume, storage) in &parts {
        let expires = plus(u.s("collectedAt"), Duration::days(shelf.v("shelfLifeDays")[component].as_i64().unwrap_or(1)));
        if expires <= now() { return Err(conflict(format!("{} from this collection date would already be expired.", crate::domain::label(component)))) }
        let child = insert(c.c, "blood_units", json!({ "unitNo": next_no(c.c, "U", "unit")?, "donationId": u.s("donationId"), "parentUnitId": id, "originOrganizationId": u.s("originOrganizationId"), "organizationId": org, "bloodGroup": u.s("bloodGroup"), "component": component,
            "volumeMl": volume, "collectedAt": u.s("collectedAt"), "expiresAt": expires, "storageLocation": storage.as_deref().or(u.opt("storageLocation")), "isDemo": u.b("isDemo") }))?;
        insert(c.c, "inventory_transactions", json!({ "unitId": child.s("id"), "organizationId": org, "type": "SEPARATED", "toStatus": "QUARANTINED", "reason": format!("From {}", u.s("unitNo")), "performedBy": c.uid() }))?;
        made.push(child);
    }
    c.audit("unit.separate", "blood_unit", Some(id), json!({ "unitNo": u.s("unitNo"), "components": parts.iter().map(|p| &p.0).collect::<Vec<_>>() }))?;
    created(json!(made))
}

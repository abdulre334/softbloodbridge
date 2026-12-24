use crate::db::{all, find, from_now, insert, next_no, now, one, update, Get, Row, Sql};
use crate::error::{bad, conflict, field, not_found, Res};
use crate::inventory::{alert_low, change, close_reservation, load, load_many, Why};
use crate::notify::{org as notify_org, Message};
use crate::requests::{deliver, tell_requester};
use crate::{args, created, ok, Ctx, Reply};
use chrono::Duration;
use serde_json::{json, Value};

const FROM: &str = "from transfers t join organizations a on a.id = t.from_org_id join organizations b on b.id = t.to_org_id left join blood_requests r on r.id = t.request_id";

pub fn list(c: &mut Ctx) -> Res<Reply> {
    c.need(&["transfers.view"])?;
    let f = c.filters();
    let (status, direction, p) = (f.opt_text("status", 40), f.opt_pick("direction", &["incoming", "outgoing"], "Choose one of the options."), c.paging(&f)?);
    let org = c.org()?;
    let mut q = Sql::new(&format!("select t.id, t.transfer_no, t.status, a.name as \"from\", b.name as \"to\", t.dispatched_at, t.received_at, r.request_no, t.to_org_id = ? as \"incoming?\", (select count(*) from transfer_items i where i.transfer_id = t.id) as units {FROM} where (t.from_org_id = ? or t.to_org_id = ?)"), args![org, org, org]);
    if let Some(d) = &direction { q = q.add(if d == "incoming" { " and t.to_org_id = ?" } else { " and t.from_org_id = ?" }, args![org]); }
    q = q.when(&status, " and t.status = ?").when(&p.q, " and (has(t.transfer_no, ?) or has(a.name, ?) or has(b.name, ?))");
    c.list(q, &p, &[("number", "t.transfer_no"), ("from", "a.name"), ("to", "b.name"), ("dispatched", "t.dispatched_at"), ("status", "t.status")], "t.status = 'DISPATCHED' desc, t.dispatched_at desc, t.id")
}
pub fn show(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["transfers.view"])?;
    let org = c.org()?;
    let mut t = one(c.c, &Sql::new(&format!("select t.*, a.name as \"from\", b.name as \"to\", r.request_no, t.to_org_id = ? as \"incoming?\" {FROM} where t.id = ? and (t.from_org_id = ? or t.to_org_id = ?)"), args![org, id, org, org]))?.ok_or_else(|| not_found("Transfer"))?;
    t.insert("items".into(), json!(all(c.c, &Sql::new("select u.id as unit_id, u.unit_no, u.blood_group, u.component, u.volume_ml, u.expires_at, i.accepted, i.note from transfer_items i join blood_units u on u.id = i.unit_id where i.transfer_id = ? order by u.unit_no", args![id]))?));
    ok(t)
}
pub fn create(c: &mut Ctx) -> Res<Reply> {
    c.need(&["transfers.manage"])?;
    let org = c.org()?;
    let f = c.form();
    let (mut to, request, ids) = (f.opt_uuid("toOrgId"), f.opt_uuid("requestId"), f.uuids("unitIds", 200, "Choose at least one unit."));
    let (courier, temperature, notes) = (f.opt_text("courier", 120), f.number("dispatchTemperatureC", -100.0, 60.0), f.opt_text("notes", 500));
    f.done()?;
    if let Some(r) = &request {
        let r = one(c.c, &Sql::new("select * from blood_requests where id = ? and fulfiller_org_id = ?", args![r, org]))?.ok_or_else(|| not_found("Request"))?;
        if r.opt("requesterOrgId").is_none_or(|o| o == org) { return Err(conflict("Issue these units directly. There is no other organization to send them to.")) }
        if !["APPROVED", "PARTIALLY_FULFILLED"].contains(&r.s("status")) { return Err(conflict("This request is not open for delivery.")) }
        to = r.opt("requesterOrgId").map(Into::into);
    }
    let to = to.filter(|t| t != org).ok_or_else(|| field("toOrgId", "Choose another organization."))?;
    let target = one(c.c, &Sql::new("select * from organizations where id = ? and status = 'ACTIVE' and type in ('HOSPITAL','BLOOD_BANK')", args![to]))?.ok_or_else(|| field("toOrgId", "Choose an organization from the list."))?;
    let units = load_many(c.c, &ids, Some(org))?;
    let t = insert(c.c, "transfers", json!({ "transferNo": next_no(c.c, "T", "transfer")?, "fromOrgId": org, "toOrgId": to, "requestId": request, "courier": courier, "dispatchTemperatureC": temperature, "notes": notes, "dispatchedBy": c.uid(), "isDemo": c.org_row()?.b("isDemo") }))?;
    let (tid, tno) = (t.s("id"), t.s("transferNo"));
    for u in &units {
        let held = one(c.c, &Sql::new("select request_id from reservations where unit_id = ? and status = 'ACTIVE'", args![u.s("id")]))?;
        match &request {
            Some(r) if held.as_ref().is_none_or(|h| h.s("requestId") != r) => return Err(conflict(format!("Unit {} is not reserved for this request.", u.s("unitNo")))),
            None if u.s("status") != "AVAILABLE" => return Err(conflict(format!("Unit {} is not available for transfer.", u.s("unitNo")))),
            _ => {}
        }
        change(c.c, u, "IN_TRANSIT", "DISPATCHED", Some(c.uid()), Why { transfer: Some(tid), request: request.as_deref(), ..Why::say(format!("To {}", target.s("name"))) })?;
        insert(c.c, "transfer_items", json!({ "transferId": tid, "unitId": u.s("id") }))?;
    }
    if request.is_none() { for u in &units { alert_low(c.c, org, Some((u.s("bloodGroup"), u.s("component"))))?; } }
    notify_org(c.c, &to, "transfers.view", &Message::new("TRANSFER", format!("Transfer {tno} is on its way"), format!("{} unit(s) from {}.", units.len(), c.org_row()?.s("name"))).link(format!("/app/transfers/{tid}")), None)?;
    c.audit("transfer.dispatch", "transfer", Some(tid), json!({ "transferNo": tno, "units": units.iter().map(|u| u.s("unitNo")).collect::<Vec<_>>() }))?;
    created(t)
}

fn open(c: &Ctx, id: &str, side: &str) -> Res<(Row, Option<Row>, Vec<Row>)> {
    let t = one(c.c, &Sql::new(&format!("select * from transfers where id = ? and {side} = ?"), args![id, c.org()?]))?.ok_or_else(|| not_found("Transfer"))?;
    if t.s("status") != "DISPATCHED" { return Err(conflict("This transfer is already closed.")) }
    let request = match t.opt("requestId") { Some(r) => find(c.c, "blood_requests", r)?, None => None };
    let units = all(c.c, &Sql::new("select unit_id from transfer_items where transfer_id = ? order by unit_id", args![id]))?.iter().map(|i| load(c.c, i.s("unitId"), None)).collect::<Res<Vec<_>>>()?;
    Ok((t, request, units))
}
pub fn receive(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["transfers.manage"])?;
    let org = c.org()?;
    let f = c.form();
    let checks: Vec<(String, bool, Option<String>)> = f.list("items", 200, "").iter().map(|i| (i.uuid("unitId"), i.flag("accepted"), i.opt_text("note", 300))).collect();
    let (temperature, storage) = (f.number("receiveTemperatureC", -100.0, 60.0), f.opt_text("storageLocation", 120));
    f.done()?;
    let (t, request, units) = open(c, id, "to_org_id")?;
    let (tno, rid) = (t.s("transferNo"), request.as_ref().map(|r| r.s("id")));
    let expires = from_now(Duration::hours(c.org_settings(org)?.i("reservationHours")));
    for u in &units {
        let (uid, no) = (u.s("id"), u.s("unitNo"));
        let (_, accepted, note) = checks.iter().find(|x| x.0 == uid).ok_or_else(|| bad(format!("Confirm the condition of unit {no}.")))?;
        if !accepted && note.is_none() { return Err(bad(format!("Explain why unit {no} is not accepted."))) }
        let d = find(c.c, "donations", u.s("donationId"))?.unwrap_or_default();
        let held = one(c.c, &Sql::new("select * from reservations where unit_id = ? and status = 'ACTIVE'", args![uid]))?.filter(|_| request.is_some());
        // A recall that happened during transport wins over the receiver's visual check.
        let safe = d.s("testingStatus") == "PASSED" && d.s("bloodGroup") == u.s("bloodGroup");
        let status = if u.s("expiresAt") <= now().as_str() { "EXPIRED" } else if !accepted || !safe { "QUARANTINED" } else if held.is_some() { "RESERVED" } else { "AVAILABLE" };
        let reason = if !accepted { format!("Not accepted: {}", note.as_deref().unwrap_or("")) } else if !safe { "Recalled during transport".into() } else { format!("From transfer {tno}") };
        change(c.c, u, status, "RECEIVED", Some(c.uid()), Why { transfer: Some(id), request: rid, set: Some(json!({ "organizationId": org, "storageLocation": storage, "departmentId": null })), reason: Some(reason) })?;
        crate::db::run(c.c, "update transfer_items set accepted = ?, note = ? where transfer_id = ? and unit_id = ?", args![["RESERVED", "AVAILABLE"].contains(&status), note, id, uid])?;
        if let Some(v) = &held {
            if status == "RESERVED" {
                update(c.c, "reservations", "id", v.s("id"), json!({ "organizationId": org, "expiresAt": expires }))?;
                deliver(c.c, v.s("requestId"), v.s("requestItemId"), 1, c.uid())?;
            } else { close_reservation(c.c, uid)?; }
        }
    }
    update(c.c, "transfers", "id", id, json!({ "status": "RECEIVED", "receivedAt": now(), "receivedBy": c.uid(), "receiveTemperatureC": temperature }))?;
    notify_org(c.c, t.s("fromOrgId"), "transfers.view", &Message::new("TRANSFER", format!("Transfer {tno} was received"), format!("{} confirmed {} unit(s).", c.org_row()?.s("name"), units.len())).link(format!("/app/transfers/{id}")), None)?;
    if let Some(r) = &request { tell_requester(c.c, r, format!("Units arrived for {}", r.s("requestNo")), format!("Transfer {tno} was received."), Some(c.uid()))?; }
    c.audit("transfer.receive", "transfer", Some(id), json!({ "transferNo": tno }))?;
    ok(Value::Null)
}
pub fn cancel(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["transfers.manage"])?;
    let (t, request, units) = open(c, id, "from_org_id")?;
    for u in &units {
        let passed = find(c.c, "donations", u.s("donationId"))?.unwrap_or_default().s("testingStatus") == "PASSED";
        let status = if u.s("expiresAt") <= now().as_str() { "EXPIRED" } else if !passed { "QUARANTINED" } else if request.is_some() { "RESERVED" } else { "AVAILABLE" };
        change(c.c, u, status, "TRANSFER_CANCELLED", Some(c.uid()), Why { transfer: Some(id), request: request.as_ref().map(|r| r.s("id")), ..Why::default() })?;
        if ["EXPIRED", "QUARANTINED"].contains(&status) { close_reservation(c.c, u.s("id"))?; }
    }
    update(c.c, "transfers", "id", id, json!({ "status": "CANCELLED" }))?;
    notify_org(c.c, t.s("toOrgId"), "transfers.view", &Message::new("TRANSFER", format!("Transfer {} was cancelled", t.s("transferNo")), format!("{} kept the units.", c.org_row()?.s("name"))).link(format!("/app/transfers/{id}")), None)?;
    c.audit("transfer.cancel", "transfer", Some(id), json!({ "transferNo": t.s("transferNo") }))?;
    ok(Value::Null)
}

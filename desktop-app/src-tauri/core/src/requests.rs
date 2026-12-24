use crate::db::{all, count, exists, find, from_now, insert, next_no, now, one, run, update, Get, Row, Sql};
use crate::domain::{low, suggested, OPEN_STATUSES, PRIORITIES};
use crate::error::{bad, conflict, field, forbidden, not_found, Res};
use crate::form::Form;
use crate::inventory::{alert_low, change, load, load_many, stock, Why, USABLE};
use crate::notify::{blood_banks, org as notify_org, users as notify_users, Message};
use crate::organizations::own_department;
use crate::{args, created, ok, org_settings, Ctx, Reply};
use chrono::Duration;
use rusqlite::Connection;
use serde_json::{json, Value};

pub const OPEN: &str = "r.status in ('PENDING','UNDER_REVIEW','APPROVED','PARTIALLY_FULFILLED')";
const ITEMS: &str = "(select json_group_array(json_object('id', i.id, 'bloodGroup', i.blood_group, 'component', i.component, 'quantity', i.quantity, 'fulfilledQuantity', i.fulfilled_quantity) order by i.blood_group, i.component) from request_items i where i.request_id = r.id) as \"items:json\"";
const FIELDS: &str = "r.id, r.request_no, r.hospital_name, r.city, r.country, r.priority, r.status, r.verification_status, r.public_visible, r.required_by, r.created_at, r.is_demo";

struct Wanted { data: Value, items: Vec<(String, String, i64)> }
fn read(f: &Form, hospital: bool) -> Wanted {
    let required_by = f.time("requiredBy");
    if required_by <= from_now(-Duration::hours(1)) { f.err("requiredBy", "Choose a time in the future."); }
    let mut data = json!({ "priority": f.pick("priority", &PRIORITIES), "requiredBy": required_by, "city": f.text("city", 100), "country": f.country("country"), "location": f.opt_text("location", 300), "contactName": f.text("contactName", 120), "contactPhone": f.phone("contactPhone"), "notes": f.opt_text("notes", 1000) });
    if hospital { data["hospitalName"] = f.text("hospitalName", 160).into(); }
    Wanted { data, items: f.list("items", 8, "Add at least one item.").iter().map(|i| (i.group("bloodGroup"), i.component("component"), i.int("quantity", 1, 100))).collect() }
}

/// Which requests an organization can see: its own, those addressed to it, and verified open requests when it is a blood bank.
/// Another organization's request stays hidden until it has been verified.
pub fn visible(c: &Ctx) -> Res<Sql> {
    let org = c.org_row()?;
    let id = org.s("id");
    let q = Sql::new("(r.requester_org_id = ? or (r.fulfiller_org_id = ? and (r.requester_org_id is null or r.verification_status = 'VERIFIED'))", args![id, id]);
    Ok(q.add(if org.s("type") == "BLOOD_BANK" { " or (r.fulfiller_org_id is null and r.status = 'PENDING' and r.verification_status = 'VERIFIED'))" } else { ")" }, vec![]))
}

/// Who has to act next on a request, seen from one organization.
fn next_step(r: &Row, org: &str, n: &Row) -> Value {
    let step = |code: &str, ours: bool| json!({ "code": code, "ours": ours });
    let counted = |code: &str, ours: bool, count: i64| json!({ "code": code, "ours": ours, "count": count });
    let (from, to, status) = (r.opt("requesterOrgId"), r.opt("fulfillerOrgId"), r.s("status"));
    let (own, supplies, direct) = (from == Some(org), to == Some(org), from.is_none() || from == to);
    if ["REJECTED", "CANCELLED"].contains(&status) { return step("NONE", false) }
    if r.s("verificationStatus") == "UNVERIFIED" { return step("VERIFY", if from.is_some() { own } else { supplies }) }
    if to.is_none() { return step("TAKE", !own) }
    if ["PENDING", "UNDER_REVIEW"].contains(&status) { return step("REVIEW", supplies) }
    if n.i("inTransit") > 0 { return counted("RECEIVE", own, n.i("inTransit")) }
    if n.i("supplierHeld") > 0 { return counted(if direct { "ISSUE" } else { "DISPATCH" }, supplies, n.i("supplierHeld")) }
    if n.i("requesterHeld") > 0 { return counted("ISSUE", own, n.i("requesterHeld")) }
    let missing = n.i("needed") - n.i("delivered");
    if missing > 0 { counted("RESERVE", supplies, missing) } else { step("NONE", false) }
}
/// Unit counts that drive next_step.
fn counts(c: &Connection, id: &str) -> Res<Row> {
    Ok(one(c, &Sql::new("select (select sum(quantity) from request_items i where i.request_id = r.id) as needed, (select sum(fulfilled_quantity) from request_items i where i.request_id = r.id) as delivered,
        count(u.id) filter (where u.status = 'RESERVED' and v.organization_id = r.fulfiller_org_id) as supplier_held, count(u.id) filter (where u.status = 'IN_TRANSIT') as in_transit,
        count(u.id) filter (where u.status = 'RESERVED' and v.organization_id = r.requester_org_id and r.requester_org_id <> r.fulfiller_org_id) as requester_held
        from blood_requests r left join reservations v on v.request_id = r.id and v.status = 'ACTIVE' left join blood_units u on u.id = v.unit_id where r.id = ? group by r.id", args![id]))?.unwrap_or_default())
}

/* Lists */
pub fn list(c: &mut Ctx) -> Res<Reply> {
    c.need(&["requests.view"])?;
    let f = c.filters();
    let (status, priority, group, component) = (f.opt_text("status", 40), f.opt_pick("priority", &PRIORITIES, "Choose one of the options."), f.opt_group("bloodGroup"), f.opt_component("component"));
    let (direction, p) = (f.opt_pick("direction", &["incoming", "outgoing", "open"], "Choose one of the options."), c.paging(&f)?);
    let org = c.org()?;
    let mut q = Sql::new(&format!("select {FIELDS}, {ITEMS}, s.name as fulfiller, r.fulfiller_org_id, coalesce(r.requester_org_id = ?, false) as \"own?\" from blood_requests r left join organizations s on s.id = r.fulfiller_org_id where "), args![org]).join(visible(c)?);
    q = if status.as_deref() == Some("OPEN") { q.add(&format!(" and {OPEN}"), vec![]) } else { q.when(&status, " and r.status = ?") };
    q = match direction.as_deref() { Some("outgoing") => q.add(" and r.requester_org_id = ?", args![org]), Some("incoming") => q.add(" and r.fulfiller_org_id = ?", args![org]), Some(_) => q.add(" and r.fulfiller_org_id is null", vec![]), None => q };
    q = q.when(&priority, " and r.priority = ?").when(&group, " and exists (select 1 from request_items i where i.request_id = r.id and i.blood_group = ?)").when(&component, " and exists (select 1 from request_items i where i.request_id = r.id and i.component = ?)")
        .when(&p.q, " and (has(r.request_no, ?) or has(r.hospital_name, ?) or has(r.city, ?))");
    c.list(q, &p, &[("number", "r.request_no"), ("due", "r.required_by"), ("status", "r.status")], &format!("{OPEN} desc, case r.priority when 'EMERGENCY' then 0 when 'URGENT' then 1 else 2 end, r.created_at desc, r.id"))
}
/// Open requests in the order they are due, with the next step and what our own stock could cover.
pub fn queue(c: &mut Ctx) -> Res<Reply> {
    c.need(&["requests.view"])?;
    let org = c.org()?;
    let q = Sql::new(&format!("select {FIELDS}, {ITEMS}, r.requester_org_id, r.fulfiller_org_id, s.name as fulfiller, coalesce(r.requester_org_id = ?, false) as \"own?\" from blood_requests r left join organizations s on s.id = r.fulfiller_org_id where "), args![org]).join(visible(c)?)
        .add(&format!(" and ({OPEN} or (r.status = 'FULFILLED' and exists (select 1 from reservations v join blood_units u on u.id = v.unit_id where v.request_id = r.id and v.status = 'ACTIVE' and v.organization_id = ? and u.status = 'RESERVED'))) order by r.required_by, r.id limit 200"), args![org]);
    let stock = if c.can("inventory.view") { Some(stock(c.c, org)?) } else { None };
    let have = |g: &str, k: &str| stock.as_ref().map(|s| s["rows"].as_array().into_iter().flatten().filter_map(Value::as_object).find(|r| r.s("bloodGroup") == g && r.s("component") == k).map_or(0, |r| r.i("available")));
    let mut rows = all(c.c, &q)?;
    for r in &mut rows {
        let next = next_step(r, org, &counts(c.c, r.s("id"))?);
        let items: Vec<Value> = r.v("items").as_array().into_iter().flatten().filter_map(Value::as_object).map(|i| {
            let (g, k, mut i) = (i.s("bloodGroup").to_string(), i.s("component").to_string(), i.clone());
            i.insert("exact".into(), json!(have(&g, &k)));
            i.insert("other".into(), json!(stock.as_ref().map(|_| suggested(&g, &k)[1..].iter().filter_map(|x| have(x, &k)).sum::<i64>())));
            i.into()
        }).collect();
        r.insert("next".into(), next);
        r.insert("items".into(), items.into());
        r.remove("requesterOrgId");
        r.remove("fulfillerOrgId");
    }
    ok(json!(rows))
}
fn history(c: &Connection, id: &str) -> Res<Value> {
    Ok(json!(all(c, &Sql::new("select h.id, h.from_status, h.to_status, h.note, h.created_at, o.name as organization from request_status_history h left join users u on u.id = h.changed_by left join organizations o on o.id = u.organization_id where h.request_id = ? order by h.id", args![id]))?))
}
pub fn show(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["requests.view"])?;
    let org = c.org()?;
    let mut r = one(c.c, &Sql::new(&format!("select r.*, {ITEMS}, a.name as requester, b.name as fulfiller, d.name as department from blood_requests r left join organizations a on a.id = r.requester_org_id left join organizations b on b.id = r.fulfiller_org_id left join departments d on d.id = r.department_id where r.id = ? and "), args![id]).join(visible(c)?))?.ok_or_else(|| not_found("Request"))?;
    let (own, supplies) = (r.s("requesterOrgId") == org, r.s("fulfillerOrgId") == org);
    let involved = own || supplies;
    let reservations = if involved { all(c.c, &Sql::new("select v.id, v.status, v.request_item_id, v.unit_id, u.unit_no, u.blood_group, u.component, u.status as unit_status, u.expires_at as unit_expires_at, v.expires_at, v.crossmatch_result, v.crossmatch_reference, v.authorized_by, v.issued_to, v.closed_at, v.organization_id = ? as \"held?\", o.name as holder
        from reservations v join blood_units u on u.id = v.unit_id join organizations o on o.id = v.organization_id where v.request_id = ? order by v.created_at, v.rowid", args![org, id]))? } else { vec![] };
    let transfers = if involved { all(c.c, &Sql::new("select id, transfer_no, status, dispatched_at from transfers where request_id = ? order by dispatched_at", args![id]))? } else { vec![] };
    // Patient identity never leaves the requesting organization. Open requests hide the reference too.
    let patient = match r.opt("patientId").filter(|_| own && c.can("patients.view")) { Some(p) => find(c.c, "patients", p)?.map(|p| crate::only(&p, &["id", "fullName", "bloodGroup"])), None => None };
    let next = next_step(&r, org, &counts(c.c, id)?);
    let local = supplies && (own || r.opt("requesterOrgId").is_none());
    if !own { r.insert("patientId".into(), Value::Null); }
    if !involved { r.insert("patientReference".into(), Value::Null); }
    for (k, v) in [("patient", json!(patient)), ("own", own.into()), ("supplies", supplies.into()), ("local", local.into()), ("requireCrossmatch", c.org_settings(org)?.v("requireCrossmatch").clone()),
        ("reservations", json!(reservations)), ("transfers", json!(transfers)), ("history", history(c.c, id)?), ("next", next)] { r.insert(k.into(), v); }
    ok(r)
}

/* Creating */
fn announce(c: &Connection, r: &Row, items: &[(String, String, i64)], except: Option<&str>) -> Res<()> {
    let (no, emergency) = (r.s("requestNo"), r.s("priority") == "EMERGENCY");
    let what: Vec<String> = items.iter().map(|(g, k, n)| format!("{n} × {g} {}", low(k))).collect();
    let m = Message::new(if emergency { "EMERGENCY" } else { "REQUEST" }, if emergency { format!("Emergency request {no}") } else { format!("New blood request {no}") }, format!("{}, {}: {}", r.s("hospitalName"), r.s("city"), what.join(", "))).urgent(emergency).link(format!("/app/requests/{}", r.s("id")));
    match r.opt("fulfillerOrgId") { Some(o) => notify_org(c, o, "requests.review", &m, except), None => blood_banks(c, "requests.review", &m, except) }
}
fn save(c: &Ctx, w: Wanted, extra: Value) -> Res<Row> {
    let verified = extra["requesterOrgId"].is_string() && c.can("requests.review");
    let mut data = w.data;
    for (k, v) in extra.as_object().into_iter().flatten() { data[k] = v.clone(); }
    data["publicVisible"] = (verified && extra["publicVisible"] == true).into();
    data["requestNo"] = next_no(c.c, "R", "request")?.into();
    data["createdBy"] = c.uid().into();
    data["verificationStatus"] = (if verified { "VERIFIED" } else { "UNVERIFIED" }).into();
    data["verifiedBy"] = json!(verified.then(|| c.uid()));
    let r = insert(c.c, "blood_requests", data)?;
    let id = r.s("id");
    for (g, k, n) in &w.items { insert(c.c, "request_items", json!({ "requestId": id, "bloodGroup": g, "component": k, "quantity": n }))?; }
    insert(c.c, "request_status_history", json!({ "requestId": id, "toStatus": "PENDING", "changedBy": c.uid() }))?;
    match r.opt("requesterOrgId").filter(|_| !verified) {
        None => announce(c.c, &r, &w.items, Some(c.uid()))?,
        Some(o) => { let e = r.s("priority") == "EMERGENCY"; notify_org(c.c, o, "requests.review", &Message::new(if e { "EMERGENCY" } else { "REQUEST" }, format!("Verify request {}", r.s("requestNo")), "It will be sent to blood banks after a reviewer verifies it.").urgent(e).link(format!("/app/requests/{id}")), Some(c.uid()))?; }
    }
    Ok(r)
}
pub fn create(c: &mut Ctx) -> Res<Reply> {
    c.need(&["requests.create"])?;
    let org = c.org_row()?;
    let me = org.s("id");
    let f = c.form();
    let mut w = read(&f, false);
    w.data["hospitalName"] = org.s("name").into();
    let (patient, reference, department, supplier, public) = (f.opt_uuid("patientId"), f.text("patientReference", 80), f.opt_uuid("departmentId"), f.opt_uuid("fulfillerOrgId"), f.flag_or("publicVisible", false));
    f.done()?;
    if let Some(p) = &patient { if !exists(c.c, "select 1 from patients where id = ? and organization_id = ?", args![p, me])? { return Err(bad("Choose one of your patients.")) } }
    own_department(c, &department)?;
    if let Some(s) = supplier.as_deref().filter(|s| *s != me) { if !exists(c.c, "select 1 from organizations where id = ? and status = 'ACTIVE' and type in ('BLOOD_BANK','HOSPITAL')", args![s])? { return Err(bad("Choose a supplier from the list.")) } }
    let r = save(c, w, json!({ "requesterOrgId": me, "fulfillerOrgId": supplier, "patientId": patient, "patientReference": reference, "departmentId": department, "publicVisible": public, "isDemo": org.b("isDemo") }))?;
    c.audit("request.create", "blood_request", Some(r.s("id")), json!({ "requestNo": r.s("requestNo"), "priority": r.s("priority") }))?;
    created(r)
}

/* Status */
fn own(c: &Ctx, id: &str) -> Res<Row> { one(c.c, &Sql::new("select * from blood_requests r where r.id = ? and ", args![id]).join(visible(c)?))?.ok_or_else(|| not_found("Request")) }
pub fn set_status(c: &Connection, r: &Row, to: &str, by: &str, note: Option<&str>) -> Res<()> {
    if r.s("status") == to { return Ok(()) }
    update(c, "blood_requests", "id", r.s("id"), json!({ "status": to }))?;
    insert(c, "request_status_history", json!({ "requestId": r.s("id"), "fromStatus": r.s("status"), "toStatus": to, "note": note, "changedBy": by }))?;
    Ok(())
}
/// Tells the people on the requesting side about progress.
pub fn tell_requester(c: &Connection, r: &Row, title: String, body: impl Into<String>, except: Option<&str>) -> Res<()> {
    let m = Message::new("REQUEST_UPDATE", title, body).link(format!("/app/{}/{}", if r.opt("requesterOrgId").is_some() { "requests" } else { "my-requests" }, r.s("id")));
    let mut told = vec![r.s("createdBy").to_string()];
    if let Some(o) = r.opt("requesterOrgId") {
        told.extend(all(c, &Sql::new("select u.id from users u join role_permissions p on p.role_code = u.role_code and p.permission_code = 'requests.review' where u.organization_id = ? and u.status = 'ACTIVE'", args![o]))?.iter().map(|u| u.s("id").to_string()));
    }
    notify_users(c, told, &m, except)
}
pub fn verification(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["requests.review"])?;
    let f = c.form();
    let (yes, public) = (f.flag("verified"), f.flag_or("publicVisible", false));
    f.done()?;
    let r = own(c, id)?;
    if r.opt("requesterOrgId").or(r.opt("fulfillerOrgId")) != Some(c.org()?) { return Err(forbidden("Only the organization responsible for this request can verify it.")) }
    if !OPEN_STATUSES.contains(&r.s("status")) { return Err(conflict("This request is already closed.")) }
    let status = if yes { "VERIFIED" } else { "REJECTED" };
    update(c.c, "blood_requests", "id", id, json!({ "verificationStatus": status, "verifiedBy": c.uid(), "publicVisible": yes && public }))?;
    if !yes { set_status(c.c, &r, "REJECTED", c.uid(), Some("The request could not be verified."))?; }
    else if r.s("verificationStatus") != "VERIFIED" && r.opt("requesterOrgId").is_some() {
        let items: Vec<_> = all(c.c, &Sql::new("select * from request_items where request_id = ?", args![id]))?.iter().map(|i| (i.s("bloodGroup").to_string(), i.s("component").to_string(), i.i("quantity"))).collect();
        announce(c.c, &r, &items, Some(c.uid()))?;
    }
    if r.s("verificationStatus") != status {
        let no = r.s("requestNo");
        let (t, b) = if yes { (format!("Request {no} is verified"), "It can now be processed.") } else { (format!("Request {no} could not be verified"), "Contact the organization for details.") };
        tell_requester(c.c, &r, t, b, Some(c.uid()))?;
    }
    c.audit("request.verification", "blood_request", Some(id), json!({ "status": status, "publicVisible": yes && public }))?;
    ok(Value::Null)
}
pub fn review(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["requests.review"])?;
    let f = c.form();
    let (action, note) = (f.pick("action", &["START", "APPROVE", "REJECT", "RETURN"]), f.opt_text("note", 500));
    if action == "REJECT" && note.is_none() { f.err("note", "Give a reason, so the requester knows what to do next."); }
    f.done()?;
    let (from, to, title): (&[&str], &str, &str) = match action.as_str() {
        "START" => (&["PENDING"], "UNDER_REVIEW", "is under review"),
        "APPROVE" => (&["PENDING", "UNDER_REVIEW"], "APPROVED", "was approved"),
        "REJECT" => (&["PENDING", "UNDER_REVIEW", "APPROVED"], "REJECTED", "was rejected"),
        _ => (&["UNDER_REVIEW", "APPROVED"], "PENDING", "is open to other blood banks again"),
    };
    let r = own(c, id)?;
    let (org, no, supplier) = (c.org_row()?, r.s("requestNo"), r.opt("fulfillerOrgId"));
    if supplier.is_some_and(|s| s != org.s("id")) { return Err(forbidden("Only the supplying organization can review this request.")) }
    if supplier.is_none() && r.s("requesterOrgId") == org.s("id") && org.s("type") != "BLOOD_BANK" { return Err(conflict("This request is open to blood banks. One of them has to accept it.")) }
    if supplier.is_none() && action == "REJECT" { return Err(conflict("This request is open to every blood bank. Ignore it if you cannot help.")) }
    if !from.contains(&r.s("status")) { return Err(conflict("Someone already moved this request forward. Refresh the page.")) }
    if action == "APPROVE" && r.s("verificationStatus") != "VERIFIED" { return Err(conflict("Verify this request before approving it.")) }
    if action == "RETURN" && r.opt("requesterOrgId").is_none() { return Err(conflict("A patient sent this request to you directly. Reject it with a reason instead.")) }
    if action == "REJECT" || action == "RETURN" { free_all(c.c, id, c.uid(), &format!("Request {no} {title}"))?; }
    update(c.c, "blood_requests", "id", id, json!({ "fulfillerOrgId": if action == "RETURN" { None } else { Some(org.s("id")) } }))?;
    set_status(c.c, &r, to, c.uid(), note.as_deref())?;
    tell_requester(c.c, &r, format!("Request {no} {title}"), note.unwrap_or_else(|| format!("Updated by {}.", org.s("name"))), Some(c.uid()))?;
    c.audit(&format!("request.{}", action.to_lowercase()), "blood_request", Some(id), json!({ "requestNo": no }))?;
    ok(Value::Null)
}
fn close(c: &Ctx, r: &Row, note: Option<&str>) -> Res<()> {
    if !OPEN_STATUSES.contains(&r.s("status")) { return Err(conflict("This request is already closed.")) }
    let (id, no) = (r.s("id"), r.s("requestNo"));
    free_all(c.c, id, c.uid(), &format!("Request {no} was cancelled"))?;
    update(c.c, "blood_requests", "id", id, json!({ "publicVisible": false }))?;
    set_status(c.c, r, "CANCELLED", c.uid(), note)?;
    if let Some(o) = r.opt("fulfillerOrgId").filter(|o| c.org().ok() != Some(o)) { notify_org(c.c, o, "requests.review", &Message::new("REQUEST", format!("Request {no} was cancelled"), note.unwrap_or("Reserved units went back to stock.")).link(format!("/app/requests/{id}")), None)?; }
    c.audit("request.cancel", "blood_request", Some(id), json!({ "requestNo": no }))
}
pub fn cancel(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["requests.create"])?;
    let f = c.form();
    let note = f.opt_text("note", 500);
    f.done()?;
    let r = own(c, id)?;
    if r.s("requesterOrgId") != c.org()? { return Err(forbidden("Only the requesting organization can cancel this request.")) }
    close(c, &r, note.as_deref())?;
    ok(Value::Null)
}

/* Allocation */
fn outstanding(c: &Connection, r: &Row, item: &str) -> Res<(Row, i64)> {
    let i = one(c, &Sql::new("select * from request_items where id = ? and request_id = ?", args![item, r.s("id")]))?.ok_or_else(|| not_found("Request item"))?;
    // Units already delivered are counted in fulfilledQuantity, so only the supplier's live reservations are added.
    let held = count(c, &Sql::new("select count(*) from reservations where request_item_id = ? and status = 'ACTIVE' and organization_id = ?", args![item, r.s("fulfillerOrgId")]))?;
    let open = i.i("quantity") - i.i("fulfilledQuantity") - held;
    Ok((i, open))
}
/// Advisory list: identical group first, then ABO/Rh suggestions, soonest expiry first.
pub fn candidates(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["requests.allocate"])?;
    let f = c.filters();
    let item = f.uuid("itemId");
    f.done()?;
    let r = one(c.c, &Sql::new("select * from blood_requests where id = ? and fulfiller_org_id = ?", args![id, c.org()?]))?.ok_or_else(|| not_found("Request"))?;
    let (item, open) = outstanding(c.c, &r, &item)?;
    let mut units = Vec::new();
    for g in suggested(item.s("bloodGroup"), item.s("component")) {
        units.extend(all(c.c, &Sql::new(&format!("select u.id, u.unit_no, u.blood_group, u.component, u.volume_ml, u.expires_at, u.storage_location, u.blood_group = ? as \"identical?\" from blood_units u where u.organization_id = ? and {USABLE} and u.component = ? and u.blood_group = ? order by u.expires_at limit 100"), args![item.s("bloodGroup"), c.org()?, item.s("component"), g]))?);
    }
    units.truncate(100);
    ok(json!({ "units": units, "open": open, "item": item }))
}
pub fn reserve(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["requests.allocate"])?;
    let f = c.form();
    let (item, ids, reviewed) = (f.uuid("requestItemId"), f.uuids("unitIds", 100, "Choose at least one unit."), f.flag_or("acknowledgeSubstitution", false));
    f.done()?;
    let org = c.org()?;
    let r = own(c, id)?;
    if r.s("fulfillerOrgId") != org { return Err(forbidden("Only the supplying organization can reserve units.")) }
    if !["APPROVED", "PARTIALLY_FULFILLED"].contains(&r.s("status")) { return Err(conflict("Approve the request before reserving units.")) }
    let (item, open) = outstanding(c.c, &r, &item)?;
    let units = load_many(c.c, &ids, Some(org))?;
    if units.len() as i64 > open { return Err(conflict(if open > 0 { format!("Only {open} more unit(s) are needed.") } else { "Enough units are already reserved for this item.".into() })) }
    let groups = suggested(item.s("bloodGroup"), item.s("component"));
    let expires = from_now(Duration::hours(c.org_settings(org)?.i("reservationHours")));
    for u in &units {
        let (no, g) = (u.s("unitNo"), u.s("bloodGroup"));
        if u.s("component") != item.s("component") { return Err(bad(format!("Unit {no} is a different component."))) }
        if !groups.contains(&g) { return Err(bad(format!("Unit {no} ({g}) is not on the suggestion list for {}.", item.s("bloodGroup")))) }
        if g != item.s("bloodGroup") && !reviewed { return Err(bad("Confirm that a qualified person reviewed the different blood group.")) }
        change(c.c, u, "RESERVED", "RESERVED", Some(c.uid()), Why { request: Some(id), ..Why::default() })?;
        insert(c.c, "reservations", json!({ "unitId": u.s("id"), "requestId": id, "requestItemId": item.s("id"), "organizationId": org, "reservedBy": c.uid(), "expiresAt": expires }))?;
    }
    let mut seen: Vec<&str> = units.iter().map(|u| u.s("bloodGroup")).collect();
    seen.dedup();
    for g in seen { alert_low(c.c, org, Some((g, item.s("component"))))?; }
    c.audit("request.reserve", "blood_request", Some(id), json!({ "requestNo": r.s("requestNo"), "units": units.iter().map(|u| u.s("unitNo")).collect::<Vec<_>>() }))?;
    created(Value::Null)
}
/// Units delivered for a request item. The request status follows the totals.
pub fn deliver(c: &Connection, request: &str, item: &str, delta: i64, by: &str) -> Res<()> {
    run(c, "update request_items set fulfilled_quantity = fulfilled_quantity + ? where id = ?", args![delta, item])?;
    let items = all(c, &Sql::new("select * from request_items where request_id = ?", args![request]))?;
    let done = items.iter().all(|i| i.i("fulfilledQuantity") >= i.i("quantity"));
    let next = if done { "FULFILLED" } else if items.iter().any(|i| i.i("fulfilledQuantity") > 0) { "PARTIALLY_FULFILLED" } else { "APPROVED" };
    let r = find(c, "blood_requests", request)?.ok_or_else(|| not_found("Request"))?;
    set_status(c, &r, next, by, None)?;
    if done && r.s("status") != next { tell_requester(c, &r, format!("Request {} is fulfilled", r.s("requestNo")), "All requested units were delivered.", None)?; }
    Ok(())
}
/// Frees a reserved unit and returns it to general stock.
pub fn free(c: &Connection, v: &Row, by: Option<&str>, reason: &str) -> Res<()> {
    let u = load(c, v.s("unitId"), None)?;
    if u.s("status") == "IN_TRANSIT" { return Err(conflict(format!("Unit {} is in transit. Receive or cancel the transfer first.", u.s("unitNo")))) }
    update(c, "reservations", "id", v.s("id"), json!({ "status": "RELEASED", "closedAt": now() }))?;
    if u.s("status") == "RESERVED" {
        let (to, kind) = if u.s("expiresAt") <= now().as_str() { ("EXPIRED", "EXPIRED") } else { ("AVAILABLE", "UNRESERVED") };
        change(c, &u, to, kind, by, Why { reason: Some(reason.into()), request: v.opt("requestId"), ..Why::default() })?;
    }
    Ok(())
}
fn free_all(c: &Connection, request: &str, by: &str, reason: &str) -> Res<()> {
    for v in all(c, &Sql::new("select * from reservations where request_id = ? and status = 'ACTIVE' order by unit_id", args![request]))? { free(c, &v, Some(by), reason)?; }
    Ok(())
}
/// Hourly: reservations do not hold blood forever.
pub fn expire_reservations(c: &Connection) -> Res<()> {
    for v in all(c, &Sql::new("select v.* from reservations v join blood_units u on u.id = v.unit_id where v.status = 'ACTIVE' and v.expires_at < ? and u.status = 'RESERVED' order by v.unit_id", args![now()]))? {
        free(c, &v, None, "Reservation time ran out")?;
        notify_org(c, v.s("organizationId"), "requests.allocate", &Message::new("INVENTORY", "A reservation ran out", "The unit went back to available stock.").link(format!("/app/requests/{}", v.s("requestId"))).once(format!("res:{}", v.s("id"))), None)?;
    }
    Ok(())
}

/* One reservation */
fn reservation(c: &Ctx, id: &str) -> Res<(Row, Row)> {
    let v = one(c.c, &Sql::new("select * from reservations where id = ? and organization_id = ?", args![id, c.org()?]))?.ok_or_else(|| not_found("Reservation"))?;
    if v.s("status") != "ACTIVE" { return Err(conflict("This reservation is already closed.")) }
    let r = find(c.c, "blood_requests", v.s("requestId"))?.ok_or_else(|| not_found("Request"))?;
    Ok((v, r))
}
pub fn release(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["requests.allocate", "inventory.issue"])?;
    let (v, _) = reservation(c, id)?;
    free(c.c, &v, Some(c.uid()), "Reservation cancelled")?;
    c.audit("reservation.release", "reservation", Some(id), Value::Null)?;
    ok(Value::Null)
}
pub fn crossmatch(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["inventory.issue"])?;
    let f = c.form();
    let (result, reference) = (f.pick("result", &["COMPATIBLE", "INCOMPATIBLE"]), f.text("reference", 80));
    f.done()?;
    let (v, r) = reservation(c, id)?;
    update(c.c, "reservations", "id", id, json!({ "crossmatchResult": result, "crossmatchReference": reference, "crossmatchBy": c.uid(), "crossmatchAt": now() }))?;
    if result == "INCOMPATIBLE" {
        free(c.c, &v, Some(c.uid()), "Crossmatch incompatible")?;
        // A delivered unit that cannot be used leaves the request short by one again.
        if r.s("requesterOrgId") == c.org()? && r.s("fulfillerOrgId") != c.org()? { deliver(c.c, r.s("id"), v.s("requestItemId"), -1, c.uid())?; }
    }
    c.audit("reservation.crossmatch", "reservation", Some(id), json!({ "result": result }))?;
    ok(Value::Null)
}
pub fn issue(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["inventory.issue"])?;
    let f = c.form();
    let (by, to) = (f.text("authorizedBy", 120), f.text("issuedTo", 120));
    f.confirm("confirmed", "Confirm the bedside and paperwork checks.");
    f.done()?;
    let org = c.org()?;
    let (v, r) = reservation(c, id)?;
    if r.opt("requesterOrgId").is_some_and(|o| o != org) { return Err(conflict("This request belongs to another organization. Dispatch the unit as a transfer.")) }
    let u = load(c.c, v.s("unitId"), Some(org))?;
    if find(c.c, "donations", u.s("donationId"))?.unwrap_or_default().s("testingStatus") != "PASSED" { return Err(conflict("This unit no longer has complete, passed laboratory results.")) }
    if org_settings(c.c, org)?.b("requireCrossmatch") && ["RED_CELLS", "WHOLE_BLOOD"].contains(&u.s("component")) && v.s("crossmatchResult") != "COMPATIBLE" { return Err(conflict("Record a compatible crossmatch before issuing this unit.")) }
    change(c.c, &u, "ISSUED", "ISSUED", Some(c.uid()), Why { request: Some(r.s("id")), ..Why::say(format!("Authorized by {by}")) })?;
    update(c.c, "reservations", "id", id, json!({ "status": "ISSUED", "closedAt": now(), "authorizedBy": by, "issuedTo": to }))?;
    if r.s("fulfillerOrgId") == org { deliver(c.c, r.s("id"), v.s("requestItemId"), 1, c.uid())?; }
    c.audit("unit.issue", "blood_unit", Some(u.s("id")), json!({ "unitNo": u.s("unitNo"), "requestNo": r.s("requestNo") }))?;
    ok(Value::Null)
}

/* Requests a patient submits personally */
pub fn my_list(c: &mut Ctx) -> Res<Reply> {
    c.role("PATIENT")?;
    let p = c.paging(&c.filters())?;
    c.list(Sql::new(&format!("select {FIELDS}, {ITEMS}, s.name as fulfiller from blood_requests r left join organizations s on s.id = r.fulfiller_org_id where r.created_by = ?"), args![c.uid()]), &p, &[], "r.created_at desc, r.id")
}
pub fn my_create(c: &mut Ctx) -> Res<Reply> {
    c.role("PATIENT")?;
    let f = c.form();
    let w = read(&f, true);
    let (to, reference) = (f.uuid("organizationId"), f.opt_text("patientReference", 80));
    f.done()?;
    let org = one(c.c, &Sql::new("select * from organizations where id = ? and status = 'ACTIVE' and type in ('HOSPITAL','BLOOD_BANK')", args![to]))?.ok_or_else(|| field("organizationId", "Choose an organization from the list."))?;
    if count(c.c, &Sql::new(&format!("select count(*) from blood_requests r where r.created_by = ? and {OPEN}"), args![c.uid()]))? >= 5 { return Err(conflict("You already have 5 open requests. Cancel one, or call the organization.")) }
    let r = save(c, w, json!({ "fulfillerOrgId": to, "patientReference": reference.unwrap_or_else(|| "Not given".into()), "isDemo": org.b("isDemo") }))?;
    c.audit_for("request.create", "blood_request", Some(r.s("id")), json!({ "requestNo": r.s("requestNo") }), Some(&to))?;
    created(r)
}
fn my_own(c: &Ctx, id: &str) -> Res<Row> { c.role("PATIENT")?; one(c.c, &Sql::new(&format!("select r.*, {ITEMS} from blood_requests r where r.id = ? and r.created_by = ?"), args![id, c.uid()]))?.ok_or_else(|| not_found("Request")) }
pub fn my_show(c: &mut Ctx, id: &str) -> Res<Reply> {
    let mut r = my_own(c, id)?;
    let supplier = match r.opt("fulfillerOrgId") { Some(o) => find(c.c, "organizations", o)?.map(|o| crate::only(&o, &["name", "phone", "city"])), None => None };
    r.insert("fulfiller".into(), json!(supplier));
    r.insert("history".into(), history(c.c, id)?);
    ok(r)
}
pub fn my_cancel(c: &mut Ctx, id: &str) -> Res<Reply> { let r = my_own(c, id)?; close(c, &r, Some("Cancelled by the patient."))?; ok(Value::Null) }

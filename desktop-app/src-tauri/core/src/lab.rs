use crate::db::{all, exists, find, insert, now, one, update, Get, Row, Sql};
use crate::domain::{BLOOD_GROUPS, TEST_TYPES};
use crate::error::{bad, conflict, field, not_found, Res};
use crate::inventory::{recall, record, Why};
use crate::notify::{org as notify_org, Message};
use crate::{args, created, ok, Ctx, Reply};
use rusqlite::Connection;
use serde_json::{json, Value};

const CURRENT: &str = "from lab_tests t where t.donation_id = d.id and not t.superseded";

/// The collecting organization and its chosen laboratory can see a sample. Donor identity is never included.
pub fn list(c: &mut Ctx) -> Res<Reply> {
    c.need(&["lab.view"])?;
    let f = c.filters();
    let (testing, mine, p) = (f.opt_text("testing", 40), f.opt_pick("assigned", &["me"], "Choose one of the options."), c.paging(&f)?);
    let org = c.org()?;
    let mut q = Sql::new(&format!("select d.id, d.donation_no, d.collected_at, d.blood_group, d.testing_status, o.name as source,
          (select json_group_array(json_object('id', t.id, 'testType', t.test_type, 'status', t.status, 'result', t.result, 'performedBy', t.performed_by) order by t.test_type) {CURRENT}) as \"tests:json\", coalesce(d.lab_organization_id, d.organization_id) = ? as \"canWork?\",
          (select count(*) {CURRENT}) as total, (select count(*) {CURRENT} and t.status = 'VERIFIED') as verified, (select count(*) {CURRENT} and t.status = 'RESULTED') as awaiting_verification
        from donations d join organizations o on o.id = d.organization_id where (d.organization_id = ? or d.lab_organization_id = ?)"), args![org, org, org]);
    q = if testing.as_deref() == Some("OPEN") { q.add(" and d.testing_status in ('PENDING','IN_PROGRESS')", vec![]) } else { q.when(&testing, " and d.testing_status = ?") };
    if mine.is_some() { q = q.add(" and exists (select 1 from lab_tests t where t.donation_id = d.id and t.assigned_to = ? and t.status = 'ASSIGNED')", args![c.uid()]); }
    q = q.when(&p.q, " and (has(d.donation_no, ?) or exists (select 1 from blood_units b where b.donation_id = d.id and has(b.unit_no, ?)))");
    c.list(q, &p, &[("number", "d.donation_no"), ("group", "d.blood_group"), ("collected", "d.collected_at"), ("status", "d.testing_status")], "case d.testing_status when 'PENDING' then 0 when 'IN_PROGRESS' then 1 else 2 end, d.collected_at desc, d.id desc")
}
pub fn show(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["lab.view"])?;
    let org = c.org()?;
    let mut d = one(c.c, &Sql::new("select * from donations where id = ? and (organization_id = ? or lab_organization_id = ?)", args![id, org, org]))?.ok_or_else(|| not_found("Sample"))?;
    let tests = all(c.c, &Sql::new("select t.id, t.test_type, t.status, t.result, t.method, t.notes, t.performed_at, t.verified_at, t.superseded, t.created_at, t.assigned_to, a.full_name as assignee, t.performed_by as performed_by_id, p.full_name as performed_by, v.full_name as verified_by
        from lab_tests t left join users p on p.id = t.performed_by left join users v on v.id = t.verified_by left join users a on a.id = t.assigned_to where t.donation_id = ? order by t.test_type, t.created_at", args![id]))?;
    let units = all(c.c, &Sql::new("select id, unit_no, component, status from blood_units where donation_id = ? order by unit_no", args![id]))?;
    let technicians = all(c.c, &Sql::new("select id, full_name from users where organization_id = ? and role_code = 'LAB_TECHNICIAN' and status = 'ACTIVE' order by full_name", args![org]))?;
    let tester = d.opt("labOrganizationId").unwrap_or(d.s("organizationId")).to_string();
    let second = c.org_settings(&tester)?.b("requireSecondVerifier");
    for k in ["donorId", "screeningId", "notes"] { d.remove(k); }
    for (k, v) in [("tests", json!(tests)), ("units", json!(units)), ("technicians", json!(technicians)), ("canWork", (tester == org).into()), ("requireSecondVerifier", second.into())] { d.insert(k.into(), v); }
    ok(d)
}

/// Loads a current test that belongs to the caller's laboratory.
fn own_test(c: &Ctx, id: &str) -> Res<Row> {
    let t = one(c.c, &Sql::new("select * from lab_tests where id = ? and organization_id = ?", args![id, c.org()?]))?.ok_or_else(|| not_found("Test"))?;
    if t.b("superseded") { return Err(conflict("This test was replaced by a repeat test.")) }
    Ok(t)
}
fn own_sample(c: &Ctx, id: &str) -> Res<Row> { one(c.c, &Sql::new("select * from donations where id = ? and coalesce(lab_organization_id, organization_id) = ?", args![id, c.org()?]))?.ok_or_else(|| not_found("Sample")) }
fn current(c: &Connection, donation: &str) -> Res<Vec<Row>> { all(c, &Sql::new("select * from lab_tests where donation_id = ? and not superseded", args![donation])) }

/// Works out the donation's testing status from its current, verified tests.
fn refresh(c: &Connection, donation: &str, by: &str) -> Res<()> {
    let tests = current(c, donation)?;
    let d = find(c, "donations", donation)?.unwrap_or_default();
    let verified: Vec<&Row> = tests.iter().filter(|t| t.s("status") == "VERIFIED").collect();
    let failed = verified.iter().any(|t| t.s("result") == "POSITIVE");
    let passed = verified.len() == tests.len() && verified.iter().any(|t| t.s("testType") == "ABO_RH") && verified.iter().all(|t| t.s("testType") == "ABO_RH" || t.s("result") == "NEGATIVE");
    let status = if failed { "FAILED" } else if passed { "PASSED" } else if tests.iter().any(|t| t.s("status") != "ASSIGNED") { "IN_PROGRESS" } else { "PENDING" };
    if status == d.s("testingStatus") { return Ok(()) }
    update(c, "donations", "id", donation, json!({ "testingStatus": status }))?;
    if failed { recall(c, donation, "A verified laboratory result is reactive.", Some(by))?; }
    if failed || passed {
        let no = d.s("donationNo");
        let m = if passed { Message::new("INVENTORY", "Testing complete", format!("{no} passed. Its units are ready for a release decision.")) } else { Message::new("INVENTORY", "Testing failed", format!("{no} has a reactive result. Its units stay in quarantine.")).urgent(true) };
        notify_org(c, d.s("organizationId"), "inventory.release", &m.link(format!("/app/lab/{donation}")), None)?;
    }
    Ok(())
}
/// The verified typing is the truth: donation, stocked units and donor record follow it.
fn apply_group(c: &Connection, donation: &str, group: &str, by: &str) -> Res<()> {
    let d = find(c, "donations", donation)?.unwrap_or_default();
    if d.s("bloodGroup") != group {
        recall(c, donation, &format!("Verified blood group is {group}, not {}.", d.s("bloodGroup")), Some(by))?;
        update(c, "donations", "id", donation, json!({ "bloodGroup": group }))?;
        for u in all(c, &Sql::new("select * from blood_units where donation_id = ? and status = 'QUARANTINED'", args![donation]))? {
            update(c, "blood_units", "id", u.s("id"), json!({ "bloodGroup": group }))?;
            record(c, &u, u.s("organizationId"), "GROUP_CORRECTED", u.s("status"), Some(by), &Why::say(format!("Blood group changed from {} to {group} after verified typing", u.s("bloodGroup"))))?;
        }
    }
    if let Some(donor) = d.opt("donorId") { update(c, "donors", "id", donor, json!({ "bloodGroup": group, "groupConfirmed": true }))?; }
    Ok(())
}
fn save_result(c: &Ctx, t: &Row, result: &str, method: &Option<String>, notes: &Option<String>) -> Res<()> {
    if t.s("status") != "ASSIGNED" { return Err(conflict("This test already has a result. Order a repeat test to record a new one.")) }
    let valid = if t.s("testType") == "ABO_RH" { BLOOD_GROUPS.contains(&result) } else { ["NEGATIVE", "POSITIVE", "INDETERMINATE"].contains(&result) };
    if !valid { return Err(field("result", "Choose one of the options.")) }
    update(c.c, "lab_tests", "id", t.s("id"), json!({ "result": result, "method": method, "notes": notes, "status": "RESULTED", "performedBy": c.uid(), "performedAt": now() }))?;
    c.audit("lab.result", "lab_test", Some(t.s("id")), json!({ "testType": t.s("testType") }))
}
fn verify_result(c: &Ctx, t: &Row) -> Res<()> {
    if t.s("status") != "RESULTED" { return Err(conflict("There is no result waiting for verification.")) }
    if t.s("performedBy") == c.uid() && c.org_settings(c.org()?)?.b("requireSecondVerifier") { return Err(conflict("A second technician must verify this result. You recorded it.")) }
    update(c.c, "lab_tests", "id", t.s("id"), json!({ "status": "VERIFIED", "verifiedBy": c.uid(), "verifiedAt": now() }))?;
    if t.s("testType") == "ABO_RH" { apply_group(c.c, t.s("donationId"), t.s("result"), c.uid())?; }
    c.audit("lab.verify", "lab_test", Some(t.s("id")), json!({ "testType": t.s("testType") }))
}

pub fn assign(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["lab.record"])?;
    let f = c.form();
    let user = f.uuid("userId");
    f.done()?;
    if own_test(c, id)?.s("status") != "ASSIGNED" { return Err(conflict("This test already has a result.")) }
    if !exists(c.c, "select 1 from users where id = ? and organization_id = ? and role_code = 'LAB_TECHNICIAN'", args![user, c.org()?])? { return Err(bad("Choose one of your laboratory technicians.")) }
    update(c.c, "lab_tests", "id", id, json!({ "assignedTo": user }))?;
    c.audit("lab.assign", "lab_test", Some(id), Value::Null)?;
    ok(Value::Null)
}
pub fn result(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["lab.record"])?;
    let f = c.form();
    let (result, method, notes) = (f.text("result", 20), f.opt_text("method", 120), f.opt_text("notes", 500));
    f.done()?;
    let t = own_test(c, id)?;
    save_result(c, &t, &result, &method, &notes)?;
    refresh(c.c, t.s("donationId"), c.uid())?;
    ok(Value::Null)
}
pub fn verify(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["lab.verify"])?;
    let t = own_test(c, id)?;
    verify_result(c, &t)?;
    refresh(c.c, t.s("donationId"), c.uid())?;
    ok(Value::Null)
}
/// Records several results of one sample at once, all or nothing.
pub fn results(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["lab.record"])?;
    let f = c.form();
    let entries: Vec<(String, String)> = f.list("results", TEST_TYPES.len(), "Enter at least one result.").iter().map(|r| (r.uuid("testId"), r.text("result", 20))).collect();
    let method = f.opt_text("method", 120);
    f.done()?;
    own_sample(c, id)?;
    let tests = current(c.c, id)?;
    for (test, result) in &entries { save_result(c, tests.iter().find(|t| t.s("id") == test).ok_or_else(|| not_found("Test"))?, result, &method, &None)?; }
    refresh(c.c, id, c.uid())?;
    ok(Value::Null)
}
/// Verifies exactly the results the technician saw. Anything changed since then is refused.
pub fn verify_many(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["lab.verify"])?;
    let f = c.form();
    let mut ids = f.uuids("testIds", TEST_TYPES.len(), "Choose at least one result.");
    f.confirm("confirmed", "Confirm that you compared the results.");
    f.done()?;
    own_sample(c, id)?;
    ids.sort();
    ids.dedup();
    let tests = current(c.c, id)?;
    for test in &ids { verify_result(c, tests.iter().find(|t| t.s("id") == test).ok_or_else(|| not_found("Test"))?)?; }
    refresh(c.c, id, c.uid())?;
    ok(Value::Null)
}
/// Orders an extra or repeat test. Released units go back to quarantine until the new result is verified.
pub fn order(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["lab.record"])?;
    let f = c.form();
    let (kind, reason) = (f.pick("testType", &TEST_TYPES), f.opt_text("reason", 300));
    f.done()?;
    own_sample(c, id)?;
    if let Some(t) = current(c.c, id)?.iter().find(|t| t.s("testType") == kind) {
        if t.s("status") == "ASSIGNED" { return Err(conflict("This test is already waiting for a result.")) }
        update(c.c, "lab_tests", "id", t.s("id"), json!({ "superseded": true }))?;
    }
    insert(c.c, "lab_tests", json!({ "donationId": id, "organizationId": c.org()?, "testType": kind, "notes": reason }))?;
    recall(c.c, id, "A repeat laboratory test was ordered.", Some(c.uid()))?;
    refresh(c.c, id, c.uid())?;
    c.audit("lab.repeat", "donation", Some(id), json!({ "testType": kind, "reason": reason }))?;
    created(Value::Null)
}

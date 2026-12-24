use crate::auth::{consent_choices, create_donor, set_consents};
use crate::db::{all, exists, insert, now, one, run, update, Get, Row, Sql};
use crate::domain::{CONSENTS, SEXES};
use crate::error::{bad, conflict, field, not_found, Res};
use crate::form::Form;
use crate::notify::{donor as notify_donor, org as notify_org, Message};
use crate::{args, created, ok, Ctx, Reply};
use rusqlite::Connection;
use serde_json::{json, Map, Value};

fn profile(f: &Form) -> Value {
    json!({ "fullName": f.text("fullName", 120), "email": f.opt_email("email"), "phone": f.opt_phone("phone"), "address": f.opt_text("address", 300), "area": f.opt_text("area", 120), "city": f.text("city", 100), "country": f.country("country"),
        "dateOfBirth": f.opt_date("dateOfBirth"), "sex": f.opt_pick("sex", &SEXES, "Choose one of the options."), "bloodGroup": f.opt_group("bloodGroup"),
        "availability": f.opt_pick("availability", &["AVAILABLE", "UNAVAILABLE"], "Choose one of the options.").unwrap_or_else(|| "AVAILABLE".into()) })
}
fn optional_consents(f: &Form) -> Map<String, Value> { CONSENTS[1..].iter().filter_map(|k| f.opt_flag(k).map(|v| (k.to_string(), v.into()))).collect() }
fn consents_of(c: &Connection, donor: &str) -> Res<Value> {
    let rows = all(c, &Sql::new("select type, granted from donor_consents where donor_id = ?", args![donor]))?;
    Ok(Value::Object(CONSENTS.iter().map(|k| (k.to_string(), rows.iter().any(|r| r.s("type") == *k && r.b("granted")).into())).collect()))
}
/// A donor record opens only for organizations linked to that donor.
fn linked(c: &Ctx, id: &str) -> Res<Row> {
    one(c.c, &Sql::new("select d.* from donors d join donor_organizations l on l.donor_id = d.id and l.organization_id = ? where d.id = ?", args![c.org()?, id]))?.ok_or_else(|| not_found("Donor"))
}

pub fn list(c: &mut Ctx) -> Res<Reply> {
    c.need(&["donors.view"])?;
    let f = c.filters();
    let (group, availability, verification, eligibility, city, p) = (f.opt_group("bloodGroup"), f.opt_text("availability", 40), f.opt_text("verification", 40), f.opt_text("eligibility", 40), f.opt_text("city", 100), c.paging(&f)?);
    let q = Sql::new("select d.id, d.donor_no, d.full_name, d.phone, d.city, d.country, d.blood_group, d.group_confirmed, d.availability, d.verification_status, d.eligibility_status, d.deferred_until, d.last_donation_at, d.is_demo
        from donors d join donor_organizations l on l.donor_id = d.id and l.organization_id = ? where true", args![c.org()?])
        .when(&group, " and d.blood_group = ?").when(&availability, " and d.availability = ?").when(&verification, " and d.verification_status = ?").when(&eligibility, " and d.eligibility_status = ?")
        .when(&city, " and has(d.city, ?)").when(&p.q, " and (has(d.full_name, ?) or has(d.donor_no, ?) or has(d.phone, ?) or has(d.email, ?))");
    c.list(q, &p, &[("name", "d.full_name"), ("group", "d.blood_group"), ("city", "d.city"), ("last", "d.last_donation_at")], "d.created_at desc, d.id desc")
}
pub fn create(c: &mut Ctx) -> Res<Reply> {
    c.need(&["donors.manage"])?;
    let f = c.form();
    let mut data = profile(&f);
    f.confirm("consentData", "Record the donor’s agreement before saving.");
    let consents = consent_choices(&f);
    f.done()?;
    data["isDemo"] = c.org_row()?.b("isDemo").into();
    let org = c.org()?;
    let donor = create_donor(c.c, data, &consents, Some(c.uid()), Some(org))?;
    let (id, no) = (donor.s("id"), donor.s("donorNo"));
    notify_org(c.c, org, "donors.review", &Message::new("DONOR", "New donor registered", format!("{no} is ready for verification.")).link(format!("/app/donors/{id}")), Some(c.uid()))?;
    c.audit("donor.create", "donor", Some(id), json!({ "donorNo": no }))?;
    created(donor)
}

/* Consent-based search across the platform */
fn consented(kind: &str) -> String { format!("exists (select 1 from donor_consents k where k.donor_id = d.id and k.type = '{kind}' and k.granted)") }
/// First name and initial only.
fn short_name(full: &str) -> String {
    let mut parts = full.split(' ');
    let first = parts.next().unwrap_or("");
    match parts.next().and_then(|p| p.chars().next()) { Some(i) => format!("{first} {i}."), None => first.into() }
}
pub fn search(c: &mut Ctx) -> Res<Reply> {
    c.need(&["donors.search"])?;
    let f = c.filters();
    let rh = f.opt_pick("rh", &["POSITIVE", "NEGATIVE"], "Choose one of the options.").map(|r| if r == "POSITIVE" { "+" } else { "-" }.to_string());
    let (group, country, city, area) = (f.opt_group("bloodGroup"), f.opt_country("country"), f.opt_text("city", 100), f.opt_text("area", 100));
    let (availability, since) = (f.opt_pick("availability", &["AVAILABLE", "UNAVAILABLE"], "Choose one of the options."), f.opt_date("notDonatedSince"));
    let (verified, cleared, p) = (f.opt_flag("verified").unwrap_or(false), f.opt_flag("cleared").unwrap_or(false), c.paging(&f)?);
    let org = c.org()?;
    let q = Sql::new(&format!("select d.id, d.blood_group, d.group_confirmed, d.city, d.country, d.area, d.availability, d.full_name as name, substr(d.last_donation_at, 1, 7) as last_donation_month, d.verification_status = 'VERIFIED' as \"verified?\", d.eligibility_status,
          case when {} then d.phone end as phone, case when {} then d.email end as email,
          exists (select 1 from donor_organizations l where l.donor_id = d.id and l.organization_id = ?) as \"linked?\", exists (select 1 from donor_contact_requests r where r.donor_id = d.id and r.organization_id = ? and r.status = 'PENDING') as \"pendingRequest?\"
        from donors d where {} and d.verification_status <> 'REJECTED'", consented("SHARE_PHONE"), consented("SHARE_EMAIL"), consented("SEARCH_LISTING")), args![org, org])
        .when(&group, " and d.blood_group = ?").when(&rh, " and substr(d.blood_group, -1) = ?").when(&country, " and d.country = ?").when(&city, " and has(d.city, ?)").when(&area, " and has(d.area, ?)").when(&availability, " and d.availability = ?")
        .when(&since, " and (d.last_donation_at is null or d.last_donation_at <= ?)")
        .add(if verified { " and d.verification_status = 'VERIFIED'" } else { "" }, vec![]).add(if cleared { " and d.eligibility_status = 'CLEARED'" } else { "" }, vec![]);
    let (mut rows, total) = c.page(q, &p, &[], "d.availability = 'AVAILABLE' desc, d.last_donation_at asc nulls first, d.id")?;
    for r in &mut rows { let short = short_name(r.s("name")); r.insert("name".into(), short.into()); }
    Ok(Ctx::paged(rows, &p, total))
}
pub fn contact(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["donors.search"])?;
    let f = c.form();
    let message = f.text("message", 500);
    f.done()?;
    let org = c.org()?;
    let donor = one(c.c, &Sql::new(&format!("select * from donors d where d.id = ? and {}", consented("SEARCH_LISTING")), args![id]))?.ok_or_else(|| not_found("Donor"))?;
    if donor.opt("userId").is_none() { return Err(conflict("This donor has no account in the program. Ask the organization that registered them to make contact.")) }
    if exists(c.c, "select 1 from donor_contact_requests where donor_id = ? and organization_id = ? and status = 'PENDING'", args![id, org])? { return Err(conflict("Your organization already has a request waiting for this donor.")) }
    insert(c.c, "donor_contact_requests", json!({ "donorId": id, "organizationId": org, "requestedBy": c.uid(), "message": message }))?;
    notify_donor(c.c, id, &Message::new("DONOR", "An organization would like to contact you", format!("{}: {message}", c.org_row()?.s("name"))).link("/app"))?;
    c.audit("donor.contact_request", "donor", Some(id), Value::Null)?;
    created(Value::Null)
}

/* One donor */
pub fn show(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["donors.view"])?;
    let mut donor = linked(c, id)?;
    let org = c.org()?;
    let screenings = all(c.c, &Sql::new("select s.*, u.full_name as by from donor_screenings s join users u on u.id = s.reviewed_by where s.donor_id = ? and s.organization_id = ? order by s.created_at desc limit 50", args![id, org]))?;
    // Reception sees the decision, not the measurements or notes.
    let screenings: Vec<Row> = if c.can("donors.review") { screenings } else { screenings.iter().map(|s| crate::only(s, &["id", "decision", "createdAt", "deferredUntil", "by"])).collect() };
    let donations = all(c.c, &Sql::new("select id, donation_no, collected_at, volume_ml, blood_group, testing_status from donations where donor_id = ? and organization_id = ? order by collected_at desc limit 100", args![id, org]))?;
    let has_account = donor.opt("userId").is_some();
    donor.insert("hasAccount".into(), has_account.into());
    donor.insert("consents".into(), consents_of(c.c, id)?);
    donor.insert("donations".into(), json!(donations));
    donor.insert("screenings".into(), json!(screenings));
    ok(donor)
}
fn guard_group(donor: &Row, data: &Value) -> Res<()> {
    if donor.b("groupConfirmed") && data["bloodGroup"].as_str() != donor.opt("bloodGroup") { return Err(field("bloodGroup", "This group was confirmed by the laboratory and cannot be edited.")) }
    Ok(())
}
pub fn edit(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["donors.manage"])?;
    let f = c.form();
    let data = profile(&f);
    f.done()?;
    guard_group(&linked(c, id)?, &data)?;
    update(c.c, "donors", "id", id, data)?;
    c.audit("donor.update", "donor", Some(id), Value::Null)?;
    ok(Value::Null)
}
pub fn consents(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["donors.manage"])?;
    let f = c.form();
    let choices = optional_consents(&f);
    f.done()?;
    if linked(c, id)?.opt("userId").is_some() { return Err(conflict("This donor manages privacy choices from their own account.")) }
    set_consents(c.c, id, &choices, Some(c.uid()))?;
    c.audit("donor.consent", "donor", Some(id), choices.into())?;
    ok(Value::Null)
}
pub fn verification(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["donors.manage"])?;
    let f = c.form();
    let status = f.pick("status", &["VERIFIED", "REJECTED", "UNVERIFIED"]);
    f.done()?;
    linked(c, id)?;
    let decided = status != "UNVERIFIED";
    update(c.c, "donors", "id", id, json!({ "verificationStatus": status, "verifiedByOrgId": if decided { Some(c.org()?) } else { None } }))?;
    if decided { notify_donor(c.c, id, &Message::new("DONOR", if status == "VERIFIED" { "Your donor profile is verified" } else { "Your donor profile was not verified" }, format!("{} reviewed your identity details.", c.org_row()?.s("name"))).link("/app"))?; }
    c.audit("donor.verification", "donor", Some(id), json!({ "status": status }))?;
    ok(Value::Null)
}
/// An eligibility decision is always made by a person. Nothing here is calculated automatically.
pub fn screening(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["donors.review"])?;
    let f = c.form();
    let decision = f.pick("decision", &["CLEARED", "DEFERRED"]);
    let until = f.opt_date("deferredUntil").filter(|_| decision == "DEFERRED");
    let notes = f.opt_text("notes", 1000);
    if decision == "DEFERRED" && notes.is_none() { f.err("notes", "Give the reason for the deferral."); }
    let mut data = json!({ "decision": decision, "hemoglobin": f.number("hemoglobin", 1.0, 30.0), "weightKg": f.number("weightKg", 20.0, 400.0), "systolic": f.opt_int("systolic", 50, 300), "diastolic": f.opt_int("diastolic", 20, 200),
        "pulse": f.opt_int("pulse", 20, 250), "temperatureC": f.number("temperatureC", 30.0, 45.0), "deferredUntil": until, "notes": notes });
    f.done()?;
    linked(c, id)?;
    data["donorId"] = id.into();
    data["organizationId"] = c.org()?.into();
    data["reviewedBy"] = c.uid().into();
    insert(c.c, "donor_screenings", data)?;
    update(c.c, "donors", "id", id, json!({ "eligibilityStatus": decision, "deferredUntil": until }))?;
    c.audit("donor.screening", "donor", Some(id), json!({ "decision": decision }))?;
    created(Value::Null)
}

/* The donor's own portal */
fn my_record(c: &Ctx) -> Res<Row> { c.role("DONOR")?; one(c.c, &Sql::new("select * from donors where user_id = ?", args![c.uid()]))?.ok_or_else(|| not_found("Donor profile")) }
pub fn mine(c: &mut Ctx) -> Res<Reply> {
    let mut d = my_record(c)?;
    let id = d.s("id").to_string();
    d.insert("consents".into(), consents_of(c.c, &id)?);
    d.insert("donations".into(), json!(all(c.c, &Sql::new("select d.id, d.donation_no, d.collected_at, d.volume_ml, o.name as organization, o.city from donations d join organizations o on o.id = d.organization_id where d.donor_id = ? order by d.collected_at desc", args![id]))?));
    d.insert("contactRequests".into(), json!(all(c.c, &Sql::new("select r.id, r.message, r.status, r.created_at, o.name as organization, o.city, o.phone from donor_contact_requests r join organizations o on o.id = r.organization_id where r.donor_id = ? order by r.created_at desc limit 30", args![id]))?));
    d.insert("organizations".into(), json!(all(c.c, &Sql::new("select o.id, o.name, o.city from donor_organizations l join organizations o on o.id = l.organization_id where l.donor_id = ?", args![id]))?));
    ok(d)
}
pub fn edit_mine(c: &mut Ctx) -> Res<Reply> {
    let donor = my_record(c)?;
    let f = c.form();
    let mut data = profile(&f);
    f.done()?;
    guard_group(&donor, &data)?;
    // Changed identity details need to be checked again.
    if data["fullName"].as_str() != donor.opt("fullName") || data["dateOfBirth"].as_str() != donor.opt("dateOfBirth") { data["verificationStatus"] = "UNVERIFIED".into(); data["verifiedByOrgId"] = Value::Null; }
    update(c.c, "donors", "id", donor.s("id"), data)?;
    ok(Value::Null)
}
pub fn my_consents(c: &mut Ctx) -> Res<Reply> {
    let donor = my_record(c)?;
    let f = c.form();
    let choices = optional_consents(&f);
    f.done()?;
    set_consents(c.c, donor.s("id"), &choices, Some(c.uid()))?;
    c.audit("donor.consent", "donor", Some(donor.s("id")), choices.into())?;
    ok(Value::Null)
}
fn link(c: &Connection, donor: &str, org: &str) -> Res<usize> { run(c, "insert into donor_organizations (donor_id, organization_id) values (?, ?) on conflict do nothing", args![donor, org]) }
pub fn join(c: &mut Ctx) -> Res<Reply> {
    let donor = my_record(c)?;
    let f = c.form();
    let org = f.uuid("organizationId");
    f.done()?;
    if !exists(c.c, "select 1 from organizations where id = ? and status = 'ACTIVE' and type <> 'LABORATORY'", args![org])? { return Err(bad("Choose an organization from the list.")) }
    link(c.c, donor.s("id"), &org)?;
    notify_org(c.c, &org, "donors.view", &Message::new("DONOR", "A donor joined your organization", format!("{} shared their record with you.", donor.s("donorNo"))).link(format!("/app/donors/{}", donor.s("id"))), None)?;
    created(Value::Null)
}
pub fn respond(c: &mut Ctx, id: &str) -> Res<Reply> {
    let donor = my_record(c)?;
    let f = c.form();
    let accept = f.flag("accept");
    f.done()?;
    let row = one(c.c, &Sql::new("update donor_contact_requests set status = ?, responded_at = ? where id = ? and donor_id = ? and status = 'PENDING' returning *", args![if accept { "ACCEPTED" } else { "DECLINED" }, now(), id, donor.s("id")]))?.ok_or_else(|| not_found("Contact request"))?;
    let org = row.s("organizationId");
    // Accepting is the donor's authorization for this organization to open the record.
    let msg = if accept {
        link(c.c, donor.s("id"), org)?;
        Message::new("DONOR", "A donor accepted your contact request", format!("{} agreed to be contacted. Their details are now in your donor list.", donor.s("donorNo"))).link(format!("/app/donors/{}", donor.s("id")))
    } else { Message::new("DONOR", "A donor declined your contact request", "The donor is not available this time.") };
    notify_org(c.c, org, "donors.search", &msg, None)?;
    c.audit_for("donor.contact_response", "donor", Some(donor.s("id")), json!({ "accept": accept }), Some(org))?;
    ok(Value::Null)
}

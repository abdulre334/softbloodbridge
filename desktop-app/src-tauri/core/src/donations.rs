use crate::db::{all, exists, from_now, insert, next_no, now, one, parse_time, plus, update, Get, Sql};
use crate::error::{bad, conflict, field, not_found, Res};
use crate::notify::{donor as notify_donor, org as notify_org, Message};
use crate::{args, created, ok, Ctx, Reply};
use chrono::{Duration, NaiveDate};
use serde_json::{json, Value};

/// Hours a "cleared" screening stays valid for collection.
const SCREENING_VALID_HOURS: i64 = 24;

pub fn list(c: &mut Ctx) -> Res<Reply> {
    c.need(&["donations.record", "inventory.view"])?;
    let f = c.filters();
    let (group, testing, from, to, p) = (f.opt_group("bloodGroup"), f.opt_text("testing", 40), f.opt_date("from"), f.opt_date("to").map(|d| format!("{d}T23:59:59.999Z")), c.paging(&f)?);
    let names = c.can("donors.view");
    let q = Sql::new(&format!("select d.id, d.donation_no, d.collected_at, d.blood_group, d.volume_ml, d.testing_status, {} n.donor_no, d.external_source, u.full_name as collected_by, (select count(*) from blood_units b where b.donation_id = d.id and b.status <> 'PROCESSED') as units
        from donations d left join donors n on n.id = d.donor_id left join users u on u.id = d.collected_by where d.organization_id = ?", if names { "d.donor_id, n.full_name as donor_name," } else { "null as donorId, null as donorName," }), args![c.org()?])
        .when(&group, " and d.blood_group = ?").when(&testing, " and d.testing_status = ?").when(&from, " and d.collected_at >= ?").when(&to, " and d.collected_at <= ?")
        .when(&p.q, if names { " and (has(d.donation_no, ?) or has(n.donor_no, ?) or has(n.full_name, ?))" } else { " and (has(d.donation_no, ?) or has(n.donor_no, ?))" });
    c.list(q, &p, &[("number", "d.donation_no"), ("group", "d.blood_group"), ("collected", "d.collected_at"), ("volume", "d.volume_ml"), ("tests", "d.testing_status")], "d.collected_at desc, d.id desc")
}
pub fn show(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["donations.record", "inventory.view"])?;
    let mut row = one(c.c, &Sql::new("select * from donations where id = ? and organization_id = ?", args![id, c.org()?]))?.ok_or_else(|| not_found("Donation"))?;
    row.insert("units".into(), json!(all(c.c, &Sql::new("select * from blood_units where donation_id = ? order by unit_no", args![id]))?));
    ok(row)
}

pub fn create(c: &mut Ctx) -> Res<Reply> {
    c.need(&["donations.record"])?;
    let org = c.org()?;
    let f = c.form();
    let (donor_id, source, group, component) = (f.opt_uuid("donorId"), f.opt_text("externalSource", 200), f.group("bloodGroup"), f.component("component"));
    let (volume, at, storage, lab, notes) = (f.int("volumeMl", 50, 1000), f.time("collectedAt"), f.opt_text("storageLocation", 120), f.opt_uuid("labOrganizationId"), f.opt_text("notes", 500));
    if at > from_now(Duration::minutes(1)) { f.err("collectedAt", "The collection time cannot be in the future."); }
    f.done()?;
    if donor_id.is_some() == source.is_some() { return Err(bad("Choose a donor, or describe the external source.")) }

    let settings = c.org_settings(org)?;
    let mut demo = c.org_row()?.b("isDemo");
    let mut screening_id = None;
    if let Some(d) = &donor_id {
        let donor = one(c.c, &Sql::new("select d.* from donors d join donor_organizations l on l.donor_id = d.id and l.organization_id = ? where d.id = ?", args![org, d]))?.ok_or_else(|| not_found("Donor"))?;
        demo = donor.b("isDemo");
        let s = one(c.c, &Sql::new("select * from donor_screenings where donor_id = ? and organization_id = ? order by created_at desc, rowid desc limit 1", args![d, org]))?;
        let fresh = s.as_ref().filter(|s| s.s("decision") == "CLEARED").and_then(|s| Some((parse_time(&at)? - parse_time(s.s("createdAt"))?).num_seconds().abs() <= SCREENING_VALID_HOURS * 3600)).unwrap_or(false);
        if !fresh { return Err(conflict("Record a cleared screening for this donor first. It must be from the same 24 hours as the collection.")) }
        screening_id = s.map(|s| s.s("id").to_string());
        let days = settings.i("donationIntervalDays");
        if let Some(last) = donor.opt("lastDonationAt") {
            let since = NaiveDate::parse_from_str(&at[..10], "%Y-%m-%d").ok().zip(NaiveDate::parse_from_str(last, "%Y-%m-%d").ok()).map_or(i64::MAX, |(a, b)| (a - b).num_days());
            if since < days { return Err(conflict(format!("This donor gave blood on {last}. Your organization requires {days} days between donations."))) }
        }
        if donor.b("groupConfirmed") && donor.s("bloodGroup") != group { return Err(field("bloodGroup", format!("This donor is laboratory-confirmed as {}.", donor.s("bloodGroup")))) }
        update(c.c, "donors", "id", d, json!({ "lastDonationAt": at[..10], "bloodGroup": group, "eligibilityStatus": "NOT_REVIEWED" }))?;
    }
    if let Some(l) = &lab { if !exists(c.c, "select 1 from organizations where id = ? and type = 'LABORATORY' and status = 'ACTIVE'", args![l])? { return Err(bad("Choose a laboratory from the list.")) } }
    let expires = plus(&at, Duration::days(settings.v("shelfLifeDays")[&component].as_i64().unwrap_or(1)));
    if expires <= now() { return Err(field("collectedAt", "A unit collected on this date has already expired.")) }

    let mut donation = insert(c.c, "donations", json!({ "donationNo": next_no(c.c, "C", "donation")?, "organizationId": org, "donorId": donor_id, "externalSource": source, "screeningId": screening_id, "bloodGroup": group, "collectedAt": at, "volumeMl": volume,
        "labOrganizationId": lab, "collectedBy": c.uid(), "notes": notes, "isDemo": demo }))?;
    let (did, no) = (donation.s("id").to_string(), donation.s("donationNo").to_string());
    let unit = insert(c.c, "blood_units", json!({ "unitNo": next_no(c.c, "U", "unit")?, "donationId": did, "originOrganizationId": org, "organizationId": org, "bloodGroup": group, "component": component, "volumeMl": volume, "collectedAt": at, "expiresAt": expires, "storageLocation": storage, "isDemo": demo }))?;
    insert(c.c, "inventory_transactions", json!({ "unitId": unit.s("id"), "organizationId": org, "type": "COLLECTED", "toStatus": "QUARANTINED", "reason": source.map(|s| format!("Registered from {s}")), "performedBy": c.uid() }))?;
    let tester = lab.as_deref().unwrap_or(org);
    for t in settings.v("requiredTests").as_array().into_iter().flatten() { insert(c.c, "lab_tests", json!({ "donationId": did, "organizationId": tester, "testType": t }))?; }
    notify_org(c.c, tester, "lab.record", &Message::new("INVENTORY", "New sample to test", format!("{no} is waiting for laboratory results.")).link(format!("/app/lab/{did}")), None)?;
    if let Some(d) = &donor_id { notify_donor(c.c, d, &Message::new("DONOR", "Thank you for your donation", format!("Your donation {no} was recorded by {}.", c.org_row()?.s("name"))).link("/app"))?; }
    c.audit("donation.create", "donation", Some(&did), json!({ "donationNo": no }))?;
    donation.insert("unit".into(), Value::Object(unit));
    created(donation)
}

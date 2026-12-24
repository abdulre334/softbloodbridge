use crate::db::{all, count, from_now, iso, now, one, today, Get, Row, Sql};
use crate::domain::{label, low};
use crate::error::{forbidden, not_found, Res};
use crate::export::{csv, pdf, Column, Table};
use crate::inventory::stock;
use crate::platform::system as system_settings;
use crate::requests::{visible, OPEN};
use crate::{args, ok, Ctx, Reply};
use chrono::{Datelike, Duration, NaiveDate, TimeZone, Utc};
use rusqlite::Connection;
use serde_json::{json, Value};

struct Filters { org: Option<String>, from: String, to: String, hospital: Option<String>, group: Option<String>, component: Option<String>, tz: String }
type Build = fn(&Filters) -> Sql;
pub struct Report { key: &'static str, title: &'static str, description: &'static str, columns: &'static [Column], platform: bool, dated: bool, build: Build }

const fn col(key: &'static str, label: &'static str) -> Column { Column { key, label, width: 1.0 } }
const fn wide(key: &'static str, label: &'static str, width: f64) -> Column { Column { key, label, width } }

fn donations(f: &Filters, q: Sql) -> Sql {
    q.when(&f.org, " and d.organization_id = ?").add(" and d.collected_at >= ? and d.collected_at < ?", args![f.from, f.to]).when(&f.group, " and d.blood_group = ?")
        .when(&f.component, " and exists (select 1 from blood_units x where x.donation_id = d.id and x.component = ?)")
}
fn units(f: &Filters, q: Sql) -> Sql { q.when(&f.org, " and u.organization_id = ?").when(&f.group, " and u.blood_group = ?").when(&f.component, " and u.component = ?") }
fn requests(f: &Filters, q: Sql) -> Sql {
    q.when(&f.org, " and (r.requester_org_id = ? or r.fulfiller_org_id = ?)").add(" and r.created_at >= ? and r.created_at < ?", args![f.from, f.to])
        .when(&f.hospital, " and r.requester_org_id = ?").when(&f.group, " and i.blood_group = ?").when(&f.component, " and i.component = ?")
}
fn sent(f: &Filters, q: Sql) -> Sql {
    q.add(" and t.dispatched_at >= ? and t.dispatched_at < ?", args![f.from, f.to]).when(&f.org, " and (t.from_org_id = ? or t.to_org_id = ?)").when(&f.hospital, " and t.to_org_id = ?").when(&f.group, " and u.blood_group = ?").when(&f.component, " and u.component = ?")
}
fn donations_by(f: &Filters, period: &str) -> Sql {
    donations(f, Sql::new("select local(d.collected_at, ?, ?) as period, count(*) as donations, count(distinct d.donor_id) as donors, sum(d.volume_ml) as volumeMl, count(*) filter (where d.testing_status = 'PASSED') as passed, count(*) filter (where d.testing_status = 'FAILED') as failed from donations d where true", args![f.tz, period])).add(" group by 1 order by 1", vec![])
}
fn removed(f: &Filters, kind: &str) -> Sql {
    Sql::new("select u.unit_no as unitNo, u.blood_group as bloodGroup, u.component, u.volume_ml as volumeMl, local(t.created_at, ?, 'day') as date, coalesce(t.reason, '') as reason from inventory_transactions t join blood_units u on u.id = t.unit_id where t.type = ? and t.created_at >= ? and t.created_at < ?", args![f.tz, kind, f.from, f.to])
        .when(&f.org, " and t.organization_id = ?").when(&f.group, " and u.blood_group = ?").when(&f.component, " and u.component = ?").add(" order by t.created_at desc limit 5000", vec![])
}
fn request_list(f: &Filters, only: &str) -> Sql {
    requests(f, Sql::new(&format!("select r.request_no as requestNo, r.hospital_name as hospital, r.city, r.priority, r.status, i.blood_group as bloodGroup, i.component, i.quantity, i.fulfilled_quantity as fulfilled, local(r.created_at, ?, 'minute') as created, local(r.required_by, ?, 'minute') as requiredBy
        from blood_requests r join request_items i on i.request_id = r.id where {only}"), args![f.tz, f.tz])).add(" order by r.created_at desc limit 5000", vec![])
}
fn groups(f: &Filters) -> Sql {
    let part = |status: &str, live: &str| units(f, Sql::new(&format!("(select count(*) from blood_units u where u.blood_group = g.code and u.status = '{status}'{live}"), vec![]));
    let live = " and u.expires_at > now()";
    donations(f, Sql::new("select g.code as bloodGroup, (select count(*) from donations d where d.blood_group = g.code", vec![])).add(") as donations, ", vec![])
        .join(part("AVAILABLE", live)).add(") as available, ", vec![]).join(part("RESERVED", live)).add(") as reserved, ", vec![]).join(part("ISSUED", "")).add(") as issued from blood_groups g where true", vec![])
        .when(&f.group, " and g.code = ?").add(" order by g.abo, g.rh", vec![])
}
fn inventory(f: &Filters) -> Sql {
    units(f, Sql::new("select u.blood_group as bloodGroup, u.component, count(*) filter (where u.status = 'AVAILABLE') as available, count(*) filter (where u.status = 'RESERVED') as reserved, count(*) filter (where u.status = 'QUARANTINED') as quarantined, count(*) filter (where u.status = 'IN_TRANSIT') as inTransit,
        count(*) filter (where u.status = 'AVAILABLE' and u.expires_at < ?) as expiring, local(min(u.expires_at) filter (where u.status = 'AVAILABLE'), ?, 'day') as nextExpiry from blood_units u where u.expires_at > now() and u.status in ('AVAILABLE','RESERVED','QUARANTINED','IN_TRANSIT')", args![from_now(Duration::days(7)), f.tz])).add(" group by 1, 2 order by 1, 2", vec![])
}
const MOVED: &str = "from transfers t join organizations a on a.id = t.from_org_id join organizations b on b.id = t.to_org_id join transfer_items i on i.transfer_id = t.id join blood_units u on u.id = i.unit_id where";
fn distribution(f: &Filters) -> Sql {
    sent(f, Sql::new(&format!("select t.transfer_no as transferNo, a.name as \"from\", b.name as \"to\", t.status, local(t.dispatched_at, ?, 'minute') as dispatched, local(t.received_at, ?, 'minute') as received, count(*) as units, count(*) filter (where i.accepted) as accepted {MOVED} true"), args![f.tz, f.tz])).add(" group by t.id order by t.dispatched_at desc limit 5000", vec![])
}
fn hospitals(f: &Filters) -> Sql {
    requests(f, Sql::new(&format!("select r.hospital_name as hospital, count(distinct r.id) as requests, count(distinct r.id) filter (where r.priority = 'EMERGENCY') as emergencies, sum(i.quantity) as unitsRequested, sum(i.fulfilled_quantity) as unitsDelivered, count(distinct r.id) filter (where {OPEN}) as open from blood_requests r join request_items i on i.request_id = r.id where true"), vec![])).add(" group by 1 order by 2 desc, 1", vec![])
}
fn banks(f: &Filters) -> Sql {
    sent(f, Sql::new(&format!("select a.name as supplier, count(distinct t.id) as transfers, count(*) as unitsSent, count(*) filter (where i.accepted) as unitsAccepted, count(distinct t.to_org_id) as recipients {MOVED} t.status <> 'CANCELLED'"), vec![])).add(" group by a.id order by 3 desc", vec![])
}
fn donor_activity(f: &Filters) -> Sql {
    donations(f, Sql::new("select o.donor_no as donorNo, o.blood_group as bloodGroup, o.city, count(*) as donations, sum(d.volume_ml) as volumeMl, local(max(d.collected_at), ?, 'day') as last from donations d join donors o on o.id = d.donor_id where true", args![f.tz])).add(" group by o.id order by 4 desc, 6 desc limit 5000", vec![])
}

const PER_PERIOD: &[Column] = &[col("period", "Period"), col("donations", "Donations"), col("donors", "Donors"), col("volumeMl", "Volume (mL)"), col("passed", "Tests passed"), col("failed", "Tests failed")];
const REMOVED: &[Column] = &[col("unitNo", "Unit"), wide("bloodGroup", "Group", 0.6), col("component", "Component"), wide("volumeMl", "Volume (mL)", 0.8), col("date", "Date"), wide("reason", "Reason", 2.4)];
const REQUESTS: &[Column] = &[col("requestNo", "Request"), wide("hospital", "Hospital", 1.6), col("city", "City"), col("priority", "Priority"), wide("status", "Status", 1.2), wide("bloodGroup", "Group", 0.6), col("component", "Component"), wide("quantity", "Needed", 0.7), wide("fulfilled", "Delivered", 0.8), wide("created", "Created", 1.3), wide("requiredBy", "Required by", 1.3)];

/// Each report is one read-only query. `platform` means it is aggregated enough for system-wide use.
pub static REPORTS: [Report; 12] = [
    Report { key: "monthly-donations", title: "Monthly donations", description: "Collections, donors and test outcomes per month.", columns: PER_PERIOD, platform: true, dated: true, build: |f| donations_by(f, "month") },
    Report { key: "yearly-donations", title: "Yearly donations", description: "Collections, donors and test outcomes per year.", columns: PER_PERIOD, platform: true, dated: true, build: |f| donations_by(f, "year") },
    Report { key: "blood-groups", title: "Blood group statistics", description: "Donations and current stock for each blood group.", platform: true, dated: true, build: groups,
        columns: &[col("bloodGroup", "Blood group"), col("donations", "Donations in period"), col("available", "Available now"), col("reserved", "Reserved now"), col("issued", "Issued in total")] },
    Report { key: "inventory", title: "Inventory", description: "Current stock by group, component and status.", platform: true, dated: false, build: inventory,
        columns: &[col("bloodGroup", "Group"), wide("component", "Component", 1.4), col("available", "Available"), col("reserved", "Reserved"), col("quarantined", "Quarantined"), col("inTransit", "In transit"), col("expiring", "Expiring in 7 days"), col("nextExpiry", "Next expiry")] },
    Report { key: "distribution", title: "Blood distribution", description: "Units dispatched between organizations.", platform: true, dated: true, build: distribution,
        columns: &[col("transferNo", "Transfer"), wide("from", "From", 1.7), wide("to", "To", 1.7), col("status", "Status"), wide("dispatched", "Dispatched", 1.2), wide("received", "Received", 1.2), wide("units", "Units", 0.6), wide("accepted", "Accepted", 0.7)] },
    Report { key: "hospital-activity", title: "Hospital activity", description: "Requests and delivered units per hospital.", platform: true, dated: true, build: hospitals,
        columns: &[wide("hospital", "Hospital", 2.0), col("requests", "Requests"), col("emergencies", "Emergencies"), col("unitsRequested", "Units requested"), col("unitsDelivered", "Units delivered"), col("open", "Open requests")] },
    Report { key: "blood-bank-activity", title: "Blood bank activity", description: "Transfers and units sent by each supplier.", platform: true, dated: true, build: banks,
        columns: &[wide("supplier", "Supplier", 2.0), col("transfers", "Transfers"), col("unitsSent", "Units sent"), col("unitsAccepted", "Units accepted"), col("recipients", "Recipients")] },
    Report { key: "donor-activity", title: "Donor activity", description: "Donations per donor. Uses donor numbers, not names.", platform: false, dated: true, build: donor_activity,
        columns: &[col("donorNo", "Donor"), col("bloodGroup", "Group"), col("city", "City"), col("donations", "Donations"), col("volumeMl", "Volume (mL)"), col("last", "Last donation")] },
    Report { key: "expired-units", title: "Expired units", description: "Units that passed their expiry date in stock.", columns: REMOVED, platform: false, dated: true, build: |f| removed(f, "EXPIRED") },
    Report { key: "discarded-units", title: "Discarded units", description: "Units removed from stock, with the reason.", columns: REMOVED, platform: false, dated: true, build: |f| removed(f, "DISCARDED") },
    Report { key: "pending-requests", title: "Pending requests", description: "Requests that are not closed yet.", columns: REQUESTS, platform: false, dated: true, build: |f| request_list(f, OPEN) },
    Report { key: "emergency-requests", title: "Emergency requests", description: "Every emergency request in the period.", columns: REQUESTS, platform: false, dated: true, build: |f| request_list(f, "r.priority = 'EMERGENCY'") },
];
fn columns(r: &Report) -> Value { r.columns.iter().map(|c| json!({ "key": c.key, "label": c.label })).collect() }

pub fn index(c: &mut Ctx) -> Res<Reply> {
    c.need(&["reports.view", "platform.stats"])?;
    let platform = c.org().is_err();
    ok(REPORTS.iter().filter(|r| !platform || r.platform).map(|r| json!({ "key": r.key, "title": r.title, "description": r.description, "columns": columns(r), "dated": r.dated })).collect::<Value>())
}
/// The dates the person picked mean whole days in their own time zone.
fn midnight(day: &str, plus: i64, tz: &str) -> String {
    let zone: chrono_tz::Tz = tz.parse().unwrap_or(chrono_tz::UTC);
    let d = NaiveDate::parse_from_str(day, "%Y-%m-%d").unwrap_or_default() + Duration::days(plus);
    let t = d.and_hms_opt(0, 0, 0).unwrap_or_default();
    zone.from_local_datetime(&t).earliest().map(|t| iso(t.with_timezone(&Utc))).unwrap_or_else(|| iso(Utc.from_utc_datetime(&t)))
}
pub fn show(c: &mut Ctx, key: &str) -> Res<Reply> {
    c.need(&["reports.view", "platform.stats"])?;
    let r = REPORTS.iter().find(|r| r.key == key).ok_or_else(|| not_found("Report"))?;
    let org = c.org_row().ok().cloned();
    if org.is_none() && !r.platform { return Err(forbidden("This report contains organization records, so only that organization can open it.")) }
    let f = c.filters();
    let (from, to, hospital, group, component) = (f.opt_date("from"), f.opt_date("to"), f.opt_uuid("hospitalId"), f.opt_group("bloodGroup"), f.opt_component("component"));
    let format = f.opt_pick("format", &["json", "csv", "pdf"], "Choose one of the options.").unwrap_or_else(|| "json".into());
    f.done()?;
    let tz = match &org { Some(o) => c.org_settings(o.s("id"))?.s("timezone").to_string(), None => system_settings(c.c)?.s("defaultTimezone").to_string() };
    let day = today();
    let from_day = from.unwrap_or_else(|| format!("{}-{}-01", Utc::now().year() - 1, &day[5..7]));
    let end = midnight(to.as_deref().unwrap_or(&day), if to.is_some() { 1 } else { 2 }, &tz);
    let to_day = to.unwrap_or_else(|| day.clone());
    let q = (r.build)(&Filters { org: org.as_ref().map(|o| o.s("id").into()), from: midnight(&from_day, 0, &tz), to: end, hospital, group: group.clone(), component: component.clone(), tz });
    let mut rows = all(c.c, &q)?;
    if format == "json" { return ok(json!({ "title": r.title, "columns": columns(r), "rows": rows, "from": from_day, "to": to_day })) }
    for row in &mut rows { for k in ["component", "status", "priority"] { if let Some(v) = row.opt(k).map(label) { row.insert(k.into(), v.into()); } } }
    let when = if r.dated { format!("{from_day} to {to_day}") } else { format!("As of {day}") };
    let subtitle = [Some(when), group, component.map(|k| label(&k))].into_iter().flatten().collect::<Vec<_>>().join(", ");
    let table = Table { title: r.title, subtitle: &subtitle, columns: r.columns, rows: &rows };
    let owner = org.as_ref().map_or("All organizations", |o| o.s("name"));
    c.audit("report.export", "report", Some(key), json!({ "format": format }))?;
    let (mime, data) = if format == "csv" { ("text/csv", csv(&table)) } else { ("application/pdf", pdf(&table, owner)) };
    Ok(Reply::File { mime: mime.into(), name: format!("softbloodbridge-{key}-{day}.{format}"), data })
}

/* Dashboards */
fn last_months(c: &Connection, org: Option<&str>, tz: &str) -> Res<Value> {
    let start = Utc::now() - Duration::days(400);
    let q = Sql::new("select local(d.collected_at, ?, 'month') as month, count(*) as donations from donations d where d.collected_at > ?", args![tz, iso(start)]).when(&org, " and d.organization_id = ?").add(" group by 1", vec![]);
    let rows = all(c, &q)?;
    let zone: chrono_tz::Tz = tz.parse().unwrap_or(chrono_tz::UTC);
    let here = Utc::now().with_timezone(&zone);
    let last = here.year() as i64 * 12 + here.month0() as i64;
    Ok((last - 11..=last).map(|m| { let key = format!("{:04}-{:02}", m / 12, m % 12 + 1); let n = rows.iter().find(|r| r.s("month") == key).map_or(0, |r| r.i("donations")); json!({ "month": key, "donations": n }) }).collect())
}
/// What this person can act on right now. Each row links to the list that contains exactly those records.
fn tasks(c: &Ctx, org: &str) -> Res<Value> {
    let me = c.uid();
    let bank = c.org_row()?.s("type") == "BLOOD_BANK";
    let n = |sql: &str, a| count(c.c, &Sql::new(sql, a));
    type Work<'a> = (&'a str, &'a str, &'a str, bool, &'a str, Vec<rusqlite::types::Value>);
    let rows: Vec<Work> = vec![
        ("requests.review", "verifyRequests", "/app/requests", true, "select count(*) from blood_requests r where r.status = 'PENDING' and r.verification_status = 'UNVERIFIED' and (r.requester_org_id = ? or (r.requester_org_id is null and r.fulfiller_org_id = ?))", args![org, org]),
        ("requests.review", "review", "/app/requests", true, "select count(*) from blood_requests r where r.fulfiller_org_id = ? and r.verification_status = 'VERIFIED' and r.status in ('PENDING','UNDER_REVIEW')", args![org]),
        ("requests.review", "open", "/app/requests", false, "select count(*) from blood_requests r where ? and r.fulfiller_org_id is null and r.verification_status = 'VERIFIED' and r.status = 'PENDING' and r.requester_org_id <> ?", args![bank, org]),
        ("requests.allocate", "supply", "/app/requests", false, "select count(*) from blood_requests r where r.fulfiller_org_id = ? and r.status in ('APPROVED','PARTIALLY_FULFILLED')", args![org]),
        ("transfers.manage", "receive", "/app/transfers?direction=incoming&status=DISPATCHED", true, "select count(*) from transfers t where t.to_org_id = ? and t.status = 'DISPATCHED'", args![org]),
        ("inventory.issue", "issue", "/app/requests", false, "select count(*) from reservations v join blood_requests r on r.id = v.request_id join blood_units u on u.id = v.unit_id where v.organization_id = ? and v.status = 'ACTIVE' and u.status = 'RESERVED' and coalesce(r.requester_org_id, ?) = ?", args![org, org, org]),
        ("lab.verify", "verifyResults", "/app/lab", false, "select count(distinct t.donation_id) from lab_tests t join organization_settings s on s.organization_id = t.organization_id where t.organization_id = ? and not t.superseded and t.status = 'RESULTED' and (t.performed_by <> ? or not s.require_second_verifier)", args![org, me]),
        ("lab.record", "enterResults", "/app/lab", false, "select count(distinct t.donation_id) from lab_tests t where t.organization_id = ? and not t.superseded and t.status = 'ASSIGNED'", args![org]),
        ("inventory.release", "release", "/app/inventory?view=units&status=QUARANTINED&testing=PASSED", false, "select count(*) from blood_units u join donations d on d.id = u.donation_id where u.organization_id = ? and u.status = 'QUARANTINED' and d.testing_status = 'PASSED' and u.expires_at > now()", args![org]),
        ("donors.manage", "verifyDonors", "/app/donors?verification=UNVERIFIED", false, "select count(*) from donors d join donor_organizations l on l.donor_id = d.id where l.organization_id = ? and d.verification_status = 'UNVERIFIED'", args![org]),
        ("inventory.manage", "dispose", "/app/inventory?view=units&status=EXPIRED", false, "select count(*) from blood_units u where u.organization_id = ? and u.status = 'EXPIRED'", args![org]),
    ];
    let mut out = Vec::new();
    for (permission, key, to, urgent, sql, a) in rows { if c.can(permission) { let k = n(sql, a)?; if k > 0 { out.push(json!({ "key": key, "count": k, "to": to, "urgent": urgent })); } } }
    Ok(out.into())
}
pub fn dashboard(c: &mut Ctx) -> Res<Reply> {
    c.need(&["requests.view", "inventory.view", "donors.view", "lab.view", "org.profile"])?;
    let org = c.org()?;
    let s = c.org_settings(org)?;
    let (stock_ok, requests_ok, donors_ok) = (c.can("inventory.view"), c.can("requests.view"), c.can("donors.view"));
    let rows = |yes: bool, q: Sql| -> Res<Value> { if yes { Ok(json!(all(c.c, &q)?)) } else { Ok(Value::Null) } };
    let number = |yes: bool, q: Sql| -> Res<Value> { if yes { Ok(count(c.c, &q)?.into()) } else { Ok(Value::Null) } };
    let seen = |start: &str| -> Res<Sql> { Ok(Sql::new(start, vec![]).join(visible(c)?).add(&format!(" and {OPEN}"), vec![])) };
    ok(json!({
        "tasks": tasks(c, org)?,
        "stock": if stock_ok { stock(c.c, org)? } else { Value::Null },
        "expiring": rows(stock_ok, Sql::new("select id, unit_no, blood_group, component, expires_at, storage_location from blood_units where organization_id = ? and status = 'AVAILABLE' and expires_at > ? and expires_at < ? order by expires_at limit 6", args![org, now(), from_now(Duration::days(s.i("expiryWarningDays")))]))?,
        "donors": number(donors_ok, Sql::new("select count(*) from donor_organizations where organization_id = ?", args![org]))?,
        "donations": number(donors_ok || stock_ok, Sql::new("select count(*) from donations where organization_id = ? and collected_at > ?", args![org, from_now(-Duration::days(30))]))?,
        "pending": number(requests_ok, if requests_ok { seen("select count(*) from blood_requests r where ")? } else { Sql::new("", vec![]) })?,
        "emergencies": number(requests_ok, if requests_ok { seen("select count(*) from blood_requests r where r.priority = 'EMERGENCY' and ")? } else { Sql::new("", vec![]) })?,
        "awaitingLab": number(c.can("lab.view"), Sql::new("select count(*) from donations where coalesce(lab_organization_id, organization_id) = ? and testing_status in ('PENDING','IN_PROGRESS')", args![org]))?,
        "trend": if stock_ok { last_months(c.c, Some(org), s.s("timezone"))? } else { Value::Null },
        "recentDonations": rows(stock_ok, Sql::new("select id, donation_no, blood_group, volume_ml, collected_at, testing_status from donations where organization_id = ? order by collected_at desc limit 5", args![org]))?,
        "recentRequests": rows(requests_ok, if requests_ok { seen("select r.id, r.request_no, r.hospital_name, r.priority, r.status, r.required_by from blood_requests r where ")?.add(" order by case r.priority when 'EMERGENCY' then 0 when 'URGENT' then 1 else 2 end, r.required_by limit 6", vec![]) } else { Sql::new("", vec![]) })?,
        "activity": rows(stock_ok, Sql::new("select t.id, t.type, u.unit_no, u.id as unit_id, u.blood_group, s.full_name as by, t.created_at from inventory_transactions t join blood_units u on u.id = t.unit_id left join users s on s.id = t.performed_by where t.organization_id = ? order by t.id desc limit 8", args![org]))?,
        "inTransit": number(c.can("transfers.view"), Sql::new("select count(*) from transfers where to_org_id = ? and status = 'DISPATCHED'", args![org]))?,
    }))
}
/// System-wide numbers only. The platform administrator never sees donor, patient or laboratory records here.
pub fn system(c: &mut Ctx) -> Res<Reply> {
    c.need(&["platform.stats"])?;
    let totals = one(c.c, &Sql::new(&format!("select (select count(*) from donors) as donors, (select count(*) from organizations where type = 'HOSPITAL' and status = 'ACTIVE') as hospitals, (select count(*) from organizations where type = 'BLOOD_BANK' and status = 'ACTIVE') as bloodBanks,
        (select count(*) from organizations where status = 'PENDING') as pendingOrganizations, (select count(*) from users) as users, (select count(*) from blood_units where status = 'AVAILABLE' and expires_at > now()) as availableUnits,
        (select count(*) from blood_requests r where {OPEN}) as openRequests, (select count(*) from blood_requests r where {OPEN} and r.priority = 'EMERGENCY') as emergencies, (select count(*) from donations where collected_at > ?) as donations, (select count(*) from contact_messages where handled_at is null) as messages"), args![from_now(-Duration::days(30))]))?;
    let groups = all(c.c, &Sql::new("select g.code as bloodGroup, count(u.id) as available from blood_groups g left join blood_units u on u.blood_group = g.code and u.status = 'AVAILABLE' and u.expires_at > now() group by g.code", vec![]))?;
    let recent = all(c.c, &Sql::new("select id, name, type, status, city, country, created_at from organizations order by status = 'PENDING' desc, created_at desc limit 6", vec![]))?;
    ok(json!({ "totals": totals, "groups": groups, "trend": last_months(c.c, None, "UTC")?, "recentOrganizations": recent }))
}

/// One box for every record number and name the caller may open. Also what a barcode scanner types into.
pub fn search(c: &mut Ctx) -> Res<Reply> {
    c.need(&["inventory.view", "requests.view", "donors.view", "lab.view", "patients.view", "transfers.view"])?;
    let f = c.filters();
    let q = f.text("q", 60);
    if q.chars().count() < 2 { f.err("q", "Type at least 2 characters."); }
    f.done()?;
    let org = c.org()?;
    let mut hits: Vec<Value> = Vec::new();
    let mut add = |permission: &str, kind: &str, q: Sql, show: &dyn Fn(&Row) -> (String, String, String)| -> Res<()> {
        if c.can(permission) { for r in all(c.c, &q)? { let (title, detail, to) = show(&r); hits.push(json!({ "kind": kind, "id": r.s("id"), "title": title, "detail": detail, "to": to })); } }
        Ok(())
    };
    add("inventory.view", "Unit", Sql::new("select * from blood_units where (organization_id = ? or origin_organization_id = ?) and has(unit_no, ?) order by unit_no limit 5", args![org, org, q]), &|r| (r.s("unitNo").into(), format!("{} {}, {}", r.s("bloodGroup"), label(r.s("component")), low(r.s("status"))), format!("/app/inventory/{}", r.s("id"))))?;
    add("requests.view", "Request", Sql::new("select r.* from blood_requests r where ", vec![]).join(visible(c)?).add(" and (has(r.request_no, ?) or has(r.hospital_name, ?)) order by r.created_at desc limit 5", args![q, q]), &|r| (r.s("requestNo").into(), format!("{}, {}", r.s("hospitalName"), low(r.s("status"))), format!("/app/requests/{}", r.s("id"))))?;
    add("lab.view", "Sample", Sql::new("select * from donations where (organization_id = ? or lab_organization_id = ?) and has(donation_no, ?) order by donation_no limit 5", args![org, org, q]), &|r| (r.s("donationNo").into(), format!("{}, {}", r.s("bloodGroup"), low(r.s("testingStatus"))), format!("/app/lab/{}", r.s("id"))))?;
    add("donors.view", "Donor", Sql::new("select d.* from donors d join donor_organizations l on l.donor_id = d.id and l.organization_id = ? where has(d.full_name, ?) or has(d.donor_no, ?) or has(d.phone, ?) order by d.full_name limit 5", args![org, q, q, q]), &|r| (r.s("fullName").into(), [r.opt("donorNo"), r.opt("bloodGroup")].into_iter().flatten().collect::<Vec<_>>().join(", "), format!("/app/donors/{}", r.s("id"))))?;
    add("patients.view", "Patient", Sql::new("select * from patients where organization_id = ? and (has(full_name, ?) or has(reference, ?)) order by full_name limit 5", args![org, q, q]), &|r| (r.s("fullName").into(), r.s("reference").into(), format!("/app/patients?open={}", r.s("id"))))?;
    add("transfers.view", "Transfer", Sql::new("select * from transfers where (from_org_id = ? or to_org_id = ?) and has(transfer_no, ?) order by dispatched_at desc limit 5", args![org, org, q]), &|r| (r.s("transferNo").into(), label(r.s("status")), format!("/app/transfers/{}", r.s("id"))))?;
    ok(hits)
}

//! Fictional demo data. Every person, organization and record here is invented: emails use the reserved .example domain
//! and phone numbers use the reserved 555-01xx range. Demo data lives in its own database file, never next to real records.
use crate::auth::{create_donor, hash};
use crate::db::{iso, next_no, run, update, Get, Row};
use crate::domain::{admin_role, BLOOD_GROUPS, SHELF_LIFE};
use crate::error::{conflict, Res};
use crate::organizations::create as create_org;
use crate::{args, App};
use chrono::{DateTime, Duration, Utc};
use rusqlite::Connection;
use serde_json::{json, Map, Value};
use std::collections::HashMap;

pub const PASSWORD: &str = "DemoBlood2026";
pub const DOMAIN: &str = "demo.softbloodbridge.example";

/// Small seeded generator, so every install gets the same demo.
struct Rng(u32);
impl Rng {
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b_79f5);
        let s = self.0;
        let mut t = (s ^ (s >> 15)).wrapping_mul(1 | s);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }
    fn pick<'a, T>(&mut self, list: &'a [T]) -> &'a T { &list[(self.next() * list.len() as f64) as usize] }
    fn between(&mut self, a: i64, b: i64) -> i64 { a + (self.next() * (b - a + 1) as f64) as i64 }
    fn phone(&mut self) -> String { format!("+1 202 555 01{:02}", self.between(0, 99)) }
    /// Rough population mix, so rare groups look rare.
    fn group(&mut self) -> &'static str {
        let mut roll = self.next() * 100.0;
        for (g, w) in [("O+", 30.0), ("B+", 26.0), ("A+", 21.0), ("AB+", 8.0), ("O-", 5.0), ("A-", 4.0), ("B-", 4.0), ("AB-", 2.0)] { roll -= w; if roll < 0.0 { return g } }
        "O+"
    }
}

/// key, type, name, city, country, latitude, longitude, time zone, address, description
type OrgInfo = (&'static str, &'static str, &'static str, &'static str, &'static str, f64, f64, &'static str, &'static str, &'static str);
const ORGS: [OrgInfo; 8] = [
    ("bank", "BLOOD_BANK", "Ravi Demo Blood Centre", "Lahore", "PK", 31.5497, 74.3436, "Asia/Karachi", "12 Sample Road", "Fictional regional blood centre with component separation and its own laboratory."),
    ("hospital", "HOSPITAL", "Chenab Demo General Hospital", "Gujranwala", "PK", 32.1617, 74.1883, "Asia/Karachi", "4 Example Avenue", "Fictional 320-bed hospital with an emergency department."),
    ("hospital2", "HOSPITAL", "Margalla Demo Medical Centre", "Islamabad", "PK", 33.6844, 73.0479, "Asia/Karachi", "88 Placeholder Street", "Fictional teaching hospital."),
    ("bank2", "BLOOD_BANK", "Uhuru Demo Blood Bank", "Nairobi", "KE", -1.2921, 36.8219, "Africa/Nairobi", "7 Specimen Lane", "Fictional community blood bank."),
    ("hospital3", "HOSPITAL", "Karura Demo Hospital", "Nairobi", "KE", -1.2495, 36.8345, "Africa/Nairobi", "21 Specimen Lane", "Fictional maternity and children’s hospital."),
    ("lab", "LABORATORY", "Indus Demo Diagnostics", "Lahore", "PK", 31.5204, 74.3587, "Asia/Karachi", "3 Sample Road", "Fictional diagnostic laboratory."),
    ("ngo", "NGO", "Mehran Demo Donor Society", "Karachi", "PK", 24.8607, 67.0011, "Asia/Karachi", "9 Example Plaza", "Fictional volunteer donor network."),
    ("pending", "HOSPITAL", "Soan Demo Clinic", "Rawalpindi", "PK", 33.5651, 73.0169, "Asia/Karachi", "1 Placeholder Street", "Fictional clinic waiting for approval."),
];
/// login name, organization, role, person, job title
const STAFF: [(&str, &str, &str, &str, &str); 16] = [
    ("bank.admin", "bank", "BLOOD_BANK_ADMIN", "Hina Demo-Rafiq", "Centre director"), ("bank.manager", "bank", "BLOOD_BANK_MANAGER", "Omar Demo-Siddiq", "Blood bank manager"),
    ("bank.staff", "bank", "MEDICAL_STAFF", "Lubna Demo-Aziz", "Phlebotomist"), ("lab.one", "bank", "LAB_TECHNICIAN", "Bilal Demo-Anwar", "Laboratory technician"),
    ("lab.two", "bank", "LAB_TECHNICIAN", "Sana Demo-Iqbal", "Senior laboratory technician"), ("reception", "bank", "RECEPTIONIST", "Nadia Demo-Karim", "Reception"),
    ("hospital.admin", "hospital", "HOSPITAL_ADMIN", "Tariq Demo-Mehmood", "Hospital administrator"), ("doctor", "hospital", "DOCTOR", "Dr Ayesha Demo-Khan", "Consultant haematologist"),
    ("nurse", "hospital", "MEDICAL_STAFF", "Zainab Demo-Ali", "Transfusion nurse"), ("hospital2.admin", "hospital2", "HOSPITAL_ADMIN", "Kamran Demo-Shah", "Hospital administrator"),
    ("bank2.admin", "bank2", "BLOOD_BANK_ADMIN", "Wanjiru Demo-Otieno", "Blood bank director"), ("bank2.lab", "bank2", "LAB_TECHNICIAN", "Kiprop Demo-Njoroge", "Laboratory technician"),
    ("hospital3.admin", "hospital3", "HOSPITAL_ADMIN", "Achieng Demo-Mwangi", "Hospital administrator"), ("lab.admin", "lab", "ORG_ADMIN", "Faisal Demo-Raza", "Laboratory director"),
    ("ngo.admin", "ngo", "ORG_ADMIN", "Mariam Demo-Soomro", "Programme lead"), ("pending.admin", "pending", "HOSPITAL_ADMIN", "Usman Demo-Butt", "Clinic owner"),
];
const FIRST: [&str; 25] = ["Adeel", "Amina", "Areeba", "Bushra", "Danish", "Erum", "Farhan", "Grace", "Hamza", "Imani", "Jamal", "Kiran", "Leila", "Musa", "Nida", "Otieno", "Parveen", "Qasim", "Rabia", "Salman", "Tahira", "Uzair", "Wambui", "Yusuf", "Zara"];
const LAST: [&str; 15] = ["Demo-Abbas", "Demo-Baig", "Demo-Chege", "Demo-Dar", "Demo-Farooq", "Demo-Gill", "Demo-Hussain", "Demo-Kamau", "Demo-Lodhi", "Demo-Mir", "Demo-Nawaz", "Demo-Qureshi", "Demo-Riaz", "Demo-Saeed", "Demo-Wekesa"];

fn hours(h: f64) -> Duration { Duration::milliseconds((h * 3_600_000.0) as i64) }
fn life(component: &str) -> f64 { SHELF_LIFE.iter().find(|(k, _)| *k == component).map_or(1.0, |(_, d)| *d as f64) }

impl App {
    pub fn load_demo(&mut self) -> Res<()> {
        if self.has_accounts()? { return Err(conflict("This database already contains real accounts. Demo data is only loaded into an empty database.")) }
        let password = hash(PASSWORD)?;
        let tx = self.conn.transaction()?;
        Seeder { c: &tx, r: Rng(20_260_101), now: Utc::now(), password, org: HashMap::new(), person: HashMap::new(), ledger: Vec::new() }.load()?;
        tx.commit()?;
        Ok(())
    }
}

struct Unit { id: String, no: String, group: &'static str, component: &'static str, status: &'static str, org: String, expires: DateTime<Utc>, released: Option<DateTime<Utc>> }
struct Entry { unit: String, org: String, kind: &'static str, from: Option<&'static str>, to: &'static str, at: DateTime<Utc>, by: Option<String>, reason: Option<String>, transfer: Option<String> }
struct Donor { id: String, group: &'static str, bank: &'static str, last: f64 }
struct Seeder<'a> { c: &'a Connection, r: Rng, now: DateTime<Utc>, password: String, org: HashMap<&'static str, Row>, person: HashMap<String, String>, ledger: Vec<Entry> }

impl Seeder<'_> {
    fn ago(&self, days: f64) -> DateTime<Utc> { self.now - hours(days * 24.0) }
    fn oid(&self, key: &str) -> String { self.org.get(key).map_or_else(String::new, |o| o.s("id").into()) }
    fn who(&self, login: &str) -> String { self.person.get(login).cloned().unwrap_or_default() }
    fn add(&self, table: &str, data: Value) -> Res<Row> { crate::db::insert(self.c, table, data) }
    fn user(&mut self, login: &str, name: &str, role: &str, org: Option<&str>) -> Res<String> {
        let phone = self.r.phone();
        let u = self.add("users", json!({ "email": format!("{login}@{DOMAIN}"), "passwordHash": self.password, "fullName": name, "roleCode": role, "organizationId": org, "phone": phone, "verifiedAt": iso(self.ago(300.0)), "isDemo": true, "createdAt": iso(self.ago(300.0)) }))?;
        self.person.insert(login.into(), u.s("id").into());
        Ok(u.s("id").into())
    }
    fn full_name(&mut self) -> String { format!("{} {}", self.r.pick(&FIRST), self.r.pick(&LAST)) }

    fn load(mut self) -> Res<()> {
        for (k, v) in [("demoMode", json!(true)), ("defaultTimezone", json!("Asia/Karachi"))] { run(self.c, "insert into system_settings (key, value) values (?, ?)", args![k, v.to_string()])?; }
        let mut departments: HashMap<&str, Vec<String>> = HashMap::new();
        for (key, kind, name, city, country, lat, lng, tz, address, description) in ORGS {
            let phone = self.r.phone();
            let waiting = key == "pending";
            let o = create_org(self.c, json!({ "type": kind, "name": name, "city": city, "country": country, "latitude": lat, "longitude": lng, "address": address, "description": description, "phone": phone, "email": format!("{key}@{DOMAIN}"), "status": if waiting { "PENDING" } else { "ACTIVE" },
                "registrationNo": format!("DEMO-{}", key.to_uppercase()), "isDemo": true, "createdAt": iso(self.ago(if waiting { 2.0 } else { 400.0 })) }), Some(tz.into()))?;
            if kind == "HOSPITAL" && !waiting { for d in ["Emergency", "Surgery", "Haematology", "Maternity", "Intensive care"] { let d = self.add("departments", json!({ "organizationId": o.s("id"), "name": d }))?; departments.entry(key).or_default().push(d.s("id").into()); } }
            self.org.insert(key, o);
        }
        run(self.c, "update blood_banks set opening_hours = 'Mon to Sat, 8:00 to 18:00'", vec![])?;
        update(self.c, "hospitals", "organization_id", &self.oid("hospital"), json!({ "bedCount": 320, "emergencyDepartment": true }))?;
        // The small second bank has one technician, so it switched the second-person check off.
        run(self.c, "update organization_settings set low_stock_threshold = 3, require_second_verifier = organization_id <> ?", args![self.oid("bank2")])?;

        self.user("superadmin", "Sadia Demo-Administrator", "SUPER_ADMIN", None)?;
        for (login, key, role, name, job) in STAFF {
            let org = self.oid(key);
            let id = self.user(login, name, role, Some(&org))?;
            let place = departments.get(key).filter(|_| role != admin_role(self.org[key].s("type"))).map(|d| d[if role == "DOCTOR" { 2 } else { 0 }].clone());
            self.add("staff", json!({ "userId": id, "organizationId": org, "jobTitle": job, "departmentId": place }))?;
        }
        let mut donors = self.donors()?;
        let mut units = self.collections(&mut donors)?;
        self.transfers(&mut units)?;
        self.requests(&departments)?;

        self.ledger.sort_by_key(|e| e.at);
        for e in std::mem::take(&mut self.ledger) { self.add("inventory_transactions", json!({ "unitId": e.unit, "organizationId": e.org, "type": e.kind, "fromStatus": e.from, "toStatus": e.to, "reason": e.reason, "transferId": e.transfer, "performedBy": e.by, "createdAt": iso(e.at) }))?; }

        let hospital = self.org["hospital"].s("name").to_string();
        self.add("donor_contact_requests", json!({ "donorId": donors[0].id, "organizationId": self.oid("hospital"), "requestedBy": self.who("doctor"), "message": "We are looking for O- donors this week. May we contact you?" }))?;
        let need = format!("{hospital} needs 3 × O+ red cells.");
        for (login, kind, title, body, link, urgent) in [
            ("bank.manager", "EMERGENCY", "Emergency blood request", need.clone(), "/app/requests?priority=EMERGENCY", true), ("bank.admin", "EMERGENCY", "Emergency blood request", need, "/app/requests?priority=EMERGENCY", true),
            ("hospital.admin", "TRANSFER", "A transfer was received", format!("Units arrived from {}.", self.org["bank"].s("name")), "/app/transfers", false),
            ("donor", "DONOR", "An organization would like to contact you", format!("{hospital}: We are looking for O- donors this week."), "/app", false),
            ("superadmin", "PLATFORM", "Organization waiting for approval", format!("{} (Rawalpindi) registered.", self.org["pending"].s("name")), "/app/admin/organizations?status=PENDING", false),
        ] { self.add("notifications", json!({ "userId": self.who(login), "type": kind, "title": title, "body": body, "link": link, "urgent": urgent }))?; }
        self.add("audit_logs", json!({ "action": "platform.demo_loaded", "entity": "system" }))?;
        Ok(())
    }

    /// Every blood group appears, and some donors have accounts.
    fn donors(&mut self) -> Res<Vec<Donor>> {
        let mut out = Vec::new();
        for i in 0..120i64 {
            let kenya = i % 4 == 3;
            let bank = if kenya { "bank2" } else { "bank" };
            let group = if i < 8 { BLOOD_GROUPS[i as usize] } else { self.r.group() };
            let city = if kenya { *self.r.pick(&["Nairobi", "Thika", "Kiambu"]) } else { *self.r.pick(&["Lahore", "Lahore", "Gujranwala", "Sialkot", "Kasur"]) };
            let name = if i == 0 { "Hassan Demo-Donor".into() } else { self.full_name() };
            let user = match i { 0 => Some(self.user("donor", &name, "DONOR", None)?), 1..=4 => Some(self.user(&format!("donor{i}"), &name, "DONOR", None)?), _ => None };
            let listed = user.is_some() || self.r.next() < 0.6;
            let (org, verified) = (self.oid(bank), i < 105);
            let r = &mut self.r;
            let data = json!({ "userId": user, "fullName": name, "email": if user.is_some() { None } else { Some(format!("donor.record{i}@{DOMAIN}")) }, "phone": r.phone(), "address": format!("{} Example Street", r.between(1, 200)), "area": r.pick(&["North", "Centre", "Riverside", "Old Town"]), "city": city, "country": if kenya { "KE" } else { "PK" },
                "dateOfBirth": format!("{}-{:02}-{:02}", r.between(1968, 2004), r.between(1, 12), r.between(1, 28)), "sex": r.pick(&["FEMALE", "MALE"]), "bloodGroup": group, "groupConfirmed": i < 100, "availability": if r.next() < 0.8 { "AVAILABLE" } else { "UNAVAILABLE" },
                "verificationStatus": if verified { "VERIFIED" } else { "UNVERIFIED" }, "verifiedByOrgId": verified.then_some(&org), "isDemo": true, "createdAt": iso(self.now - Duration::days(r.between(5, 380))) });
            let consents: Map<String, Value> = [("DATA_PROCESSING", true), ("SEARCH_LISTING", listed), ("SHARE_PHONE", listed && r.next() < 0.35), ("SHARE_EMAIL", listed && r.next() < 0.35), ("DONATION_REMINDERS", r.next() < 0.5)].into_iter().map(|(k, v)| (k.into(), v.into())).collect();
            let d = create_donor(self.c, data, &consents, user.as_deref(), Some(&org))?;
            if i < 20 { self.add("donor_organizations", json!({ "donorId": d.s("id"), "organizationId": self.oid("ngo") }))?; }
            out.push(Donor { id: d.s("id").into(), group, bank, last: f64::INFINITY });
        }
        Ok(out)
    }

    #[allow(clippy::too_many_arguments)] // one argument per column of the history
    fn log(&mut self, unit: &Unit, kind: &'static str, from: Option<&'static str>, to: &'static str, at: DateTime<Utc>, by: Option<&str>, reason: Option<&str>) {
        self.ledger.push(Entry { unit: unit.id.clone(), org: unit.org.clone(), kind, from, to, at, by: by.map(Into::into), reason: reason.map(Into::into), transfer: None });
    }

    /// A year of collections. Each one gets a screening, laboratory tests, units and a full history.
    fn collections(&mut self, donors: &mut [Donor]) -> Res<Vec<Unit>> {
        let mut days: Vec<f64> = (0..440).map(|i| (355.0 - f64::from(i) * 0.807 + self.r.next() - 0.5).max(0.4)).collect();
        // The last days are a little busier, so the demo has usable stock in every group.
        for _ in 0..24 { days.push(0.4 + self.r.next() * 12.0); }
        days.sort_by(|a, b| b.total_cmp(a));
        let mut rare: Vec<&'static str> = BLOOD_GROUPS.iter().copied().cycle().take(24).collect();
        let mut out = Vec::new();
        for day in days {
            let wanted = if day < 20.0 { rare.pop() } else { None };
            let ready: Vec<usize> = (0..donors.len()).filter(|i| donors[*i].last - day >= 91.0).collect();
            let chosen = ready.iter().copied().find(|i| Some(donors[*i].group) == wanted).or_else(|| if ready.is_empty() { None } else { Some(*self.r.pick(&ready)) });
            let bank = chosen.map_or_else(|| if self.r.next() < 0.75 { "bank" } else { "bank2" }, |i| donors[i].bank);
            let group = chosen.map(|i| donors[i].group).or(wanted).unwrap_or_else(|| self.r.group());
            if let Some(i) = chosen { donors[i].last = day; }
            let org = self.oid(bank);
            let [collect, tech, verify, release] = (if bank == "bank" { ["bank.staff", "lab.one", "lab.two", "bank.manager"] } else { ["bank2.admin", "bank2.lab", "bank2.lab", "bank2.admin"] }).map(|l| self.who(l));
            let collected = self.ago(day);
            let latest = self.now - Duration::minutes(1);
            let at = |h: f64| (collected + hours(h)).min(latest);
            let mut screening = None;
            if let Some(i) = chosen {
                let r = &mut self.r;
                let data = json!({ "donorId": donors[i].id, "organizationId": org, "decision": "CLEARED", "hemoglobin": r.between(128, 165) as f64 / 10.0, "weightKg": r.between(55, 95), "systolic": r.between(105, 135), "diastolic": r.between(65, 85), "pulse": r.between(60, 88), "temperatureC": r.between(362, 371) as f64 / 10.0, "reviewedBy": release, "createdAt": iso(at(-0.5)) });
                screening = Some(self.add("donor_screenings", data)?.s("id").to_string());
                update(self.c, "donors", "id", &donors[i].id, json!({ "lastDonationAt": iso(collected)[..10] }))?;
            }
            let failed = day > 2.0 && self.r.next() < 0.03;
            let testing = if day < 0.8 { "PENDING" } else if day < 1.8 { "IN_PROGRESS" } else if failed { "FAILED" } else { "PASSED" };
            let d = self.add("donations", json!({ "donationNo": next_no(self.c, "C", "donation")?, "organizationId": org, "donorId": chosen.map(|i| donors[i].id.clone()), "externalSource": if chosen.is_none() { Some("Demo mobile collection drive") } else { None }, "screeningId": screening, "bloodGroup": group, "collectedAt": iso(collected), "volumeMl": 450, "testingStatus": testing, "collectedBy": collect, "isDemo": true, "createdAt": iso(collected) }))?;
            for (i, kind) in ["ABO_RH", "HIV", "HBSAG", "HCV", "SYPHILIS"].into_iter().enumerate() {
                let status = match testing { "PENDING" => "ASSIGNED", "IN_PROGRESS" => ["VERIFIED", "RESULTED", "RESULTED", "ASSIGNED", "ASSIGNED"][i], _ => "VERIFIED" };
                let mut t = json!({ "donationId": d.s("id"), "organizationId": org, "testType": kind, "status": status, "createdAt": iso(collected) });
                if status != "ASSIGNED" { t["result"] = (if i == 0 { group } else if failed && kind == "HBSAG" { "POSITIVE" } else { "NEGATIVE" }).into(); t["method"] = (if i == 0 { "Gel card" } else { "ELISA" }).into(); t["performedBy"] = tech.clone().into(); t["performedAt"] = iso(at(12.0)).into(); }
                if status == "VERIFIED" { t["verifiedBy"] = verify.clone().into(); t["verifiedAt"] = iso(at(20.0)).into(); }
                self.add("lab_tests", t)?;
            }

            let split = day > 0.6 && self.r.next() < 0.82;
            let whole = self.unit(&d, "WHOLE_BLOOD", 450, None, collected, at(0.0))?;
            self.log(&whole, "COLLECTED", None, "QUARANTINED", collected, Some(&collect), None);
            let mut stock = vec![whole];
            if split {
                let (id, no) = (stock[0].id.clone(), stock[0].no.clone());
                self.log(&stock[0], "SEPARATED", Some("QUARANTINED"), "PROCESSED", at(6.0), Some(&release), Some("Separated into 3 component(s)"));
                update(self.c, "blood_units", "id", &id, json!({ "status": "PROCESSED" }))?;
                stock.clear();
                for (k, ml) in [("RED_CELLS", 270), ("PLASMA", 120), ("PLATELETS", 50)] { let u = self.unit(&d, k, ml, Some(&id), collected, at(6.0))?; self.log(&u, "SEPARATED", None, "QUARANTINED", at(6.0), Some(&release), Some(&format!("From {no}"))); stock.push(u); }
            }
            for mut u in stock {
                if testing == "FAILED" { u.status = "DISCARDED"; self.log(&u, "DISCARDED", Some("QUARANTINED"), "DISCARDED", at(30.0), Some(&release), Some("Reactive laboratory result")); }
                else if testing == "PASSED" && day >= 2.2 {
                    u.released = Some(at(26.0));
                    u.status = "AVAILABLE";
                    self.log(&u, "RELEASED", Some("QUARANTINED"), "AVAILABLE", at(26.0), Some(&release), None);
                    let life = life(u.component);
                    if self.r.next() < (if day > life { 0.93 } else if u.component == "PLASMA" { 0.55 } else { 0.32 }) {
                        // Older stock left the bank through the normal reserve and issue steps.
                        let when = (day - 1.5).min(life - 0.5) * (0.25 + self.r.next() * 0.6) + 1.3;
                        let issued = self.ago((day - when).max(0.1));
                        u.status = "ISSUED";
                        self.log(&u, "RESERVED", Some("AVAILABLE"), "RESERVED", issued - Duration::hours(1), Some(&release), None);
                        self.log(&u, "ISSUED", Some("RESERVED"), "ISSUED", issued, Some(&release), Some("Authorized by Dr Demo"));
                    } else if day > life {
                        let expired = u.expires;
                        self.log(&u, "EXPIRED", Some("AVAILABLE"), "EXPIRED", expired, None, Some("Passed its expiry date"));
                        u.status = "EXPIRED";
                        if self.r.next() >= 0.5 { u.status = "DISCARDED"; self.log(&u, "DISCARDED", Some("EXPIRED"), "DISCARDED", expired + Duration::hours(6), Some(&release), Some("Expired")); }
                    }
                }
                if u.status != "QUARANTINED" { update(self.c, "blood_units", "id", &u.id, json!({ "status": u.status, "releasedAt": u.released.map(iso), "releasedBy": u.released.map(|_| release.clone()) }))?; }
                out.push(u);
            }
        }
        Ok(out)
    }
    fn unit(&mut self, d: &Row, component: &'static str, ml: i64, parent: Option<&str>, collected: DateTime<Utc>, made: DateTime<Utc>) -> Res<Unit> {
        let place = match component { "PLASMA" => format!("Freezer F{}, shelf {}", self.r.between(1, 2), self.r.between(1, 6)), "PLATELETS" => "Agitator P1".into(), _ => format!("Refrigerator R{}, shelf {}", self.r.between(1, 4), self.r.between(1, 5)) };
        let group = BLOOD_GROUPS.into_iter().find(|g| *g == d.s("bloodGroup")).unwrap_or("O+");
        let expires = collected + hours(life(component) * 24.0);
        let org = d.s("organizationId");
        let u = self.add("blood_units", json!({ "unitNo": next_no(self.c, "U", "unit")?, "donationId": d.s("id"), "parentUnitId": parent, "originOrganizationId": org, "organizationId": org, "bloodGroup": group, "component": component, "volumeMl": ml, "collectedAt": iso(collected), "expiresAt": iso(expires), "storageLocation": place, "isDemo": true, "createdAt": iso(made) }))?;
        Ok(Unit { id: u.s("id").into(), no: u.s("unitNo").into(), group, component, status: "QUARANTINED", org: org.into(), expires, released: None })
    }

    /// One transfer that already arrived gives the hospital its own stock. Another one is on the road.
    fn transfers(&mut self, units: &mut [Unit]) -> Res<()> {
        let bank = self.oid("bank");
        let soon = self.now + Duration::days(2);
        let old = self.ago(1.5);
        let ready = |u: &Unit, k: &str| u.status == "AVAILABLE" && u.org == bank && u.component == k && u.expires > soon;
        let mut groups: Vec<&str> = Vec::new();
        let first: Vec<usize> = (0..units.len()).filter(|i| { let u = &units[*i]; let yes = ready(u, "RED_CELLS") && u.released.is_some_and(|t| t < old) && !groups.contains(&u.group); if yes { groups.push(u.group); } yes }).collect();
        let second: Vec<usize> = (0..units.len()).filter(|i| ready(&units[*i], "PLASMA")).take(3).collect();
        for (list, to, sent, received) in [(first, "hospital", 1.2, Some(0.9)), (second, "hospital2", 0.1, None)] {
            let (target, manager, admin) = (self.org[to].clone(), self.who("bank.manager"), self.who("hospital.admin"));
            let mut data = json!({ "transferNo": next_no(self.c, "T", "transfer")?, "fromOrgId": bank, "toOrgId": target.s("id"), "status": if received.is_some() { "RECEIVED" } else { "DISPATCHED" }, "courier": "Demo courier van 2", "dispatchTemperatureC": 4, "dispatchedBy": manager, "dispatchedAt": iso(self.ago(sent)), "isDemo": true });
            if let Some(r) = received { data["receivedAt"] = iso(self.ago(r)).into(); data["receivedBy"] = admin.clone().into(); data["receiveTemperatureC"] = 5.into(); }
            let t = self.add("transfers", data)?;
            for i in list {
                let u = &mut units[i];
                self.ledger.push(Entry { unit: u.id.clone(), org: bank.clone(), kind: "DISPATCHED", from: Some("AVAILABLE"), to: "IN_TRANSIT", at: self.now - hours(sent * 24.0), by: Some(manager.clone()), reason: Some(format!("To {}", target.s("name"))), transfer: Some(t.s("id").into()) });
                if let Some(r) = received {
                    u.org = target.s("id").into();
                    self.ledger.push(Entry { unit: u.id.clone(), org: u.org.clone(), kind: "RECEIVED", from: Some("IN_TRANSIT"), to: "AVAILABLE", at: self.now - hours(r * 24.0), by: Some(admin.clone()), reason: Some(format!("From transfer {}", t.s("transferNo"))), transfer: Some(t.s("id").into()) });
                    update(self.c, "blood_units", "id", &u.id, json!({ "organizationId": u.org, "storageLocation": "Hospital refrigerator H1" }))?;
                } else { u.status = "IN_TRANSIT"; update(self.c, "blood_units", "id", &u.id, json!({ "status": "IN_TRANSIT" }))?; }
                self.add("transfer_items", json!({ "transferId": t.s("id"), "unitId": units[i].id, "accepted": received.map(|_| true) }))?;
            }
        }
        Ok(())
    }

    /// Patients, and requests in every state.
    fn requests(&mut self, departments: &HashMap<&str, Vec<String>>) -> Res<()> {
        let mut patients: Vec<Row> = Vec::new();
        for i in 0..24 {
            let org = self.oid(if i < 14 { "hospital" } else if i < 20 { "hospital2" } else { "hospital3" });
            let name = self.full_name();
            let r = &mut self.r;
            let data = json!({ "organizationId": org, "reference": format!("DEMO-{}", 1001 + i), "fullName": name, "dateOfBirth": format!("{}-0{}-1{}", r.between(1945, 2015), r.between(1, 9), r.between(0, 9)), "sex": r.pick(&["FEMALE", "MALE"]), "bloodGroup": r.group(), "phone": r.phone(), "notes": "Fictional demo patient.", "isDemo": true });
            patients.push(self.add("patients", data)?);
        }
        let patient_user = self.user("patient", "Rukhsana Demo-Patient", "PATIENT", None)?;

        struct Ask { from: Option<&'static str>, to: Option<&'static str>, by: String, status: &'static str, priority: &'static str, due: f64, age: f64, items: Vec<(&'static str, &'static str, i64, i64)>, verified: bool, public: bool, notes: Option<&'static str> }
        let ask = |from, to, by: &str, status, priority, due, age, items| Ask { from, to, by: by.into(), status, priority, due, age, items, verified: true, public: false, notes: None };
        let (h, h2, h3, b, b2) = (Some("hospital"), Some("hospital2"), Some("hospital3"), Some("bank"), Some("bank2"));
        let mut list = vec![
            Ask { public: true, notes: Some("Trauma case. Crossmatch sample is ready."), ..ask(h, None, "doctor", "PENDING", "EMERGENCY", 5.0, 0.05, vec![("O+", "RED_CELLS", 3, 0)]) },
            Ask { public: true, ..ask(h3, b2, "hospital3.admin", "UNDER_REVIEW", "EMERGENCY", 8.0, 0.1, vec![("B+", "RED_CELLS", 2, 0), ("B+", "PLATELETS", 1, 0)]) },
            ask(h, b, "doctor", "APPROVED", "URGENT", 30.0, 0.4, vec![("A+", "RED_CELLS", 2, 0)]), ask(h2, b, "hospital2.admin", "PENDING", "ROUTINE", 72.0, 0.3, vec![("O+", "PLASMA", 2, 0)]),
            Ask { verified: false, ..ask(h, None, "nurse", "PENDING", "URGENT", 24.0, 0.02, vec![("AB-", "PLATELETS", 1, 0)]) },
            Ask { verified: false, ..ask(None, b, "patient", "PENDING", "URGENT", 48.0, 0.2, vec![("B+", "WHOLE_BLOOD", 1, 0)]) },
            Ask { verified: false, notes: Some("Please ask your hospital to send the request."), ..ask(None, b, "patient", "REJECTED", "ROUTINE", -200.0, 20.0, vec![("B+", "RED_CELLS", 2, 0)]) },
        ];
        for i in 0..26 {
            let from = *self.r.pick(&["hospital", "hospital", "hospital2", "hospital3"]);
            let qty = self.r.between(1, 4);
            let status = *self.r.pick(&["FULFILLED", "FULFILLED", "FULFILLED", "FULFILLED", "CANCELLED", "REJECTED"]);
            let age = 6.0 + f64::from(i) * 12.5;
            let priority = *self.r.pick(&["ROUTINE", "ROUTINE", "URGENT", "EMERGENCY"]);
            let item = (self.r.group(), *self.r.pick(&["RED_CELLS", "RED_CELLS", "PLASMA", "PLATELETS"]), qty, if status == "FULFILLED" { qty } else { 0 });
            list.push(ask(Some(from), if from == "hospital3" { b2 } else { b }, &format!("{from}.admin"), status, priority, -(age - 2.0) * 24.0, age, vec![item]));
        }
        list.sort_by(|a, b| b.age.total_cmp(&a.age));
        for q in list {
            let place = self.org[q.from.unwrap_or("hospital")].clone();
            let own: Vec<&Row> = patients.iter().filter(|p| p.s("organizationId") == place.s("id")).collect();
            let patient = if q.from.is_some() { Some((*self.r.pick(&own)).clone()) } else { None };
            let department = q.from.map(|f| self.r.pick(&departments[f]).clone());
            let author = if q.by == "patient" { patient_user.clone() } else { self.who(&q.by) };
            let phone = self.r.phone();
            let row = self.add("blood_requests", json!({ "requestNo": next_no(self.c, "R", "request")?, "requesterOrgId": q.from.map(|f| self.oid(f)), "fulfillerOrgId": q.to.map(|t| self.oid(t)), "patientId": patient.as_ref().map(|p| p.s("id")), "patientReference": patient.as_ref().map_or("DEMO-SELF", |p| p.s("reference")),
                "hospitalName": place.s("name"), "departmentId": department, "priority": q.priority, "requiredBy": iso(self.now + hours(q.due)), "city": place.s("city"), "country": place.s("country"), "location": "Main building, ground floor", "contactName": "Demo duty desk", "contactPhone": phone, "notes": q.notes,
                "status": q.status, "verificationStatus": if q.verified { "VERIFIED" } else { "UNVERIFIED" }, "verifiedBy": q.from.filter(|_| q.verified).map(|f| self.who(&format!("{f}.admin"))), "publicVisible": q.public, "createdBy": author, "isDemo": true, "createdAt": iso(self.ago(q.age)) }))?;
            for (g, k, n, done) in &q.items { self.add("request_items", json!({ "requestId": row.s("id"), "bloodGroup": g, "component": k, "quantity": n, "fulfilledQuantity": done }))?; }
            let path: &[&str] = match q.status { "UNDER_REVIEW" => &["PENDING", "UNDER_REVIEW"], "APPROVED" => &["PENDING", "UNDER_REVIEW", "APPROVED"], "FULFILLED" => &["PENDING", "UNDER_REVIEW", "APPROVED", "FULFILLED"], "REJECTED" => &["PENDING", "UNDER_REVIEW", "REJECTED"], "CANCELLED" => &["PENDING", "CANCELLED"], _ => &["PENDING"] };
            for (i, s) in path.iter().enumerate() {
                let by = if i == 0 { author.clone() } else if *s == "CANCELLED" { self.who(&format!("{}.admin", q.from.unwrap_or("hospital"))) } else { self.who(if q.to == b2 { "bank2.admin" } else { "bank.manager" }) };
                self.add("request_status_history", json!({ "requestId": row.s("id"), "fromStatus": if i == 0 { None } else { Some(path[i - 1]) }, "toStatus": s, "changedBy": by, "createdAt": iso(self.ago((q.age - i as f64 * (q.age / 5.0).min(0.02)).max(0.01))) }))?;
            }
        }
        Ok(())
    }
}
/// Names the demo offers on its login page.
pub fn has_demo(c: &Connection) -> Res<bool> { crate::db::exists(c, "select 1 from system_settings where key = 'demoMode'", vec![]) }

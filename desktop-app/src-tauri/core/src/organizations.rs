use crate::auth::{email_free, one_time_code};
use crate::db::{all, exists, find, insert, now, one, run, update, Get, Row, Sql};
use crate::domain::{roles_for, COMPONENTS, DATE_FORMATS, LANGUAGES, TEST_TYPES};
use crate::error::{bad, conflict, field, not_found, Res};
use crate::form::Form;
use crate::platform::system;
use crate::{args, created, ok, Ctx, Reply};
use base64::Engine;
use rusqlite::Connection;
use serde_json::{json, Map, Value};

pub fn profile(f: &Form) -> Value {
    json!({ "name": f.text("name", 160), "registrationNo": f.opt_text("registrationNo", 80), "description": f.opt_text("description", 1000), "address": f.opt_text("address", 300), "city": f.text("city", 100), "country": f.country("country"),
        "latitude": f.number("latitude", -90.0, 90.0), "longitude": f.number("longitude", -180.0, 180.0), "phone": f.opt_phone("phone"), "email": f.opt_email("email"), "website": f.opt_url("website") })
}
pub fn create(c: &Connection, data: Value, timezone: Option<String>) -> Res<Row> {
    let sys = system(c)?;
    let org = insert(c, "organizations", data)?;
    insert(c, "organization_settings", json!({ "organizationId": org.s("id"), "timezone": timezone.unwrap_or_else(|| sys.s("defaultTimezone").into()), "dateFormat": sys.s("defaultDateFormat"), "language": sys.s("defaultLanguage") }))?;
    match org.s("type") { "HOSPITAL" => { insert(c, "hospitals", json!({ "organizationId": org.s("id") }))?; } "BLOOD_BANK" => { insert(c, "blood_banks", json!({ "organizationId": org.s("id") }))?; } _ => {} }
    Ok(org)
}

/// Approved organizations, for pickers. Contains nothing private.
pub fn directory(c: &mut Ctx) -> Res<Reply> {
    c.me()?;
    let types: Vec<&str> = c.query.get("type").map(|t| t.split(',').collect()).unwrap_or_default();
    let mut q = Sql::new("select id, name, type, city, country from organizations where status = 'ACTIVE'", vec![]);
    if !types.is_empty() { q = q.add(&format!(" and type in ({})", vec!["?"; types.len()].join(",")), types.iter().map(crate::db::Bind::bind).collect()); }
    ok(json!(all(c.c, &q.add(" order by name limit 1000", vec![]))?))
}

pub fn show(c: &mut Ctx) -> Res<Reply> {
    c.need(&["org.profile"])?;
    let id = c.org()?;
    let mut org = c.org_row()?.clone();
    org.insert("hospital".into(), json!(one(c.c, &Sql::new("select * from hospitals where organization_id = ?", args![id]))?));
    org.insert("bloodBank".into(), json!(one(c.c, &Sql::new("select * from blood_banks where organization_id = ?", args![id]))?));
    org.insert("settings".into(), c.org_settings(id)?.into());
    ok(org)
}
pub fn save(c: &mut Ctx) -> Res<Reply> {
    c.need(&["org.profile"])?;
    let f = c.form();
    let mut data = profile(&f);
    data["publicListing"] = f.flag("publicListing").into();
    data["publicStock"] = f.flag("publicStock").into();
    let hospital = json!({ "bedCount": f.opt_int("bedCount", 0, 100_000), "emergencyDepartment": f.flag_or("emergencyDepartment", false) });
    let bank = json!({ "licenseNo": f.opt_text("licenseNo", 80), "openingHours": f.opt_text("openingHours", 200), "acceptsWalkIns": f.flag_or("acceptsWalkIns", true) });
    f.done()?;
    let id = c.org()?;
    update(c.c, "organizations", "id", id, data)?;
    update(c.c, "hospitals", "organization_id", id, hospital)?;
    update(c.c, "blood_banks", "organization_id", id, bank)?;
    c.audit("organization.update", "organization", Some(id), Value::Null)?;
    ok(Value::Null)
}

/// Trusts the bytes, not the file name. SVG is refused because it can carry scripts.
fn image_type(b: &[u8]) -> Option<&'static str> {
    if b.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]) { Some("image/png") }
    else if b.starts_with(&[0xff, 0xd8, 0xff]) { Some("image/jpeg") }
    else if b.len() > 12 && &b[..4] == b"RIFF" && &b[8..12] == b"WEBP" { Some("image/webp") } else { None }
}
pub fn logo(c: &mut Ctx) -> Res<Reply> {
    c.need(&["org.profile"])?;
    let refuse = || bad("Upload a PNG, JPEG or WebP image up to 1 MB.");
    let text = c.body.get("base64").and_then(Value::as_str).filter(|s| s.len() <= 1_400_000).ok_or_else(refuse)?;
    let data = base64::engine::general_purpose::STANDARD.decode(text).map_err(|_| refuse())?;
    let mime = image_type(&data).filter(|_| data.len() <= 1_048_576).ok_or_else(refuse)?;
    let id = c.org()?;
    let file = uuid::Uuid::new_v4().to_string();
    c.c.execute("insert into files (id, mime, size, data) values (?, ?, ?, ?)", rusqlite::params![file, mime, data.len() as i64, data])?;
    update(c.c, "organizations", "id", id, json!({ "logoFileId": file }))?;
    if let Some(old) = c.org_row()?.opt("logoFileId") { run(c.c, "delete from files where id = ?", args![old])?; }
    c.audit("organization.logo", "organization", Some(id), Value::Null)?;
    ok(Value::Null)
}

pub fn settings(c: &mut Ctx) -> Res<Reply> {
    c.need(&["org.profile"])?;
    let f = c.form();
    let tz = f.timezone("timezone");
    if tz.is_none() { f.err("timezone", "Choose a valid time zone."); }
    let tests = f.picks("requiredTests", &TEST_TYPES);
    if !tests.iter().any(|t| t == "ABO_RH") { f.err("requiredTests", "ABO/Rh typing is always required."); }
    let shelf = f.child("shelfLifeDays");
    let shelf: Map<String, Value> = COMPONENTS.iter().map(|k| (k.to_string(), shelf.int(k, 1, 3650).into())).collect();
    let data = json!({ "timezone": tz, "dateFormat": f.pick("dateFormat", &DATE_FORMATS), "language": f.pick("language", &LANGUAGES),
        "volumeUnit": f.pick("volumeUnit", &["mL", "fl oz"]), "temperatureUnit": f.pick("temperatureUnit", &["C", "F"]), "hemoglobinUnit": f.pick("hemoglobinUnit", &["g/dL", "g/L"]),
        "lowStockThreshold": f.int("lowStockThreshold", 0, 10_000), "expiryWarningDays": f.int("expiryWarningDays", 1, 365), "reservationHours": f.int("reservationHours", 1, 720), "donationIntervalDays": f.int("donationIntervalDays", 0, 365),
        "requireSecondVerifier": f.flag("requireSecondVerifier"), "requireCrossmatch": f.flag("requireCrossmatch"), "requiredTests": tests, "shelfLifeDays": shelf });
    f.done()?;
    let id = c.org()?;
    let note = json!({ "requireSecondVerifier": data["requireSecondVerifier"], "requireCrossmatch": data["requireCrossmatch"], "requiredTests": data["requiredTests"] });
    update(c.c, "organization_settings", "organization_id", id, data)?;
    c.audit("organization.settings", "organization", Some(id), note)?;
    ok(Value::Null)
}

/* Departments */
pub fn departments(c: &mut Ctx) -> Res<Reply> { c.me()?; ok(json!(all(c.c, &Sql::new("select * from departments where organization_id = ? order by name", args![c.org()?]))?)) }
fn department(c: &Ctx) -> Res<Value> { let f = c.form(); let v = json!({ "name": f.text("name", 100), "phone": f.opt_phone("phone"), "active": f.flag_or("active", true) }); f.done()?; Ok(v) }
pub fn add_department(c: &mut Ctx) -> Res<Reply> {
    c.need(&["org.profile"])?;
    let mut data = department(c)?;
    data["organizationId"] = c.org()?.into();
    let row = insert(c.c, "departments", data)?;
    c.audit("department.create", "department", Some(row.s("id")), json!({ "name": row.s("name") }))?;
    created(row)
}
pub fn edit_department(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["org.profile"])?;
    let data = department(c)?;
    if !exists(c.c, "select 1 from departments where id = ? and organization_id = ?", args![id, c.org()?])? { return Err(not_found("Department")) }
    c.audit("department.update", "department", Some(id), json!({ "name": data["name"], "active": data["active"] }))?;
    update(c.c, "departments", "id", id, data)?;
    ok(find(c.c, "departments", id)?.unwrap_or_default())
}
pub fn own_department(c: &Ctx, id: &Option<String>) -> Res<Option<Row>> {
    let Some(d) = id else { return Ok(None) };
    one(c.c, &Sql::new("select * from departments where id = ? and organization_id = ?", args![d, c.org()?]))?.map(Some).ok_or_else(|| field("departmentId", "Choose one of your departments."))
}

/* Staff */
pub fn staff(c: &mut Ctx) -> Res<Reply> {
    c.need(&["org.staff"])?;
    let f = c.filters();
    let (role, status, p) = (f.opt_text("role", 40), f.opt_text("status", 40), c.paging(&f)?);
    let q = Sql::new("select u.id, u.full_name, u.email, u.phone, u.role_code as role, u.status, u.last_login_at, s.department_id, d.name as department, s.job_title, s.professional_license
        from users u join staff s on s.user_id = u.id left join departments d on d.id = s.department_id where u.organization_id = ?", args![c.org()?])
        .when(&role, " and u.role_code = ?").when(&status, " and u.status = ?").when(&p.q, " and (has(u.full_name, ?) or has(u.email, ?))");
    c.list(q, &p, &[("name", "u.full_name"), ("role", "u.role_code"), ("login", "u.last_login_at")], "u.full_name, u.id")
}
fn allowed_role(c: &Ctx, role: &str) -> Res<()> { if roles_for(c.org_row()?.s("type")).contains(&role) { Ok(()) } else { Err(field("role", "That role is not available for this type of organization.")) } }
fn own_staff(c: &Ctx, id: &str) -> Res<Row> { one(c.c, &Sql::new("select * from users where id = ? and organization_id = ?", args![id, c.org()?]))?.ok_or_else(|| not_found("Staff member")) }

pub fn edit_staff(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["org.staff"])?;
    let user = own_staff(c, id)?;
    let f = c.form();
    let (role, status, department) = (f.text("role", 40), f.pick("status", &["ACTIVE", "SUSPENDED"]), f.opt_uuid("departmentId"));
    let details = json!({ "departmentId": department, "jobTitle": f.opt_text("jobTitle", 100), "professionalLicense": f.opt_text("professionalLicense", 80) });
    f.done()?;
    if id == c.uid() && (role != user.s("roleCode") || status != "ACTIVE") { return Err(conflict("You cannot change your own role or suspend yourself. Ask another administrator.")) }
    if role != user.s("roleCode") { allowed_role(c, &role)?; }
    own_department(c, &department)?;
    update(c.c, "users", "id", id, json!({ "roleCode": role, "status": status }))?;
    update(c.c, "staff", "user_id", id, details)?;
    if status == "SUSPENDED" { run(c.c, "delete from sessions where user_id = ?", args![id])?; }
    c.audit("staff.update", "user", Some(id), json!({ "role": role, "status": status }))?;
    ok(Value::Null)
}
pub fn reset_code(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["org.staff"])?;
    let user = own_staff(c, id)?;
    let code = one_time_code(c.c, "RESET", json!({ "email": user.s("email"), "userId": id, "createdBy": c.uid() }))?;
    c.audit("staff.reset_code", "user", Some(id), Value::Null)?;
    created(code)
}
pub fn invitations(c: &mut Ctx) -> Res<Reply> {
    c.need(&["org.staff"])?;
    ok(json!(all(c.c, &Sql::new("select id, email, role_code as role, expires_at, created_at from one_time_tokens where organization_id = ? and purpose = 'INVITE' and used_at is null and expires_at > ? order by created_at", args![c.org()?, now()]))?))
}
pub fn invite(c: &mut Ctx) -> Res<Reply> {
    c.need(&["org.staff"])?;
    let f = c.form();
    let (email, role, department) = (f.email("email"), f.text("role", 40), f.opt_uuid("departmentId"));
    f.done()?;
    allowed_role(c, &role)?;
    own_department(c, &department)?;
    email_free(c.c, &email)?;
    let code = one_time_code(c.c, "INVITE", json!({ "email": email, "organizationId": c.org()?, "roleCode": role, "departmentId": department, "createdBy": c.uid() }))?;
    c.audit("staff.invite", "invitation", None, json!({ "email": email, "role": role }))?;
    created(code)
}
pub fn cancel_invite(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["org.staff"])?;
    let row = one(c.c, &Sql::new("update one_time_tokens set used_at = ? where id = ? and organization_id = ? and purpose = 'INVITE' and used_at is null returning id, email", args![now(), id, c.org()?]))?.ok_or_else(|| not_found("Invitation"))?;
    c.audit("staff.invite_cancelled", "invitation", Some(id), json!({ "email": row.s("email") }))?;
    ok(Value::Null)
}

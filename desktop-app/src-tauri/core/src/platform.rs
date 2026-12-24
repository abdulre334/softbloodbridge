use crate::auth::{email_free, one_time_code};
use crate::db::{all, exists, insert, now, one, run, update, Get, Row, Sql};
use crate::domain::{admin_role, roles_for, DATE_FORMATS, LANGUAGES, ORG_TYPES, PERMISSIONS};
use crate::error::{conflict, field, not_found, Res};
use crate::notify::{org as notify_org, Message};
use crate::organizations::{create as create_org, profile};
use crate::{args, created, ok, Ctx, Reply};
use rusqlite::Connection;
use serde_json::{json, Map, Value};

/// Program-wide settings, with defaults for anything that was never changed.
pub fn system(c: &Connection) -> Res<Row> {
    let mut m = json!({ "platformName": "SoftBloodBridge", "supportEmail": "", "defaultTimezone": "UTC", "defaultDateFormat": "d MMM yyyy", "defaultLanguage": "en", "allowRegistration": true, "allowOrganizationRegistration": true,
        "publicEmergencyBoard": true, "sessionHours": 12, "autoLockMinutes": 15, "demoMode": false });
    for r in all(c, &Sql::new("select key, value from system_settings", vec![]))? { m[r.s("key")] = r.v("value").clone(); }
    Ok(m.as_object().cloned().unwrap_or_default())
}
pub fn settings(c: &mut Ctx) -> Res<Reply> { c.need(&["platform.settings"])?; ok(system(c.c)?) }
pub fn save_settings(c: &mut Ctx) -> Res<Reply> {
    c.need(&["platform.settings"])?;
    let f = c.form();
    let data = json!({ "platformName": f.text("platformName", 60), "supportEmail": f.opt_email("supportEmail").unwrap_or_default(), "defaultTimezone": f.timezone("defaultTimezone").unwrap_or_else(|| "UTC".into()),
        "defaultDateFormat": f.pick("defaultDateFormat", &DATE_FORMATS), "defaultLanguage": f.pick("defaultLanguage", &LANGUAGES), "allowRegistration": f.flag("allowRegistration"), "allowOrganizationRegistration": f.flag("allowOrganizationRegistration"),
        "publicEmergencyBoard": f.flag("publicEmergencyBoard"), "sessionHours": f.int("sessionHours", 1, 168), "autoLockMinutes": f.int("autoLockMinutes", 0, 480) });
    f.done()?;
    for (k, v) in data.as_object().into_iter().flatten() { run(c.c, "insert into system_settings (key, value) values (?, ?) on conflict (key) do update set value = excluded.value", args![k, v.to_string()])?; }
    c.audit("platform.settings", "system", None, Value::Null)?;
    ok(Value::Null)
}

/* Organizations */
pub fn organizations(c: &mut Ctx) -> Res<Reply> {
    c.need(&["platform.organizations"])?;
    let f = c.filters();
    let (kind, status, p) = (f.opt_text("type", 40), f.opt_text("status", 40), c.paging(&f)?);
    let q = Sql::new("select o.id, o.name, o.type, o.status, o.registration_no, o.address, o.city, o.country, o.phone, o.email, o.website, o.created_at, o.is_demo, (select count(*) from users x where x.organization_id = o.id) as staff from organizations o where true", vec![])
        .when(&kind, " and o.type = ?").when(&status, " and o.status = ?").when(&p.q, " and (has(o.name, ?) or has(o.city, ?) or has(o.registration_no, ?))");
    c.list(q, &p, &[("name", "o.name"), ("staff", "staff"), ("since", "o.created_at"), ("status", "o.status")], "o.status = 'PENDING' desc, o.name, o.id")
}
/// Adds an approved organization and a one-time code for its first administrator.
pub fn add_organization(c: &mut Ctx) -> Res<Reply> {
    c.need(&["platform.organizations"])?;
    let f = c.form();
    let mut data = profile(&f);
    let kind = f.pick("type", &ORG_TYPES);
    let email = f.email("adminEmail");
    f.done()?;
    email_free(c.c, &email)?;
    data["type"] = kind.clone().into();
    data["status"] = "ACTIVE".into();
    let org = create_org(c.c, data, None)?;
    let id = org.s("id");
    let mut code = one_time_code(c.c, "INVITE", json!({ "email": email, "organizationId": id, "roleCode": admin_role(&kind), "createdBy": c.uid() }))?;
    c.audit_for("organization.create", "organization", Some(id), json!({ "name": org.s("name"), "admin": email }), Some(id))?;
    code["id"] = id.into();
    created(code)
}
pub fn organization_status(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["platform.organizations"])?;
    let f = c.form();
    let status = f.pick("status", &["ACTIVE", "SUSPENDED"]);
    f.done()?;
    let org = one(c.c, &Sql::new("update organizations set status = ? where id = ? returning *", args![status, id]))?.ok_or_else(|| not_found("Organization"))?;
    let on = status == "ACTIVE";
    if on { notify_org(c.c, id, "org.profile", &Message::new("ACCOUNT", "Your organization is approved", "You can now invite staff, register donors and manage blood stock.").link("/app"), None)?; }
    c.audit_for(if on { "organization.approve" } else { "organization.suspend" }, "organization", Some(id), json!({ "name": org.s("name") }), Some(id))?;
    ok(Value::Null)
}

/* Users */
pub fn users(c: &mut Ctx) -> Res<Reply> {
    c.need(&["platform.users"])?;
    let f = c.filters();
    let (role, status, p) = (f.opt_text("role", 40), f.opt_text("status", 40), c.paging(&f)?);
    let q = Sql::new("select u.id, u.full_name, u.email, u.role_code as role, u.status, u.verified_at, u.last_login_at, u.created_at, u.is_demo, o.name as organization, o.type as organization_type from users u left join organizations o on o.id = u.organization_id where true", vec![])
        .when(&role, " and u.role_code = ?").when(&status, " and u.status = ?").when(&p.q, " and (has(u.full_name, ?) or has(u.email, ?))");
    c.list(q, &p, &[("name", "u.full_name"), ("role", "u.role_code"), ("login", "u.last_login_at"), ("status", "u.status")], "u.created_at desc, u.id")
}
fn load(c: &Ctx, id: &str) -> Res<Row> { one(c.c, &Sql::new("select u.*, o.type as org_type from users u left join organizations o on o.id = u.organization_id where u.id = ?", args![id]))?.ok_or_else(|| not_found("User")) }
pub fn edit_user(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["platform.users"])?;
    let user = load(c, id)?;
    let f = c.form();
    let (status, role, verified) = (f.pick("status", &["ACTIVE", "SUSPENDED"]), f.text("role", 40), f.flag("verified"));
    f.done()?;
    if id == c.uid() && (status != "ACTIVE" || role != user.s("roleCode")) { return Err(conflict("You cannot suspend yourself or change your own role.")) }
    if role != user.s("roleCode") && !user.opt("orgType").is_some_and(|t| roles_for(t).contains(&role.as_str())) { return Err(field("role", "That role does not fit this account.")) }
    let verified_at = if verified { Some(user.opt("verifiedAt").map_or_else(now, Into::into)) } else { None };
    update(c.c, "users", "id", id, json!({ "status": status, "roleCode": role, "verifiedAt": verified_at }))?;
    if status == "SUSPENDED" { run(c.c, "delete from sessions where user_id = ?", args![id])?; }
    c.audit_for("user.update", "user", Some(id), json!({ "status": status, "role": role, "verified": verified }), user.opt("organizationId"))?;
    ok(Value::Null)
}
pub fn reset_code(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["platform.users"])?;
    let user = load(c, id)?;
    let code = one_time_code(c.c, "RESET", json!({ "email": user.s("email"), "userId": id, "createdBy": c.uid() }))?;
    c.audit_for("user.reset_code", "user", Some(id), Value::Null, user.opt("organizationId"))?;
    created(code)
}
pub fn add_administrator(c: &mut Ctx) -> Res<Reply> {
    c.need(&["platform.security"])?;
    let f = c.form();
    let email = f.email("email");
    f.done()?;
    email_free(c.c, &email)?;
    let code = one_time_code(c.c, "INVITE", json!({ "email": email, "roleCode": "SUPER_ADMIN", "createdBy": c.uid() }))?;
    c.audit("user.invite_admin", "invitation", None, json!({ "email": email }))?;
    created(code)
}

/* Roles */
pub fn roles(c: &mut Ctx) -> Res<Reply> {
    c.need(&["platform.security"])?;
    let links = all(c.c, &Sql::new("select * from role_permissions order by rowid", vec![]))?;
    let roles: Vec<Value> = all(c.c, &Sql::new("select * from roles order by rowid", vec![]))?.into_iter().map(|mut r| {
        let own: Vec<&str> = links.iter().filter(|l| l.s("roleCode") == r.s("code")).map(|l| l.s("permissionCode")).collect();
        let own = json!(own);
        r.insert("permissions".into(), own);
        r.into()
    }).collect();
    ok(json!({ "permissions": PERMISSIONS.iter().map(|(k, v)| (k.to_string(), json!(v))).collect::<Map<_, _>>(), "roles": roles }))
}
pub fn edit_role(c: &mut Ctx, code: &str) -> Res<Reply> {
    c.need(&["platform.security"])?;
    let f = c.form();
    let codes: Vec<&str> = PERMISSIONS.iter().map(|(k, _)| *k).collect();
    let chosen = f.picks("permissions", &codes);
    f.done()?;
    if ["SUPER_ADMIN", "DONOR", "PATIENT"].contains(&code) { return Err(conflict("This role is fixed.")) }
    if chosen.iter().any(|p| p.starts_with("platform.")) { return Err(conflict("Platform permissions belong to the super administrator only.")) }
    if !exists(c.c, "select 1 from roles where code = ?", args![code])? { return Err(not_found("Role")) }
    run(c.c, "delete from role_permissions where role_code = ?", args![code])?;
    for p in &chosen { insert(c.c, "role_permissions", json!({ "roleCode": code, "permissionCode": p }))?; }
    c.audit("role.permissions", "role", Some(code), json!({ "permissions": chosen }))?;
    ok(Value::Null)
}

/* Contact messages and audit log */
pub fn messages(c: &mut Ctx) -> Res<Reply> {
    c.need(&["platform.messages"])?;
    let p = c.paging(&c.filters())?;
    c.list(Sql::new("select * from contact_messages", vec![]), &p, &[], "handled_at is not null, created_at desc, id")
}
pub fn handled(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["platform.messages"])?;
    let f = c.form();
    let handled = f.flag("handled");
    f.done()?;
    if run(c.c, "update contact_messages set handled_at = ? where id = ?", args![handled.then(now), id])? == 0 { return Err(not_found("Message")) }
    ok(Value::Null)
}
pub fn audit_log(c: &mut Ctx) -> Res<Reply> {
    c.need(&["org.audit", "platform.security"])?;
    let f = c.filters();
    let (entity, p) = (f.opt_text("entity", 60), c.paging(&f)?);
    let mut q = Sql::new("select a.id, a.action, a.entity, a.entity_id, a.details, a.created_at, a.user_email, o.name as organization from audit_logs a left join organizations o on o.id = a.organization_id where true", vec![]);
    if !c.can("platform.security") { q = q.add(" and a.organization_id = ?", args![c.org()?]); }
    c.list(q.when(&entity, " and a.entity = ?").when(&p.q, " and (has(a.action, ?) or has(a.user_email, ?))"), &p, &[], "a.id desc")
}

//! Accounts, sign-in, one-time codes. Passwords are stored as Argon2id hashes, sessions and codes as SHA-256 hashes.
use crate::db::{exists, find, from_now, insert, now, one, run, update, Get, Row, Sql};
use crate::domain::{admin_role, CONSENTS, LANGUAGES};
use crate::error::{bad, conflict, field, forbidden, Fail, Res};
use crate::form::Form;
use crate::notify::{org as notify_org, platform as notify_platform, Message};
use crate::organizations::{create as create_org, profile as org_profile};
use crate::platform::system;
use crate::{args, created, ok, Auth, Ctx, Reply};
use argon2::password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use chrono::Duration;
use rusqlite::Connection;
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};

pub fn hash(password: &str) -> Res<String> {
    // Library defaults follow the OWASP advice for Argon2id: 19 MiB, 2 passes, 1 lane.
    Argon2::default().hash_password(password.as_bytes(), &SaltString::generate(&mut OsRng)).map(|h| h.to_string()).map_err(|e| Fail::internal(e.to_string()))
}
fn matches(password: &str, stored: &str) -> bool { PasswordHash::new(stored).is_ok_and(|h| Argon2::default().verify_password(password.as_bytes(), &h).is_ok()) }
pub fn sha(s: &str) -> String { Sha256::digest(s.as_bytes()).iter().map(|b| format!("{b:02x}")).collect() }
fn random<const N: usize>() -> Res<[u8; N]> { let mut b = [0u8; N]; getrandom::fill(&mut b).map_err(|e| Fail::internal(e.to_string()))?; Ok(b) }

fn start_session(c: &mut Ctx, user: &str) -> Res<()> {
    let token: String = random::<32>()?.iter().map(|b| format!("{b:02x}")).collect();
    let hours = system(c.c)?.i("sessionHours");
    insert(c.c, "sessions", json!({ "tokenHash": sha(&token), "userId": user, "csrfToken": "", "expiresAt": from_now(Duration::hours(hours)) }))?;
    c.session = Some(Some(token));
    Ok(())
}

/// Loads the signed-in person. Role, organization and permissions are read fresh on every request.
pub fn load(c: &Connection, token: &str) -> Res<Option<Auth>> {
    let token_hash = sha(token);
    let Some(s) = one(c, &Sql::new("select s.id as session_id, u.id, u.email, u.full_name, u.phone, u.role_code as role, u.language, u.email_notifications, u.verified_at is not null as \"verified?\", u.organization_id, d.id as donor_id
        from sessions s join users u on u.id = s.user_id left join donors d on d.user_id = u.id where s.token_hash = ? and s.expires_at > ? and u.status = 'ACTIVE'", args![token_hash, now()]))? else { return Ok(None) };
    let permissions = crate::db::all(c, &Sql::new("select permission_code as p from role_permissions where role_code = ?", args![s.s("role")]))?.iter().map(|r| r.s("p").to_string()).collect();
    let org = match s.opt("organizationId") { Some(o) => find(c, "organizations", o)?, None => None };
    let user = crate::only(&s, &["id", "email", "fullName", "phone", "role", "language", "emailNotifications", "verified"]);
    Ok(Some(Auth { org, permissions, donor_id: s.opt("donorId").map(Into::into), session_id: s.s("sessionId").into(), token_hash, user }))
}

pub fn me(c: &mut Ctx) -> Res<Reply> {
    let Some(a) = &c.auth else { return ok(Value::Null) };
    let mut out = a.user.clone();
    let mut permissions: Vec<&String> = a.permissions.iter().collect();
    permissions.sort();
    out.insert("permissions".into(), json!(permissions));
    out.insert("donorId".into(), json!(a.donor_id));
    out.insert("sessionId".into(), json!(a.session_id));
    out.insert("organization".into(), match &a.org { Some(o) => { let mut o = o.clone(); let s = c.org_settings(o.s("id"))?; o.insert("settings".into(), s.into()); o.into() } None => Value::Null });
    ok(out)
}

/* First administrator */
fn has_admin(c: &Connection) -> Res<bool> { exists(c, "select 1 from users where role_code = 'SUPER_ADMIN' limit 1", vec![]) }
pub fn setup_needed(c: &mut Ctx) -> Res<Reply> { ok(json!({ "needed": !has_admin(c.c)? })) }
pub fn needs_setup(c: &Connection) -> Res<bool> { Ok(!has_admin(c)?) }

struct Account { name: String, email: String, password: String, phone: Option<String> }
fn account(f: &Form) -> Account { Account { name: f.text("fullName", 120), email: f.email("email"), password: f.new_password("password"), phone: f.opt_phone("phone") } }
fn add_user(c: &Connection, a: &Account, role: &str, org: Option<&str>, verified: bool) -> Res<Row> {
    email_free(c, &a.email)?;
    insert(c, "users", json!({ "email": a.email, "passwordHash": hash(&a.password)?, "fullName": a.name, "phone": a.phone, "roleCode": role, "organizationId": org, "verifiedAt": verified.then(now) }))
}
pub fn email_free(c: &Connection, email: &str) -> Res<()> {
    if exists(c, "select 1 from users where lower(email) = ?", args![email])? { return Err(conflict("An account with this email already exists. Log in or reset the password.")) }
    Ok(())
}

pub fn setup(c: &mut Ctx) -> Res<Reply> {
    if has_admin(c.c)? { return Err(conflict("Setup is already complete.")) }
    let f = c.form();
    let a = account(&f);
    let tz = f.timezone("timezone");
    f.done()?;
    let user = add_user(c.c, &a, "SUPER_ADMIN", None, true)?;
    if let Some(tz) = tz { run(c.c, "insert into system_settings (key, value) values ('defaultTimezone', ?) on conflict (key) do update set value = excluded.value", args![json!(tz).to_string()])?; }
    c.audit("platform.setup", "user", Some(user.s("id")), Value::Null)?;
    start_session(c, user.s("id"))?;
    created(Value::Null)
}

/* Registration */
fn open_registration(c: &Ctx, kind: &str) -> Res<()> { if system(c.c)?.b(kind) { Ok(()) } else { Err(forbidden("Registration is closed. Contact the platform administrator.")) } }

pub fn register_donor(c: &mut Ctx) -> Res<Reply> {
    open_registration(c, "allowRegistration")?;
    let f = c.form();
    let a = account(&f);
    f.phone("phone");
    let (city, country, area) = (f.text("city", 100), f.country("country"), f.opt_text("area", 120));
    let born = f.date("dateOfBirth");
    if born >= crate::db::today() || born.as_str() <= "1900-01-01" { f.err("dateOfBirth", "Enter a valid date of birth."); }
    let (sex, group, org) = (f.pick("sex", &crate::domain::SEXES), f.opt_group("bloodGroup"), f.opt_uuid("organizationId"));
    f.confirm("consentData", "Your agreement is needed to store a donor record.");
    let consents = consent_choices(&f);
    f.done()?;
    if let Some(o) = &org { if !exists(c.c, "select 1 from organizations where id = ? and status = 'ACTIVE' and type in ('BLOOD_BANK','HOSPITAL','NGO')", args![o])? { return Err(bad("Choose an organization from the list.")) } }
    let user = add_user(c.c, &a, "DONOR", None, false)?;
    let uid = user.s("id");
    let donor = create_donor(c.c, json!({ "userId": uid, "fullName": a.name, "email": a.email, "phone": a.phone, "city": city, "country": country, "area": area, "dateOfBirth": born, "sex": sex, "bloodGroup": group }), &consents, Some(uid), org.as_deref())?;
    if let Some(o) = &org { notify_org(c.c, o, "donors.view", &Message::new("DONOR", "New donor registration", format!("{} chose your organization and needs verification.", donor.s("donorNo"))).link(format!("/app/donors/{}", donor.s("id"))), None)?; }
    c.audit_for("donor.register", "donor", Some(donor.s("id")), Value::Null, org.as_deref())?;
    start_session(c, uid)?;
    created(Value::Null)
}
/// The optional agreements on a registration form, plus the required one.
pub fn consent_choices(f: &Form) -> Map<String, Value> {
    let mut m = Map::new();
    m.insert("DATA_PROCESSING".into(), true.into());
    for (key, consent) in [("consentSearch", "SEARCH_LISTING"), ("consentPhone", "SHARE_PHONE"), ("consentEmail", "SHARE_EMAIL"), ("consentReminders", "DONATION_REMINDERS")] { m.insert(consent.into(), f.flag_or(key, false).into()); }
    m
}
pub fn set_consents(c: &Connection, donor: &str, choices: &Map<String, Value>, by: Option<&str>) -> Res<()> {
    for kind in CONSENTS {
        let Some(v) = choices.get(kind).and_then(Value::as_bool) else { continue };
        run(c, "insert into donor_consents (donor_id, type, granted, recorded_by, updated_at) values (?, ?, ?, ?, ?) on conflict (donor_id, type) do update set granted = excluded.granted, recorded_by = excluded.recorded_by, updated_at = excluded.updated_at", args![donor, kind, v, by, now()])?;
    }
    Ok(())
}
pub fn create_donor(c: &Connection, mut data: Value, consents: &Map<String, Value>, by: Option<&str>, org: Option<&str>) -> Res<Row> {
    data["donorNo"] = crate::db::next_no(c, "D", "donor")?.into();
    let donor = insert(c, "donors", data)?;
    set_consents(c, donor.s("id"), consents, by)?;
    if let Some(o) = org { insert(c, "donor_organizations", json!({ "donorId": donor.s("id"), "organizationId": o }))?; }
    Ok(donor)
}

pub fn register_patient(c: &mut Ctx) -> Res<Reply> {
    open_registration(c, "allowRegistration")?;
    let f = c.form();
    let a = account(&f);
    f.phone("phone");
    f.done()?;
    let user = add_user(c.c, &a, "PATIENT", None, false)?;
    c.audit("patient.register", "user", Some(user.s("id")), Value::Null)?;
    start_session(c, user.s("id"))?;
    created(Value::Null)
}

pub fn register_organization(c: &mut Ctx) -> Res<Reply> {
    open_registration(c, "allowOrganizationRegistration")?;
    let f = c.form();
    let (org, tz) = (f.child("organization"), f.timezone("timezone"));
    let mut data = org_profile(&org);
    data["type"] = org.pick("type", &crate::domain::ORG_TYPES).into();
    let a = account(&f.child("admin"));
    f.done()?;
    let org = create_org(c.c, data, tz)?;
    let oid = org.s("id");
    let user = add_user(c.c, &a, admin_role(org.s("type")), Some(oid), false)?;
    insert(c.c, "staff", json!({ "userId": user.s("id"), "organizationId": oid, "jobTitle": "Administrator" }))?;
    notify_platform(c.c, &Message::new("PLATFORM", "Organization waiting for approval", format!("{} ({}) registered.", org.s("name"), org.s("city"))).link("/app/admin/organizations?status=PENDING"))?;
    c.audit_for("organization.register", "organization", Some(oid), json!({ "name": org.s("name") }), Some(oid))?;
    start_session(c, user.s("id"))?;
    created(Value::Null)
}

/* Sessions */
const MAX_FAILURES: i64 = 8;
pub fn login(c: &mut Ctx) -> Res<Reply> {
    let f = c.form();
    let (email, password) = (f.email("email"), f.secret("password", "Enter your password."));
    f.done()?;
    let user = one(c.c, &Sql::new("select * from users where lower(email) = ?", args![email]))?;
    let locked = user.as_ref().and_then(|u| u.opt("lockedUntil")).is_some_and(|t| t > now().as_str());
    // An unknown email costs the same time as a wrong password, so it does not reveal which accounts exist.
    let valid = matches(&password, user.as_ref().map_or(c.dummy_hash, |u| u.s("passwordHash")));
    if let Some(u) = user.as_ref().filter(|u| valid && !locked && u.s("status") == "ACTIVE") {
        let uid = u.s("id");
        update(c.c, "users", "id", uid, json!({ "failedLogins": 0, "lockedUntil": null, "lastLoginAt": now() }))?;
        start_session(c, uid)?;
        insert(c.c, "audit_logs", json!({ "action": "auth.login", "entity": "user", "entityId": uid, "userId": uid, "userEmail": u.s("email"), "organizationId": u.v("organizationId") }))?;
        return ok(Value::Null);
    }
    if let Some(u) = user.as_ref().filter(|_| !locked && !valid) {
        let n = u.i("failedLogins") + 1;
        let lock = n >= MAX_FAILURES;
        update(c.c, "users", "id", u.s("id"), if lock { json!({ "failedLogins": 0, "lockedUntil": from_now(Duration::minutes(15)) }) } else { json!({ "failedLogins": n }) })?;
    }
    c.audit_for("auth.login_failed", "user", user.as_ref().map(|u| u.s("id")), Value::Null, user.as_ref().and_then(|u| u.opt("organizationId")))?;
    c.keep = true; // The failed attempt itself has to be saved.
    Err(Fail::new(401, "BAD_CREDENTIALS", "Email or password is incorrect, or the account is locked."))
}
pub fn logout(c: &mut Ctx) -> Res<Reply> {
    if let Some(a) = &c.auth {
        run(c.c, "delete from sessions where token_hash = ?", args![a.token_hash])?;
        c.audit("auth.logout", "user", Some(c.uid()), Value::Null)?;
    }
    c.session = Some(None);
    ok(Value::Null)
}

/* One-time codes: for new staff and forgotten passwords. The program is offline, so a person hands them over. */
const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
fn clean(code: &str) -> String { code.to_uppercase().chars().filter(|c| c.is_ascii_alphanumeric()).map(|c| match c { 'O' => '0', 'I' | 'L' => '1', c => c }).collect() }
/// Creates a code of 80 random bits. Only a hash is stored, so it can be shown once and never again.
pub fn one_time_code(c: &Connection, purpose: &str, mut data: Value) -> Res<Value> {
    let bytes = random::<16>()?;
    let raw: String = bytes.iter().map(|b| ALPHABET[(b & 31) as usize] as char).collect();
    if let Some(user) = data["userId"].as_str() { run(c, "update one_time_tokens set used_at = ? where user_id = ? and purpose = ? and used_at is null", args![now(), user, purpose])?; }
    let expires = from_now(if purpose == "INVITE" { Duration::days(7) } else { Duration::hours(2) });
    data["tokenHash"] = sha(&raw).into();
    data["purpose"] = purpose.into();
    data["expiresAt"] = expires.clone().into();
    insert(c, "one_time_tokens", data)?;
    Ok(json!({ "code": format!("{}-{}-{}-{}", &raw[..4], &raw[4..8], &raw[8..12], &raw[12..]), "expiresAt": expires }))
}
fn read_code(c: &Connection, purpose: &str, f: &Form) -> Res<Row> {
    let code = f.text("token", 100);
    f.done()?;
    one(c, &Sql::new("select * from one_time_tokens where token_hash = ? and purpose = ? and used_at is null and expires_at > ?", args![sha(&clean(&code)), purpose, now()]))?
        .ok_or_else(|| field("token", "This code is wrong, has expired or was already used. Ask for a new one."))
}
fn use_code(c: &Connection, t: &Row) -> Res<()> { run(c, "update one_time_tokens set used_at = ? where token_hash = ?", args![now(), t.s("tokenHash")])?; Ok(()) }

pub fn forgot(c: &mut Ctx) -> Res<Reply> {
    let f = c.form();
    let email = f.email("email");
    f.done()?;
    if let Some(u) = one(c.c, &Sql::new("select * from users where lower(email) = ? and status = 'ACTIVE'", args![email]))? {
        let msg = Message::new("ACCOUNT", "Password reset requested", format!("{} ({}) asked for a password reset. Confirm their identity, then create a reset code.", u.s("fullName"), u.s("email"))).once(format!("reset:{}:{}", u.s("id"), crate::db::today()));
        if let Some(o) = u.opt("organizationId") { notify_org(c.c, o, "org.staff", &msg.clone().link("/app/staff"), Some(u.s("id")))?; }
        notify_platform(c.c, &msg.link(format!("/app/admin/users?q={}", u.s("email").replace('+', "%2B"))))?;
        c.audit_for("auth.reset_requested", "user", Some(u.s("id")), Value::Null, u.opt("organizationId"))?;
    }
    ok(json!({ "emailEnabled": false }))
}
pub fn reset(c: &mut Ctx) -> Res<Reply> {
    let f = c.form();
    let password = f.new_password("password");
    let t = read_code(c.c, "RESET", &f)?;
    update(c.c, "users", "id", t.s("userId"), json!({ "passwordHash": hash(&password)?, "failedLogins": 0, "lockedUntil": null }))?;
    use_code(c.c, &t)?;
    run(c.c, "delete from sessions where user_id = ?", args![t.s("userId")])?;
    c.audit("auth.password_reset", "user", Some(t.s("userId")), Value::Null)?;
    ok(Value::Null)
}
pub fn invite_details(c: &mut Ctx) -> Res<Reply> {
    let t = read_code(c.c, "INVITE", &c.form())?;
    let org = match t.opt("organizationId") { Some(o) => find(c.c, "organizations", o)?, None => None };
    ok(json!({ "email": t.s("email"), "role": t.s("roleCode"), "organization": org.map(|o| o.s("name").to_string()) }))
}
pub fn accept_invite(c: &mut Ctx) -> Res<Reply> {
    let f = c.form();
    let (name, phone, password, license) = (f.text("fullName", 120), f.opt_phone("phone"), f.new_password("password"), f.opt_text("professionalLicense", 80));
    let t = read_code(c.c, "INVITE", &f)?;
    let org = t.opt("organizationId");
    let user = add_user(c.c, &Account { name, email: t.s("email").into(), password, phone }, t.s("roleCode"), org, true)?;
    if let Some(o) = org { insert(c.c, "staff", json!({ "userId": user.s("id"), "organizationId": o, "departmentId": t.v("departmentId"), "professionalLicense": license }))?; }
    use_code(c.c, &t)?;
    c.audit_for("staff.invite_accepted", "user", Some(user.s("id")), json!({ "role": t.s("roleCode") }), org)?;
    start_session(c, user.s("id"))?;
    created(Value::Null)
}

/* Own account */
pub fn profile(c: &mut Ctx) -> Res<Reply> {
    c.me()?;
    let f = c.form();
    let data = json!({ "fullName": f.text("fullName", 120), "phone": f.opt_phone("phone"), "language": f.opt_pick("language", &LANGUAGES, "Choose a language.") });
    f.done()?;
    update(c.c, "users", "id", c.uid(), data)?;
    ok(Value::Null)
}
pub fn change_password(c: &mut Ctx) -> Res<Reply> {
    let hash_now = c.me()?.token_hash.clone();
    let f = c.form();
    let (current, password) = (f.secret("currentPassword", "This is not your current password."), f.new_password("password"));
    f.done()?;
    let user = find(c.c, "users", c.uid())?.ok_or_else(crate::error::denied)?;
    if !matches(&current, user.s("passwordHash")) { return Err(field("currentPassword", "This is not your current password.")) }
    update(c.c, "users", "id", c.uid(), json!({ "passwordHash": hash(&password)? }))?;
    run(c.c, "delete from sessions where user_id = ? and token_hash <> ?", args![c.uid(), hash_now])?;
    c.audit("auth.password_changed", "user", Some(c.uid()), Value::Null)?;
    ok(Value::Null)
}

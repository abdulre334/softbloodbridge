use crate::db::{all, exists, find, insert, one, update, Get, Sql};
use crate::domain::SEXES;
use crate::error::{not_found, Res};
use crate::{args, created, ok, Ctx, Reply};
use serde_json::{json, Value};

fn read(c: &Ctx) -> Res<Value> {
    let f = c.form();
    let v = json!({ "reference": f.text("reference", 60), "fullName": f.text("fullName", 120), "dateOfBirth": f.opt_date("dateOfBirth"), "phone": f.opt_phone("phone"), "bloodGroup": f.opt_group("bloodGroup"), "notes": f.opt_text("notes", 1000), "sex": f.opt_pick("sex", &SEXES, "Choose one of the options.") });
    f.done()?;
    Ok(v)
}
pub fn list(c: &mut Ctx) -> Res<Reply> {
    c.need(&["patients.view"])?;
    let f = c.filters();
    let (group, p) = (f.opt_group("bloodGroup"), c.paging(&f)?);
    let q = Sql::new("select * from patients p where p.organization_id = ?", args![c.org()?]).when(&group, " and p.blood_group = ?").when(&p.q, " and (has(p.full_name, ?) or has(p.reference, ?) or has(p.phone, ?))");
    c.list(q, &p, &[("reference", "reference"), ("name", "full_name"), ("group", "blood_group"), ("born", "date_of_birth")], "created_at desc, id")
}
pub fn show(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["patients.view"])?;
    let mut row = one(c.c, &Sql::new("select * from patients where id = ? and organization_id = ?", args![id, c.org()?]))?.ok_or_else(|| not_found("Patient"))?;
    row.insert("requests".into(), json!(all(c.c, &Sql::new("select id, request_no, status, priority, created_at from blood_requests where patient_id = ? and requester_org_id = ? order by created_at desc", args![id, c.org()?]))?));
    // Opening an identifiable patient record leaves a trace.
    c.audit("patient.view", "patient", Some(id), Value::Null)?;
    ok(row)
}
pub fn create(c: &mut Ctx) -> Res<Reply> {
    c.need(&["patients.manage"])?;
    let mut data = read(c)?;
    data["organizationId"] = c.org()?.into();
    data["isDemo"] = c.org_row()?.b("isDemo").into();
    let row = insert(c.c, "patients", data)?;
    c.audit("patient.create", "patient", Some(row.s("id")), Value::Null)?;
    created(row)
}
pub fn edit(c: &mut Ctx, id: &str) -> Res<Reply> {
    c.need(&["patients.manage"])?;
    let data = read(c)?;
    if !exists(c.c, "select 1 from patients where id = ? and organization_id = ?", args![id, c.org()?])? { return Err(not_found("Patient")) }
    update(c.c, "patients", "id", id, data)?;
    c.audit("patient.update", "patient", Some(id), Value::Null)?;
    ok(find(c.c, "patients", id)?.unwrap_or_default())
}

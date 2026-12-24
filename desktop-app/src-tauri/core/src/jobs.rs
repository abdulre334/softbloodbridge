//! Housekeeping at startup and every hour. Each alert has a key, so repeats are harmless.
use crate::db::{all, count, from_now, now, run as exec, today, Get, Sql};
use crate::error::Res;
use crate::inventory::{alert_low, change, close_reservation, Why};
use crate::notify::{org as notify_org, users as notify_users, Message};
use crate::{args, requests};
use chrono::Duration;
use rusqlite::Connection;
use std::collections::BTreeMap;

pub fn run(c: &Connection) -> Res<()> {
    let mut expired: BTreeMap<String, i64> = BTreeMap::new();
    for u in all(c, &Sql::new("select * from blood_units where status in ('QUARANTINED','AVAILABLE','RESERVED') and expires_at <= ?", args![now()]))? {
        close_reservation(c, u.s("id"))?;
        change(c, &u, "EXPIRED", "EXPIRED", None, Why::say("Passed its expiry date"))?;
        *expired.entry(u.s("organizationId").into()).or_default() += 1;
    }
    for (org, n) in expired {
        notify_org(c, &org, "inventory.manage", &Message::new("EXPIRING", format!("{n} {} expired", if n == 1 { "unit has" } else { "units have" }), "Remove them from storage and record the disposal.").link("/app/inventory?view=units&status=EXPIRED"), None)?;
    }
    requests::expire_reservations(c)?;

    for o in all(c, &Sql::new("select o.id, s.expiry_warning_days as days from organizations o join organization_settings s on s.organization_id = o.id where o.status = 'ACTIVE' and o.type in ('HOSPITAL','BLOOD_BANK')", vec![]))? {
        let (org, days) = (o.s("id"), o.i("days"));
        alert_low(c, org, None)?;
        let n = count(c, &Sql::new("select count(*) from blood_units where organization_id = ? and status = 'AVAILABLE' and expires_at > ? and expires_at < ?", args![org, now(), from_now(Duration::days(days))]))?;
        if n > 0 { notify_org(c, org, "inventory.manage", &Message::new("EXPIRING", format!("{n} unit(s) expire within {days} days"), "Use or transfer them first.").link(format!("/app/inventory?view=units&expiringDays={days}")).once(format!("expiring:{}", today())), None)?; }
    }
    // Donors who asked for reminders hear from us once per donation, after the interval has passed.
    for d in all(c, &Sql::new("select d.user_id, d.last_donation_at as last from donors d join donor_consents k on k.donor_id = d.id and k.type = 'DONATION_REMINDERS' and k.granted where d.user_id is not null and d.availability = 'AVAILABLE' and (d.deferred_until is null or d.deferred_until <= ?)
        and date(d.last_donation_at, '+' || coalesce((select max(s.donation_interval_days) from donor_organizations l join organization_settings s on s.organization_id = l.organization_id where l.donor_id = d.id), 90) || ' days') <= ?", args![today(), today()]))? {
        notify_users(c, [d.s("userId").to_string()], &Message::new("REMINDER", "You may be able to donate again", "Enough time has passed since your last donation. Staff will check your eligibility when you visit.").link("/app").once(format!("reminder:{}", d.s("last"))), None)?;
    }
    exec(c, "delete from sessions where expires_at < ?", args![now()])?;
    exec(c, "delete from one_time_tokens where expires_at < ?", args![from_now(-Duration::days(30))])?;
    Ok(())
}

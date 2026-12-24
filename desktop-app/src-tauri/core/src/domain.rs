//! Vocabulary and medical reference rules. The interface has the same lists in shared/domain.ts; a test compares them.
use crate::db::{exists, insert, run};
use crate::error::Res;
use rusqlite::Connection;
use serde_json::json;

pub const BLOOD_GROUPS: [&str; 8] = ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"];
pub const COMPONENTS: [&str; 4] = ["WHOLE_BLOOD", "RED_CELLS", "PLASMA", "PLATELETS"];
pub const SHELF_LIFE: [(&str, i64); 4] = [("WHOLE_BLOOD", 35), ("RED_CELLS", 42), ("PLASMA", 365), ("PLATELETS", 5)];
pub const TEST_TYPES: [&str; 6] = ["ABO_RH", "HIV", "HBSAG", "HCV", "SYPHILIS", "MALARIA"];
pub const PRIORITIES: [&str; 3] = ["ROUTINE", "URGENT", "EMERGENCY"];
pub const ORG_TYPES: [&str; 4] = ["HOSPITAL", "BLOOD_BANK", "LABORATORY", "NGO"];
pub const OPEN_STATUSES: [&str; 4] = ["PENDING", "UNDER_REVIEW", "APPROVED", "PARTIALLY_FULFILLED"];
pub const CONSENTS: [&str; 5] = ["DATA_PROCESSING", "SEARCH_LISTING", "SHARE_PHONE", "SHARE_EMAIL", "DONATION_REMINDERS"];
pub const DATE_FORMATS: [&str; 4] = ["d MMM yyyy", "dd/MM/yyyy", "MM/dd/yyyy", "yyyy-MM-dd"];
pub const LANGUAGES: [&str; 3] = ["en", "ur", "es"];
pub const SEXES: [&str; 3] = ["FEMALE", "MALE", "OTHER"];

pub const ROLES: [(&str, &str); 11] = [
    ("SUPER_ADMIN", "Super administrator"),
    ("HOSPITAL_ADMIN", "Hospital administrator"),
    ("BLOOD_BANK_ADMIN", "Blood bank administrator"),
    ("ORG_ADMIN", "Organization administrator"),
    ("BLOOD_BANK_MANAGER", "Blood bank manager"),
    ("DOCTOR", "Doctor"),
    ("MEDICAL_STAFF", "Medical staff"),
    ("LAB_TECHNICIAN", "Laboratory technician"),
    ("RECEPTIONIST", "Receptionist"),
    ("DONOR", "Registered blood donor"),
    ("PATIENT", "Patient"),
];
pub const PERMISSIONS: [(&str, &str); 30] = [
    ("platform.organizations", "Approve, suspend and manage organizations"),
    ("platform.users", "Manage every user account"),
    ("platform.settings", "Change platform settings"),
    ("platform.security", "View platform audit log and edit role permissions"),
    ("platform.stats", "View system-wide statistics"),
    ("platform.messages", "Read messages sent through the contact page"),
    ("org.profile", "Edit the organization profile, departments and settings"),
    ("org.staff", "Invite and manage staff"),
    ("org.audit", "View the organization audit log"),
    ("donors.view", "View the organization’s donors"),
    ("donors.manage", "Register and edit donors"),
    ("donors.review", "Record screening and eligibility decisions"),
    ("donors.search", "Search donors who agreed to be listed"),
    ("donations.record", "Record blood collections"),
    ("inventory.view", "View blood units and stock"),
    ("inventory.manage", "Separate, move, quarantine and discard units"),
    ("inventory.release", "Authorize clinical release of tested units"),
    ("inventory.issue", "Record crossmatch and issue units"),
    ("lab.view", "View laboratory records"),
    ("lab.record", "Record laboratory results"),
    ("lab.verify", "Verify laboratory results"),
    ("requests.view", "View blood requests"),
    ("requests.create", "Create blood requests"),
    ("requests.review", "Review, approve and reject requests"),
    ("requests.allocate", "Reserve units against requests"),
    ("transfers.view", "View transfers"),
    ("transfers.manage", "Dispatch and receive transfers"),
    ("patients.view", "View patient records"),
    ("patients.manage", "Create and edit patient records"),
    ("reports.view", "View and export reports"),
];
/// Written to the database once per role. A super administrator can change them later.
pub fn default_permissions(role: &str) -> &'static [&'static str] {
    match role {
        "SUPER_ADMIN" => &["platform.organizations", "platform.users", "platform.settings", "platform.security", "platform.stats", "platform.messages"],
        "HOSPITAL_ADMIN" => &["org.profile", "org.staff", "org.audit", "donors.view", "donors.manage", "donors.search", "requests.view", "requests.create", "reports.view", "inventory.view", "inventory.manage", "inventory.issue", "requests.review", "requests.allocate", "transfers.view", "transfers.manage", "patients.view", "patients.manage", "lab.view"],
        "BLOOD_BANK_ADMIN" => &["org.profile", "org.staff", "org.audit", "donors.view", "donors.manage", "donors.search", "requests.view", "requests.create", "reports.view", "donations.record", "inventory.view", "inventory.manage", "inventory.release", "inventory.issue", "requests.review", "requests.allocate", "transfers.view", "transfers.manage", "lab.view"],
        "ORG_ADMIN" => &["org.profile", "org.staff", "org.audit", "donors.view", "donors.manage", "donors.search", "requests.view", "requests.create", "reports.view", "lab.view"],
        "BLOOD_BANK_MANAGER" => &["donors.view", "donors.manage", "donors.review", "donors.search", "donations.record", "inventory.view", "inventory.manage", "inventory.release", "inventory.issue", "lab.view", "requests.view", "requests.create", "requests.review", "requests.allocate", "transfers.view", "transfers.manage", "reports.view"],
        "DOCTOR" => &["donors.view", "donors.review", "donors.search", "inventory.view", "inventory.release", "inventory.issue", "lab.view", "requests.view", "requests.create", "requests.review", "patients.view", "patients.manage", "transfers.view", "reports.view"],
        "MEDICAL_STAFF" => &["donors.view", "donors.manage", "donors.review", "donors.search", "donations.record", "inventory.view", "inventory.issue", "requests.view", "requests.create", "patients.view", "transfers.view"],
        "LAB_TECHNICIAN" => &["lab.view", "lab.record", "lab.verify", "inventory.view"],
        "RECEPTIONIST" => &["donors.view", "donors.manage", "requests.view", "requests.create", "patients.view", "patients.manage"],
        _ => &[],
    }
}

pub fn admin_role(org_type: &str) -> &'static str { match org_type { "HOSPITAL" => "HOSPITAL_ADMIN", "BLOOD_BANK" => "BLOOD_BANK_ADMIN", _ => "ORG_ADMIN" } }
/// Which staff roles each organization type can hand out.
pub fn roles_for(org_type: &str) -> &'static [&'static str] {
    match org_type {
        "HOSPITAL" => &["HOSPITAL_ADMIN", "BLOOD_BANK_MANAGER", "DOCTOR", "MEDICAL_STAFF", "LAB_TECHNICIAN", "RECEPTIONIST"],
        "BLOOD_BANK" => &["BLOOD_BANK_ADMIN", "BLOOD_BANK_MANAGER", "DOCTOR", "MEDICAL_STAFF", "LAB_TECHNICIAN", "RECEPTIONIST"],
        "LABORATORY" => &["ORG_ADMIN", "LAB_TECHNICIAN", "RECEPTIONIST"],
        _ => &["ORG_ADMIN", "MEDICAL_STAFF", "RECEPTIONIST"],
    }
}

/// ABO/Rh compatibility used only to SUGGEST units. It never approves a transfusion:
/// crossmatching and qualified medical review are always required.
fn red_cell_donors(recipient: &str) -> &'static [&'static str] {
    match recipient {
        "O-" => &["O-"], "O+" => &["O+", "O-"], "A-" => &["A-", "O-"], "A+" => &["A+", "A-", "O+", "O-"], "B-" => &["B-", "O-"], "B+" => &["B+", "B-", "O+", "O-"],
        "AB-" => &["AB-", "A-", "B-", "O-"], "AB+" => &["AB+", "AB-", "A+", "A-", "B+", "B-", "O+", "O-"], _ => &[],
    }
}
pub fn abo(group: &str) -> &str { group.trim_end_matches(['+', '-']) }
/// Blood groups to consider for a recipient, identical group first.
pub fn suggested(recipient: &str, component: &str) -> Vec<&'static str> {
    let own = abo(recipient);
    let list: Vec<&'static str> = match component {
        // Whole blood carries both red cells and plasma, so only the same ABO group is suggested.
        "WHOLE_BLOOD" => red_cell_donors(recipient).iter().copied().filter(|g| abo(g) == own).collect(),
        "RED_CELLS" => red_cell_donors(recipient).to_vec(),
        _ => BLOOD_GROUPS.iter().copied().filter(|g| match own { "O" => true, "A" => ["A", "AB"].contains(&abo(g)), "B" => ["B", "AB"].contains(&abo(g)), _ => abo(g) == "AB" }).collect(),
    };
    let mut out: Vec<&'static str> = list.iter().copied().filter(|g| *g == recipient).collect();
    out.extend(list.iter().copied().filter(|g| *g != recipient));
    out
}

const COUNTRIES: &str = "AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI CV KH CM CA CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KP KR KW KG LA LV LB LS LR LY LI LT LU MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG MK NO OM PK PW PS PA PG PY PE PH PL PT QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW HK MO PR XK";
pub fn is_country(code: &str) -> bool { code.len() == 2 && COUNTRIES.split(' ').any(|c| c == code) }

/// Turns UNDER_REVIEW into "Under review".
pub fn label(value: &str) -> String {
    match value {
        "RED_CELLS" => "Red blood cells".into(), "HIV" => "HIV".into(),
        _ => { let mut s = value.to_lowercase().replace('_', " "); if let Some(c) = s.get_mut(0..1) { c.make_ascii_uppercase(); } s }
    }
}
pub fn low(value: &str) -> String { value.to_lowercase().replace('_', " ") }

pub fn reference_data(c: &Connection) -> Res<()> {
    for (code, description) in PERMISSIONS { run(c, "insert into permissions (code, description) values (?, ?) on conflict do nothing", crate::args![code, description])?; }
    for (code, name) in ROLES {
        if exists(c, "select 1 from roles where code = ?", crate::args![code])? { continue }
        insert(c, "roles", json!({ "code": code, "name": name }))?;
        for p in default_permissions(code) { run(c, "insert into role_permissions (role_code, permission_code) values (?, ?)", crate::args![code, p])?; }
    }
    for g in BLOOD_GROUPS { run(c, "insert into blood_groups (code, abo, rh) values (?, ?, ?) on conflict do nothing", crate::args![g, abo(g), if g.ends_with('+') { "POSITIVE" } else { "NEGATIVE" }])?; }
    for (code, days) in SHELF_LIFE { run(c, "insert into blood_components (code, name, default_shelf_life_days) values (?, ?, ?) on conflict do nothing", crate::args![code, label(code), days])?; }
    Ok(())
}

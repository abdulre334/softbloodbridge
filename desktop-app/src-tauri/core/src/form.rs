//! Input rules. Each reader notes a problem for its field and carries on, so a form shows every mistake at once.
use crate::domain::{is_country, BLOOD_GROUPS, COMPONENTS};
use crate::error::{Fail, Res};
use chrono::NaiveDate;
use serde_json::{Map, Value};
use std::cell::RefCell;
use std::collections::BTreeMap;
use std::rc::Rc;

const REQUIRED: &str = "This field is required.";
const CHOOSE: &str = "Choose one of the options.";

pub struct Form { data: Map<String, Value>, prefix: String, errors: Rc<RefCell<BTreeMap<String, String>>> }

impl Form {
    pub fn new(data: &Value) -> Self { Self { data: data.as_object().cloned().unwrap_or_default(), prefix: String::new(), errors: Rc::default() } }
    pub fn err(&self, key: &str, message: impl Into<String>) { self.errors.borrow_mut().entry(format!("{}{key}", self.prefix)).or_insert(message.into()); }
    pub fn done(&self) -> Res<()> {
        let fields = self.errors.borrow().clone();
        if fields.is_empty() { return Ok(()) }
        Err(Fail { fields, ..Fail::new(400, "VALIDATION", "Check the highlighted fields.") })
    }
    fn raw(&self, key: &str) -> Option<&Value> { self.data.get(key).filter(|v| !v.is_null()) }
    fn str(&self, key: &str) -> Option<String> {
        match self.raw(key)? { Value::String(s) => Some(s.trim().to_string()).filter(|s| !s.is_empty()), Value::Number(n) => Some(n.to_string()), _ => { self.err(key, "This is not text."); None } }
    }
    fn need<T: Default>(&self, key: &str, v: Option<T>) -> T { v.unwrap_or_else(|| { self.err(key, REQUIRED); T::default() }) }

    pub fn opt_text(&self, key: &str, max: usize) -> Option<String> {
        let s = self.str(key)?;
        if s.chars().count() > max { self.err(key, format!("Use at most {max} characters.")); }
        Some(s)
    }
    pub fn text(&self, key: &str, max: usize) -> String { let v = self.opt_text(key, max); self.need(key, v) }
    pub fn number(&self, key: &str, min: f64, max: f64) -> Option<f64> {
        let s = self.str(key)?;
        match s.parse::<f64>() {
            Ok(n) if n.is_finite() && n >= min && n <= max => Some(n),
            Ok(n) if n.is_finite() => { self.err(key, format!("Enter a number from {min} to {max}.")); None }
            _ => { self.err(key, "Enter a number."); None }
        }
    }
    pub fn opt_int(&self, key: &str, min: i64, max: i64) -> Option<i64> {
        let n = self.number(key, min as f64, max as f64)?;
        if n.fract() != 0.0 { self.err(key, "Enter a whole number."); }
        Some(n as i64)
    }
    pub fn int(&self, key: &str, min: i64, max: i64) -> i64 { let v = self.opt_int(key, min, max); if v.is_none() { self.err(key, REQUIRED); } v.unwrap_or(min) }
    pub fn opt_uuid(&self, key: &str) -> Option<String> {
        let s = self.str(key)?;
        if uuid::Uuid::try_parse(&s).is_err() { self.err(key, CHOOSE); return None }
        Some(s.to_lowercase())
    }
    pub fn uuid(&self, key: &str) -> String { let v = self.opt_uuid(key); if v.is_none() { self.err(key, CHOOSE); } v.unwrap_or_default() }
    pub fn uuids(&self, key: &str, max: usize, empty: &str) -> Vec<String> {
        let list: Vec<String> = self.raw(key).and_then(Value::as_array).map(|a| a.iter().filter_map(|v| v.as_str()).filter(|s| uuid::Uuid::try_parse(s).is_ok()).map(str::to_lowercase).collect()).unwrap_or_default();
        if list.is_empty() || list.len() != self.raw(key).and_then(Value::as_array).map_or(0, Vec::len) { self.err(key, empty); }
        if list.len() > max { self.err(key, format!("Choose at most {max}.")); }
        list
    }
    pub fn opt_date(&self, key: &str) -> Option<String> {
        let s = self.str(key)?;
        if s.len() != 10 || NaiveDate::parse_from_str(&s, "%Y-%m-%d").is_err() { self.err(key, "Choose a valid date."); return None }
        Some(s)
    }
    pub fn date(&self, key: &str) -> String { let v = self.opt_date(key); self.need(key, v) }
    /// A moment in time, returned as UTC text.
    pub fn time(&self, key: &str) -> String {
        let s = self.str(key);
        match s.as_deref().and_then(crate::db::parse_time) { Some(t) => crate::db::iso(t), None => { self.err(key, "Choose a valid date and time."); crate::db::now() } }
    }
    pub fn opt_email(&self, key: &str) -> Option<String> {
        let s = self.str(key)?.to_lowercase();
        let ok = s.len() <= 200 && s.split_once('@').is_some_and(|(a, b)| !a.is_empty() && a.len() <= 64 && b.contains('.') && !b.contains('@') && !b.starts_with('.') && !b.ends_with('.') && !b.contains("..") && b.chars().all(|c| c.is_alphanumeric() || c == '.' || c == '-') && a.chars().all(|c| !c.is_whitespace() && !"<>()[],;:\\\"".contains(c)));
        if !ok { self.err(key, "Enter a valid email address."); }
        Some(s)
    }
    pub fn email(&self, key: &str) -> String { let v = self.opt_email(key); self.need(key, v) }
    pub fn opt_phone(&self, key: &str) -> Option<String> {
        let s = self.str(key)?;
        let rest = s.strip_prefix('+').unwrap_or(&s);
        if !(6..=24).contains(&rest.len()) || !rest.chars().all(|c| c.is_ascii_digit() || " ()./-".contains(c)) { self.err(key, "Enter a valid phone number, for example +92 300 1234567."); }
        Some(s)
    }
    pub fn phone(&self, key: &str) -> String { let v = self.opt_phone(key); self.need(key, v) }
    pub fn opt_url(&self, key: &str) -> Option<String> {
        let s = self.opt_text(key, 300)?;
        let host = s.strip_prefix("https://").or_else(|| s.strip_prefix("http://")).unwrap_or("");
        if host.is_empty() || host.starts_with('/') || s.chars().any(|c| c.is_whitespace() || "<>\"'".contains(c)) { self.err(key, "Use a full address such as https://example.org."); }
        Some(s)
    }
    pub fn opt_pick(&self, key: &str, options: &[&str], message: &str) -> Option<String> {
        let s = self.str(key)?;
        if !options.contains(&s.as_str()) { self.err(key, message); return None }
        Some(s)
    }
    pub fn pick(&self, key: &str, options: &[&str]) -> String { let v = self.opt_pick(key, options, CHOOSE); if v.is_none() { self.err(key, CHOOSE); } v.unwrap_or_default() }
    pub fn country(&self, key: &str) -> String { let v = self.opt_country(key); if v.is_none() { self.err(key, "Choose a country."); } v.unwrap_or_default() }
    pub fn opt_country(&self, key: &str) -> Option<String> { let s = self.str(key)?; if !is_country(&s) { self.err(key, "Choose a country."); return None } Some(s) }
    pub fn opt_group(&self, key: &str) -> Option<String> { self.opt_pick(key, &BLOOD_GROUPS, "Choose a blood group.") }
    pub fn group(&self, key: &str) -> String { let v = self.opt_group(key); if v.is_none() { self.err(key, "Choose a blood group."); } v.unwrap_or_default() }
    pub fn opt_component(&self, key: &str) -> Option<String> { self.opt_pick(key, &COMPONENTS, "Choose a component.") }
    pub fn component(&self, key: &str) -> String { let v = self.opt_component(key); if v.is_none() { self.err(key, "Choose a component."); } v.unwrap_or_default() }
    pub fn opt_flag(&self, key: &str) -> Option<bool> {
        match self.raw(key)? { Value::Bool(b) => Some(*b), Value::String(s) if s == "true" => Some(true), Value::String(s) if s == "false" => Some(false), _ => { self.err(key, CHOOSE); None } }
    }
    pub fn flag(&self, key: &str) -> bool { let v = self.opt_flag(key); self.need(key, v) }
    pub fn flag_or(&self, key: &str, default: bool) -> bool { self.opt_flag(key).unwrap_or(default) }
    /// A box the person has to tick.
    pub fn confirm(&self, key: &str, message: &str) { if self.data.get(key) != Some(&Value::Bool(true)) { self.err(key, message); } }
    pub fn new_password(&self, key: &str) -> String {
        let Some(s) = self.raw(key).and_then(Value::as_str) else { self.err(key, REQUIRED); return String::new() };
        if s.chars().count() < 10 { self.err(key, "Use at least 10 characters."); }
        if s.chars().count() > 200 { self.err(key, "Use at most 200 characters."); }
        if !s.chars().any(char::is_alphabetic) { self.err(key, "Include at least one letter."); }
        if !s.chars().any(|c| c.is_ascii_digit()) { self.err(key, "Include at least one number."); }
        s.into()
    }
    pub fn secret(&self, key: &str, message: &str) -> String {
        let s = self.raw(key).and_then(Value::as_str).unwrap_or("");
        if s.is_empty() || s.len() > 800 { self.err(key, message); }
        s.into()
    }
    pub fn timezone(&self, key: &str) -> Option<String> {
        let s = self.str(key)?;
        if s.parse::<chrono_tz::Tz>().is_err() { self.err(key, "Choose a valid time zone."); return None }
        Some(s)
    }
    /// A nested object, such as `organization` in a registration form.
    pub fn child(&self, key: &str) -> Form {
        Form { data: self.raw(key).and_then(Value::as_object).cloned().unwrap_or_default(), prefix: format!("{}{key}.", self.prefix), errors: self.errors.clone() }
    }
    pub fn list(&self, key: &str, max: usize, empty: &str) -> Vec<Form> {
        let items = self.raw(key).and_then(Value::as_array).cloned().unwrap_or_default();
        if items.is_empty() && !empty.is_empty() { self.err(key, empty); }
        if items.len() > max { self.err(key, format!("Use at most {max}.")); }
        items.iter().take(max).enumerate().map(|(i, v)| Form { data: v.as_object().cloned().unwrap_or_default(), prefix: format!("{}{key}.{i}.", self.prefix), errors: self.errors.clone() }).collect()
    }
    pub fn picks(&self, key: &str, options: &[&str]) -> Vec<String> {
        let mut out: Vec<String> = Vec::new();
        for v in self.raw(key).and_then(Value::as_array).into_iter().flatten() {
            match v.as_str() { Some(s) if options.contains(&s) => if !out.iter().any(|o| o == s) { out.push(s.into()) }, _ => self.err(key, CHOOSE) }
        }
        out
    }
}

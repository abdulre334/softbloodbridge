//! CSV and PDF files for reports. The PDF writer covers one job: an A4 landscape table in the built-in Helvetica font.
use crate::db::{now, Get, Row};
use serde_json::Value;

pub struct Column { pub key: &'static str, pub label: &'static str, pub width: f64 }
pub struct Table<'a> { pub title: &'a str, pub subtitle: &'a str, pub columns: &'a [Column], pub rows: &'a [Row] }

fn cell(v: &Value) -> String { match v { Value::Null => String::new(), Value::String(s) => s.clone(), other => other.to_string() } }

pub fn csv(t: &Table) -> Vec<u8> {
    let quote = |v: &Value| {
        let mut s = cell(v);
        // Stop spreadsheet programs from running a value as a formula.
        if v.is_string() && s.starts_with(['=', '+', '-', '@', '\t', '\r']) && s.parse::<f64>().is_err() { s.insert(0, '\''); }
        if s.contains(['"', ',', '\r', '\n']) { format!("\"{}\"", s.replace('"', "\"\"")) } else { s }
    };
    // The mark at the start makes Excel read UTF-8 correctly.
    let mut out = String::from("\u{feff}");
    out += &t.columns.iter().map(|c| quote(&c.label.into())).collect::<Vec<_>>().join(",");
    out += "\r\n";
    for r in t.rows { out += &t.columns.iter().map(|c| quote(r.v(c.key))).collect::<Vec<_>>().join(","); out += "\r\n"; }
    out.into_bytes()
}

/// Helvetica character widths for codes 32 to 126, in thousandths of the font size.
const WIDTHS: [u16; 95] = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
fn width(s: &[u8], size: f64) -> f64 { s.iter().map(|b| WIDTHS.get((*b as usize).wrapping_sub(32)).copied().unwrap_or(556) as f64).sum::<f64>() * size / 1000.0 }
/// The built-in fonts cover Western European letters. Other scripts become "?" here and export best as CSV.
fn latin(s: &str) -> Vec<u8> { s.chars().map(|c| match c { ' '..='~' | '\u{a0}'..='\u{ff}' => c as u32 as u8, '\u{2013}' => 150, '\u{2014}' => 151, '\u{2018}' => 145, '\u{2019}' => 146, _ => b'?' }).collect() }
fn fit(s: &str, size: f64, room: f64) -> Vec<u8> {
    let mut b = latin(s);
    if width(&b, size) <= room { return b }
    while !b.is_empty() && width(&b, size) + 0.834 * size > room { b.pop(); }
    b.extend(b"...");
    b
}

const W: f64 = 841.89;
const H: f64 = 595.28;
const LEFT: f64 = 36.0;
struct Sheet(Vec<u8>);
impl Sheet {
    fn rect(&mut self, y: f64, h: f64, color: &str) { self.0.extend(format!("{color} rg {LEFT} {:.2} {:.2} {h} re f\n", H - y - h, W - 2.0 * LEFT).bytes()); }
    fn text(&mut self, x: f64, y: f64, font: &str, size: f64, color: &str, s: &[u8]) {
        self.0.extend(format!("BT {color} rg /{font} {size} Tf {x:.2} {:.2} Td (", H - y - size * 0.76).bytes());
        for b in s { if b"()\\".contains(b) { self.0.push(b'\\'); } self.0.push(*b); }
        self.0.extend(b") Tj ET\n");
    }
}
const NAVY: &str = "0.055 0.122 0.2";
const GREY: &str = "0.36 0.42 0.5";
const INK: &str = "0.12 0.16 0.23";
const WHITE: &str = "1 1 1";
const PALE: &str = "0.955 0.965 0.98";

pub fn pdf(t: &Table, owner: &str) -> Vec<u8> {
    let unit = (W - 2.0 * LEFT) / t.columns.iter().map(|c| c.width).sum::<f64>();
    let head = |s: &mut Sheet, y: f64| {
        s.rect(y, 20.0, NAVY);
        let mut x = LEFT;
        for c in t.columns { s.text(x + 5.0, y + 6.5, "B", 8.0, WHITE, &fit(c.label, 8.6, c.width * unit - 10.0)); x += c.width * unit; }
    };
    let mut pages = vec![Sheet(Vec::new())];
    let first = &mut pages[0];
    first.text(LEFT, 36.0, "B", 17.0, NAVY, &latin(t.title));
    first.text(LEFT, 60.0, "R", 9.0, GREY, &latin(&[owner, t.subtitle].iter().filter(|s| !s.is_empty()).copied().collect::<Vec<_>>().join("  |  ")));
    let mut y = 84.0;
    head(first, y);
    y += 20.0;
    for (n, r) in t.rows.iter().enumerate() {
        if y + 18.0 > H - 54.0 { let mut s = Sheet(Vec::new()); head(&mut s, 36.0); pages.push(s); y = 56.0; }
        let Some(s) = pages.last_mut() else { break };
        if n % 2 == 1 { s.rect(y, 18.0, PALE); }
        let mut x = LEFT;
        for c in t.columns { s.text(x + 5.0, y + 5.5, "R", 8.0, INK, &fit(&cell(r.v(c.key)), 8.0, c.width * unit - 10.0)); x += c.width * unit; }
        y += 18.0;
    }
    if t.rows.is_empty() { pages[0].text(LEFT, y + 12.0, "R", 10.0, GREY, b"No records match these filters."); }
    let (stamp, total) = (now()[..16].replace('T', " "), pages.len());
    for (i, s) in pages.iter_mut().enumerate() {
        let foot = latin(&format!("SoftBloodBridge  |  Generated {stamp} UTC  |  Page {} of {total}", i + 1));
        let x = (W - width(&foot, 8.0)) / 2.0;
        s.text(x, H - 30.0, "R", 8.0, GREY, &foot);
    }
    // 1 catalog, 2 page list, 3 and 4 fonts, 5 information, then a page and its content for each sheet.
    let mut objects: Vec<Vec<u8>> = vec![
        b"<< /Type /Catalog /Pages 2 0 R >>".to_vec(),
        format!("<< /Type /Pages /Count {total} /Kids [{}] >>", (0..total).map(|i| format!("{} 0 R", 6 + i * 2)).collect::<Vec<_>>().join(" ")).into_bytes(),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>".to_vec(),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>".to_vec(),
        format!("<< /Title ({}) /Producer (SoftBloodBridge) >>", t.title).into_bytes(),
    ];
    for (i, s) in pages.into_iter().enumerate() {
        objects.push(format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {W} {H}] /Resources << /Font << /R 3 0 R /B 4 0 R >> >> /Contents {} 0 R >>", 7 + i * 2).into_bytes());
        let mut o = format!("<< /Length {} >>\nstream\n", s.0.len()).into_bytes();
        o.extend(s.0);
        o.extend(b"\nendstream");
        objects.push(o);
    }
    let mut out = b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n".to_vec();
    let mut at = Vec::new();
    for (i, o) in objects.iter().enumerate() { at.push(out.len()); out.extend(format!("{} 0 obj\n", i + 1).bytes()); out.extend(o); out.extend(b"\nendobj\n"); }
    let start = out.len();
    out.extend(format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1).bytes());
    for a in at { out.extend(format!("{a:010} 00000 n \n").bytes()); }
    out.extend(format!("trailer\n<< /Size {} /Root 1 0 R /Info 5 0 R >>\nstartxref\n{start}\n%%EOF\n", objects.len() + 1).bytes());
    out
}

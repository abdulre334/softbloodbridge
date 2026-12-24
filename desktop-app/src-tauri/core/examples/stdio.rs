//! Test driver, not part of the program: reads one JSON request per line and prints one JSON answer per line.
//! The API tests in desktop-app/tests use it to check the same core that the window uses.
use base64::Engine;
use sbb_core::{db, App, Reply};
use serde_json::{json, Value};
use std::io::{BufRead, Write};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args().skip(1);
    let path = std::path::PathBuf::from(args.next().ok_or("usage: stdio <database file> [limits]")?);
    let open = |p: &std::path::Path| App::open(p).map_err(|e| format!("{e:?}"));
    let mut app = open(&path)?;
    if args.next().is_none() { app = app.without_limits(); }
    let mut out = std::io::stdout().lock();
    for line in std::io::stdin().lock().lines() {
        let q: Value = serde_json::from_str(&line?)?;
        let text = |k: &str| q[k].as_str().unwrap_or("");
        let file = |k: &str| std::path::PathBuf::from(text(k));
        let plain = |r: sbb_core::error::Res<Value>| match r { Ok(v) => json!({ "status": 200, "body": v }), Err(e) => json!({ "status": e.status, "body": e.body(), "problem": e.internal }) };
        let answer = match text("op") {
            "sql" => plain(db::all(app.connection(), &db::Sql { text: text("text").into(), args: q["args"].as_array().into_iter().flatten().map(db::Bind::bind).collect() }).map(|r| json!(r))),
            "jobs" => plain(app.run_jobs().map(|()| Value::Null)),
            "demo" => plain(app.load_demo().map(|()| Value::Null)),
            "backup" => plain(app.backup(&file("file")).map(|()| Value::Null)),
            "daily" => plain(app.daily_backup(&file("file"), 3).map(|p| json!(p))),
            "check" => plain(sbb_core::backup::check(&file("file"))),
            "restore" => plain(app.restore(&file("file"), &file("safety")).map(|p| json!(p))),
            "reopen" => { app.close(); plain(App::open(&path).map(|a| { app = a.without_limits(); Value::Null })) }
            _ => {
                let o = app.handle(q["session"].as_str(), text("method"), text("path"), q["body"].clone());
                let session = o.session.map(|s| json!({ "token": s }));
                match o.reply {
                    Reply::Json(status, body) => json!({ "status": status, "body": body, "session": session, "problem": o.problem }),
                    Reply::File { mime, name, data } => json!({ "status": 200, "file": base64::engine::general_purpose::STANDARD.encode(data), "mime": mime, "name": name }),
                }
            }
        };
        writeln!(out, "{}", json!({ "id": q["id"], "answer": answer }))?;
        out.flush()?;
    }
    Ok(())
}

---
title: Architecture
description: How the window, the Rust core and the database fit together.
order: 10
audience: developer
---

```text
SoftBloodBridge.exe
├─ Window (WebView2)          React, TypeScript        desktop-app/src
│    invoke("api", …)         no network, no file access
├─ Shell                      Rust, Tauri 2            desktop-app/src-tauri/src
│    session token, dialogs, backups, log
└─ Core                       Rust library             desktop-app/src-tauri/core
     permissions, rules, SQL  →  SQLite file in %LOCALAPPDATA%
```

There is no server and no open port. The page calls nine commands, listed in `src-tauri/build.rs` and allowed in `capabilities/main.json`. Everything else is refused.

## Core

`App::handle(session, method, path, body)` answers one request. Each request runs in one SQLite transaction, so a failed step leaves nothing behind. Every handler starts with a permission check, and every query on an organization's records filters by the caller's organization. A record of somebody else answers "not found".

| File | Holds |
|---|---|
| `db.rs` | Connection, migrations, small query helpers |
| `auth.rs` | Passwords (Argon2id), sessions, one-time codes, roles |
| `inventory.rs` | Units and the only function that changes a unit's status |
| `lab.rs` | Samples, results, second verification, release rules |
| `requests.rs`, `transfers.rs` | Requests, reservations, dispatch, delivery, issue |
| `jobs.rs` | Expiry, ended reservations, reminders (each minute) |
| `backup.rs` | Backup, check, restore |
| `demo.rs` | Fictional records in their own file |

The database repeats the most important rules with checks and triggers: a unit cannot become available without a release, and the audit log and stock history cannot be changed.

## Shell

The session token stays in Rust. The page never sees it. Files are chosen in Windows dialogs that the shell opens, so the page can never name a path. Only the platform administrator can back up or restore.

## Window

Pages are in `src/pages`, shared parts in `src/components`. `src/lib/api.ts` is the only file that talks to the shell. Texts are written in English in the source and translated through `src/lib/translations`.

## Why these choices

- **Tauri instead of Electron:** the program uses the browser engine that Windows already has, so the installer stays small.
- **SQLite instead of PostgreSQL:** nothing to install or start, and a backup is one file.
- **One computer:** no network service means nothing to attack or configure. The price is that two computers cannot share records.

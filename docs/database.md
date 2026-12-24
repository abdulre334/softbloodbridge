---
title: Database and migrations
description: How the SQLite database is versioned, upgraded and protected.
order: 12
audience: developer
---

The database is one SQLite file with 37 tables. The schema is in `desktop-app/src-tauri/core/migrations`.

## Versions

SQLite's `user_version` holds the schema version. At each start the program:

1. refuses a database from a newer version, without changing it
2. saves `before-upgrade-v…sbbackup` next to the database when an upgrade is due
3. applies each missing migration in its own transaction

## Add a migration

1. Create the next file, for example `002_storage_rooms.sql`. Never edit a released one.
2. Add it to `MIGRATIONS` in `core/src/db.rs`. The version number follows from the list.
3. Extend `core/src/export.rs` if organizations should be able to export the new data.
4. Add a test, and open a backup of the previous version with the new program.

## Settings of the connection

Write-ahead log, full synchronisation, foreign keys on, trusted schema off, secure delete on. Times are stored as UTC text in ISO format. Money is not stored anywhere.

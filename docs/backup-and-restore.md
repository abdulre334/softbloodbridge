---
title: Backup and restore
description: Make backups, move them to another drive, restore them, and move to a new computer.
order: 3
audience: user
---

The records exist only on your computer. If its disk fails, a backup on another drive is the only way back.

## Automatic backup

The program saves a backup once a day while it is open and keeps the newest 14. The platform administrator changes the number and the folder under **Backup and restore**. Choose a folder on another drive or a network drive.

## Backup by hand

- **Back up now** writes a file into the backup folder.
- **Save a copy as** lets you choose the place, for example a USB drive.

A backup is one file that ends in `.sbbackup`. It contains all records of all organizations on this computer, and it is **not encrypted**. Store it like a paper archive of patient files.

## Restore

1. Open **Backup and restore**.
2. Choose **Restore** next to a backup, or **Restore another file**.
3. Confirm.

The program checks the file before it changes anything: it must be a SoftBloodBridge backup, undamaged, and not from a newer version. The current records are first saved as `before-restore-…`. Everyone has to log in again afterwards.

## Move to a new computer

1. On the old computer, choose **Save a copy as** and save to a USB drive.
2. Install SoftBloodBridge on the new computer.
3. At the first start, choose **Restore a backup** and pick the file.
4. Log in with your usual account and check a few records.
5. Stop using the old computer. Two copies do not stay in step.

## Test your backups

Twice a year, restore a backup on a spare computer and look up a few records.

## Where the files are

| What | Folder |
|---|---|
| Records | `%LOCALAPPDATA%\org.softbloodbridge.desktop\softbloodbridge.db` |
| Backups | `%LOCALAPPDATA%\org.softbloodbridge.desktop\backups` unless you changed it |
| Log | `%LOCALAPPDATA%\org.softbloodbridge.desktop\logs` |
| Demo records | `%LOCALAPPDATA%\org.softbloodbridge.desktop\demo` |

Do not copy the `.db` file while the program is open. Use the backup function, which always gives a complete file.

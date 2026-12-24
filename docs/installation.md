---
title: Install and update
description: Install SoftBloodBridge on Windows, check the download, update it, and remove it.
order: 1
audience: user
---

## What you need

- 64-bit Windows 10 or Windows 11
- About 100 MB of free space, plus room for your records and backups
- The Microsoft Edge WebView2 Runtime. Windows 11 has it, and so does an up-to-date Windows 10. The installer checks for it.

You do not need administrator rights, an internet connection, Python, Node.js, a database server or Docker.

## Install

1. Download `SoftBloodBridge-Setup-x64.exe` from the Download page or from the project's Releases page.
2. Check the file (next section).
3. Double-click it and follow the steps. You can choose the folder and an optional desktop shortcut.
4. Open SoftBloodBridge from the Start menu.

### The blue Windows warning

The installer is not signed with a paid certificate. Windows SmartScreen may therefore show "Windows protected your PC" and name an unknown publisher. That warning is correct: Windows cannot confirm who made the file. Compare the SHA-256 value first. If it matches, you can choose **More info**, then **Run anyway**. If it does not match, delete the file. Some managed computers, and computers with Smart App Control, block unsigned programs completely. Do not turn that protection off for SoftBloodBridge. Ask your IT department, or build the program yourself.

## Check the download

Open PowerShell in your Downloads folder and run:

```powershell
Get-FileHash .\SoftBloodBridge-Setup-x64.exe -Algorithm SHA256
```

The result must be the same as the SHA-256 value on the Download page and in `SHA256SUMS.txt` of that release.

## First start

You choose one of three ways:

- **Start with my own records** creates the platform administrator. There is no default password. Then you add your first hospital or blood bank, and you get a one-time code for its administrator.
- **Look around with demo data** opens fictional records in a separate file. They never mix with yours.
- **Restore a backup** brings back records from another computer or an earlier installation.

## Update

1. Close SoftBloodBridge.
2. Run the new installer. It finds the old folder and replaces only the program.
3. Start the program. If the new version changes the database, it first saves a copy named `before-upgrade-…` next to the database.

Your records are not in the program folder, so an update cannot overwrite them. The program does not update itself and does not look for updates.

Going back to an older version is not recommended. An older version refuses to open a database from a newer one.

## Remove

Use **Settings > Apps > Installed apps > SoftBloodBridge > Uninstall**. The records and backups stay on the computer unless you confirm twice that you want to delete them.

## Install without questions

For IT departments:

```bat
SoftBloodBridge-Setup-x64.exe /S /D=C:\Users\name\AppData\Local\Programs\SoftBloodBridge
"%LOCALAPPDATA%\Programs\SoftBloodBridge\Uninstall.exe" /S
```

`/D` must be the last part and has no quotation marks. A silent uninstall always keeps the records. Exit codes: 0 done, 2 the folder cannot be written, 3 wrong Windows version, 4 a newer version is installed, 5 the program is still open.

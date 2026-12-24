---
title: Troubleshooting
description: What to do when Windows warns, the window does not open, or records cannot be read.
order: 4
audience: user
---

## Windows shows a warning about an unknown publisher

The installer is not signed. See [Install and update](installation.md) for how to check the file. SoftBloodBridge never asks you to turn off Defender, SmartScreen, Smart App Control or the firewall.

## "SoftBloodBridge could not open its window"

The Microsoft Edge WebView2 Runtime is missing or damaged. Search for "WebView2 Runtime" on microsoft.com, install the Evergreen version, and start the program again. Your records are not affected.

## The window is slow

Turn on **Save power** under **My account**. Close other large programs. Text size and window size do not change the speed much.

## "Your records could not be opened"

The database file is damaged or belongs to a newer version.

1. If you recently went back to an older version, install the newest one again.
2. Otherwise choose **Restore a backup** and take the latest file.
3. The damaged file is kept next to the new one. Do not delete it until you have checked the restored records.

## Nobody can log in

- After 8 wrong passwords an account locks for 15 minutes.
- Check Caps Lock and the keyboard language.
- An administrator can create a one-time code under **Staff** or **Users**.
- If the only platform administrator forgot the password, nobody can open the platform pages. There is no back door. The organizations' own accounts keep working.

## A backup failed

The backup page shows the reason. The usual ones are a full disk or a removed USB drive. Choose another folder and make a backup by hand.

## The automatic lock is too fast

The platform administrator changes the minutes under **Settings**. On a computer that several people use, do not turn it off.

## Where is the log?

Log in as platform administrator, open **Backup and restore** and choose **Open the log folder**. Or open `%LOCALAPPDATA%\org.softbloodbridge.desktop\logs` in Explorer. The log holds times and technical errors, no names or medical data. Read it before you send it to anyone.

## Report a problem

Open an issue in the project with the version (**Backup and restore**, at the bottom), your Windows version and the steps. Never include real donor or patient data. Report security problems privately, as described in the security policy.

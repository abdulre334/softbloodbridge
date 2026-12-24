# Security

## Report a problem

Do not open a public issue. Use **Security > Report a vulnerability** on the GitHub page of this repository. Describe the steps with invented data only. You get an answer from a volunteer project, so please allow some days.

Only the newest version receives fixes.

## What is built in

- **No network.** The program opens no port and sends nothing. Its window cannot reach the internet: a content policy, a navigation filter and a list of nine allowed commands block it.
- **Passwords** are stored as Argon2id hashes. An account locks for 15 minutes after 8 failures. There is no default password.
- **Sessions** end when the program closes, after a set number of hours, and after 15 minutes without use. The token never reaches the page.
- **Permissions** are checked in the Rust core for each request. Records of another organization answer "not found".
- **SQL** uses parameters everywhere. Uploaded logos are checked by content. Exports neutralize spreadsheet formulas.
- **Audit log and stock history** cannot be changed or deleted from the program. Database triggers block it.
- **Backups** are checked before a restore, and the current records are saved first.
- **No administrator rights** are needed, no service runs, no hidden scripts are used.

## What it does not protect against

- **Someone with access to your Windows account.** Database and backups are not encrypted. That person can copy the files or change them with other tools. Turn on BitLocker or device encryption, give each person a Windows account, and lock the screen.
- **Malware on the computer.**
- **A lost backup drive.**

## Known limits

- The installer is not signed. Check its SHA-256 value.
- There is no two-factor login.
- The registration page tells people when an email address already has an account.
- Nobody outside the project has reviewed the security yet. Get an independent review before you store real health data.
- The project claims no certification and no legal or regulatory compliance.

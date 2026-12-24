<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand-assets/svg/logo-horizontal-on-dark.svg">
  <img src="brand-assets/svg/logo-horizontal-color.svg" alt="SoftBloodBridge" width="420">
</picture>

Free, open-source blood bank and hospital blood management for Windows. Donors, stock, laboratory, requests and deliveries in one program that works without internet.

![Dashboard with fictional demo data](docs/screenshots/dashboard.png)

> **Not a medical device.** SoftBloodBridge is an administrative tool. It has no certification and claims none. Read [Clinical safety](docs/clinical-safety.md) before you use it for real records.

Website: [softbloodbridge.vercel.app](https://softbloodbridge.vercel.app)

## Install

Download `SoftBloodBridge-Setup-x64.exe` from the **Releases** page of this repository. It runs on 64-bit Windows 10 and 11 and needs no administrator rights. The installer is unsigned, so Windows may show a warning: [check the file first](docs/installation.md).

If the Releases page is empty, no version has been published yet. You can [build the installer yourself](docs/build.md).

## What it does

- **Stock:** each unit has a number, a label and a history nobody can edit. Expiry, low stock, components.
- **Safety steps:** a unit stays in quarantine until all tests are verified by a second person and someone releases it by name. The database refuses anything else.
- **Laboratory bench, request queue, transfers, crossmatch, issue**
- **Donors and patients** with consent, their own pages and strict separation between organizations
- **12 reports** as CSV and PDF, audit log, 11 roles
- **Backup every day**, checked restore, records apart from the program
- **English, Urdu (right to left), Spanish**, light and dark

| | |
|---|---|
| ![Requests](docs/screenshots/requests.png) | ![Laboratory](docs/screenshots/laboratory.png) |
| ![Inventory](docs/screenshots/inventory.png) | ![Urdu](docs/screenshots/dashboard-urdu.png) |

One installation works on one computer. Two computers cannot share records. More limits are in the [changelog](CHANGELOG.md).

## Folders

| Folder | Content |
|---|---|
| `desktop-app` | The Windows program: Tauri 2, Rust, SQLite, React, TypeScript |
| `brand-assets` | Logo, icons and the [brand guide](brand-assets/README.md) |
| `docs` | [Install](docs/installation.md), [user guide](docs/user-guide.md), [backup](docs/backup-and-restore.md), [troubleshooting](docs/troubleshooting.md), [development](docs/development.md), [architecture](docs/architecture.md), [release](docs/release.md) |

## Help and contribute

Read [CONTRIBUTING](CONTRIBUTING.md). Report security problems privately, as described in [SECURITY](SECURITY.md). Never post real donor or patient data.

[MIT license](LICENSE). Components from others are listed in [THIRD-PARTY-LICENSES](desktop-app/THIRD-PARTY-LICENSES.txt). Designed and built by [ARSoft Labs](https://dev-abdulrehman.netlify.app/).

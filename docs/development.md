---
title: Development
description: Set up the project, run it, test it, and add a translation.
order: 11
audience: developer
---

## Tools (all free)

- [Node.js](https://nodejs.org) 22.12 or newer
- [Rust](https://rustup.rs), stable
- Windows: Visual Studio Build Tools with "Desktop development with C++"
- For the installer: [NSIS](https://nsis.sourceforge.io) 3.09 or newer

## Run it

```bash
cd desktop-app
npm ci
npm run dev
```

The first Rust build takes several minutes. To keep test records away from your own, set the variable `SBB_DATA` to another folder.

## Check it

| Command | What it does |
|---|---|
| `npm run typecheck` | TypeScript |
| `npm test` | Rules, permissions, workflows, backup: against the real Rust core |
| `npm run test:ui` | The built screens in Chromium, with the real Rust core behind them. Run `npm run build:ui` first, and `npx playwright install chromium` once. |
| `cargo clippy --workspace` in `src-tauri` | Rust hints |

The screen tests replace only the Tauri shell (`e2e/helpers.ts`). They do not test the Windows window, dialogs or notifications.

## Rules for changes

- Every query on organization data filters by the caller's organization. Add a test to `tests/permissions.test.ts` for a new record type.
- Unit status changes go through `change` in `inventory.rs`.
- Nothing may release a unit, clear a donor or approve a transfusion by itself.
- A new command needs an entry in `build.rs` and in `capabilities/main.json`.
- Never use real people's data.

## Translations

The key is the English text. Missing entries show in English. To add a language, copy a file in `src/lib/translations`, add it in `src/lib/i18n.ts` and to `LANGUAGES` in `shared/domain.ts`. Medical words need a review by a professional who speaks the language.

## Logo

All logo files come from `brand-assets/source/build.py`. Do not edit the results by hand.

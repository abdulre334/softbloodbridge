---
title: Publish a release
description: Version numbers, stable and beta releases, checksums.
order: 14
audience: developer
---

## Steps

1. Choose the version: `1.1.0`, or `1.1.0-beta.1` for a beta.
2. Write it into `desktop-app/package.json`, `desktop-app/src-tauri/tauri.conf.json` and `desktop-app/src-tauri/Cargo.toml` (`[workspace.package]`), then run `npm install` and `cargo check` to update the lock files.
3. Describe the changes in `CHANGELOG.md`.
4. Commit, then create and push the tag:

```bash
git tag v1.1.0
git push origin main v1.1.0
```

The **Release** workflow runs all tests on Windows, builds the installer, installs and removes it once, and creates a **draft** release with:

- `SoftBloodBridge-Setup-x64.exe`
- `SHA256SUMS.txt`
- `sbom-rust.cdx.json` and `sbom-npm.cdx.json`, the lists of all components

5. Download the draft installer and test it on a real Windows computer: install over the previous version, open your test records, make and restore a backup, uninstall.
6. Open the draft on GitHub and choose **Publish release**.

A tag with a hyphen, such as `v1.1.0-beta.1`, becomes a pre-release. The website lists it separately and never offers it as the main download.

The project's website reads the releases from GitHub, so a published release appears there by itself.

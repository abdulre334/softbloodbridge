---
title: Build the installer
description: Build SoftBloodBridge-Setup-x64.exe yourself.
order: 13
audience: developer
---

## On Windows

Install the tools from [Development](development.md), then:

```powershell
cd desktop-app
npm ci
npm run build
npm run package
```

The result is `desktop-app\release\SoftBloodBridge-Setup-x64.exe`, with its checksum in `SHA256SUMS.txt`.

If `installer\MicrosoftEdgeWebview2Setup.exe` exists, the installer offers to run it on computers without WebView2. The release workflow downloads this small file from Microsoft. Without it, the installer explains what to do.

## On GitHub

Push the project to GitHub. The **Check** workflow tests each push. The **Release** workflow builds the installer. See [Release](release.md).

## Cross-building on Linux

This is for quick checks. Releases should come from the Windows workflow.

```bash
sudo apt install mingw-w64 nsis
rustup target add x86_64-pc-windows-gnu
cd desktop-app && npm ci && npm run build:ui
cd src-tauri && cargo build --release --features tauri/custom-protocol --target x86_64-pc-windows-gnu
cd .. && node scripts/package.mjs --target x86_64-pc-windows-gnu
```

## Signing

The installer is unsigned. A certificate costs money, or needs an application to a programme for open-source projects such as SignPath Foundation. When you have one, sign `SoftBloodBridge.exe` before the packaging step and the installer after it. Never commit a certificate or its password. Use GitHub Actions secrets.

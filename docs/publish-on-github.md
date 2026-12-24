---
title: Publish the project on GitHub
description: Upload the source, switch on the safety features, and create the first release.
order: 15
audience: developer
---

GitHub and GitHub Actions are free for public repositories.

## 1. Upload

1. Create an account on [github.com](https://github.com), then **New repository**. Name it `softbloodbridge`, choose **Public**, and add nothing else (no README, no licence).
2. Unpack the repository ZIP. Open a terminal in the `SoftBloodBridge` folder and run, with your own name in the address:

```bash
git init -b main
git add .
git commit -m "SoftBloodBridge 1.0.0"
git remote add origin https://github.com/YOUR-NAME/softbloodbridge.git
git push -u origin main
```

Without Git: install [GitHub Desktop](https://desktop.github.com), choose **Add local repository**, then **Publish repository**.

## 2. Switch on

Under **Settings**:

- **Code security:** private vulnerability reporting, Dependabot alerts, secret scanning with push protection
- **Branches:** protect `main`, and require the **Check** workflow

## 3. First release

Open **Actions** and wait until **Check** is green. Then:

```bash
git tag v1.0.0
git push origin v1.0.0
```

After about 20 minutes a draft release appears under **Releases**. Test its installer on a Windows computer, then choose **Publish release**.

No address has to be changed in the source.

/** Writes THIRD-PARTY-LICENSES.txt: every component inside the program with its license text. Run after changing dependencies. */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const licenseFiles = (dir) => readdirSync(dir).filter((f) => /^(licen[sc]e|copying|notice|unlicense|ofl)/i.test(f) && !/\.(js|rs|ts)$/.test(f)).map((f) => path.join(dir, f)).filter((f) => { try { return readFileSync(f, 'utf8').trim(); } catch { return false; } });
const parts = [];

// Rust: everything that the Windows program links.
const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--filter-platform', 'x86_64-pc-windows-msvc', '--manifest-path', path.join(root, 'src-tauri/Cargo.toml')], { maxBuffer: 1e9 }));
const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
const seen = new Set();
const walk = (id) => { if (seen.has(id)) return; seen.add(id); for (const d of nodes.get(id).deps) if (d.dep_kinds.some((k) => k.kind === null)) walk(d.pkg); };
walk(meta.packages.find((p) => p.name === 'softbloodbridge').id);
for (const p of meta.packages) if (seen.has(p.id) && p.source) parts.push({ name: `${p.name} ${p.version}`, license: p.license ?? 'see text', files: licenseFiles(path.dirname(p.manifest_path)) });

// The window: the packages that src/ imports, with what they need.
const lock = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8')).packages;
const roots = ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query', '@tauri-apps/api', 'lucide-react', 'recharts', 'leaflet', 'three', 'topojson-client', 'world-atlas', 'tailwindcss', '@fontsource-variable/archivo', '@fontsource-variable/noto-sans-arabic'];
const found = new Set();
const npm = (name, from) => {
  // Nested copies win, as in Node's own search.
  let base = from, at = '';
  for (;;) { at = `${base ? `${base}/` : ''}node_modules/${name}`; if (lock[at] || !base) break; base = base.includes('/node_modules/') ? base.slice(0, base.lastIndexOf('/node_modules/')) : ''; }
  if (!lock[at] || found.has(at)) return;
  found.add(at);
  const dir = path.join(root, at);
  if (!existsSync(dir)) return;
  parts.push({ name: `${name} ${lock[at].version}`, license: lock[at].license ?? JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).license ?? 'see text', files: licenseFiles(dir) });
  for (const d of Object.keys(lock[at].dependencies ?? {})) npm(d, at);
};
roots.forEach((r) => npm(r));

parts.sort((a, b) => a.name.localeCompare(b.name));
// Many components share the same text, so each text appears once.
const texts = new Map();
for (const p of parts) p.refs = p.files.map((f) => { const t = readFileSync(f, 'utf8').replace(/\r/g, '').trim(); if (!texts.has(t)) texts.set(t, texts.size + 1); return texts.get(t); });
const list = parts.map((p) => `${p.name}\n    ${p.license}${p.refs.length ? `, text ${p.refs.join(', ')}` : ''}`).join('\n');
writeFileSync(path.join(root, 'THIRD-PARTY-LICENSES.txt'), `SoftBloodBridge contains the open-source components below. Thank you to their authors.\nThe map uses Natural Earth data, which is in the public domain. SQLite is in the public domain.\nThe WebView2 loader is Copyright Microsoft Corporation, distributed under the terms of the WebView2 SDK.\n\n${list}\n\n${[...texts].map(([t, n]) => `${'='.repeat(78)}\nText ${n}\n${'='.repeat(78)}\n${t}`).join('\n\n')}\n`);
console.log(`${parts.length} components, ${texts.size} license texts, licenses: ${[...new Set(parts.map((p) => p.license))].join(' | ')}`);

/**
 * Builds the Windows installer: node scripts/package.mjs
 * Needs NSIS (makensis) and a finished "cargo build --release". On other systems pass the target: --target x86_64-pc-windows-gnu
 * Writes release/SoftBloodBridge-Setup-x64.exe and release/SHA256SUMS.txt.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = process.argv.indexOf('--target');
const target = at > 0 ? process.argv[at + 1] : '';
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
if (JSON.parse(readFileSync(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8')).version !== version) throw new Error('package.json and tauri.conf.json have different versions.');

const built = path.join(root, 'src-tauri/target', target, 'release');
const program = path.join(built, 'SoftBloodBridge.exe');
if (!existsSync(program)) throw new Error(`${program} does not exist. Build the program first.`);
const stage = path.join(root, 'release/stage');
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
copyFileSync(program, path.join(stage, 'SoftBloodBridge.exe'));
// The MSVC build links the loader into the program. The GNU build needs the file next to it.
const loader = path.join(built, 'WebView2Loader.dll');
const hasLoader = existsSync(loader);
if (hasLoader) copyFileSync(loader, path.join(stage, 'WebView2Loader.dll'));

const setup = path.join(root, 'release/SoftBloodBridge-Setup-x64.exe');
const makensis = process.env.MAKENSIS ?? (process.platform === 'win32' ? 'C:\\Program Files (x86)\\NSIS\\makensis.exe' : 'makensis');
const define = (k, v) => `${process.platform === 'win32' ? '/' : '-'}D${k}=${v}`;
const numbers = `${version.split('-')[0]}.0`;
execFileSync(makensis, [process.platform === 'win32' ? '/V2' : '-V2', define('VERSION', version), define('VERSION4', numbers), define('SOURCE', stage), define('OUTPUT', setup), ...(hasLoader ? [define('LOADER', '1')] : []), path.join(root, 'installer/installer.nsi')], { cwd: path.join(root, 'installer'), stdio: 'inherit' });
rmSync(stage, { recursive: true });

const data = readFileSync(setup);
const sum = createHash('sha256').update(data).digest('hex');
writeFileSync(path.join(root, 'release/SHA256SUMS.txt'), `${sum}  SoftBloodBridge-Setup-x64.exe\n`);
console.log(`${setup}\n${(data.length / 1_048_576).toFixed(1)} MB\nSHA-256 ${sum}`);

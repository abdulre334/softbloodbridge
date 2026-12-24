import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { expect, test as base, type Page } from '@playwright/test';

export const PASSWORD = 'DemoBlood2026';
const here = path.dirname(fileURLToPath(import.meta.url));
const program = path.join(here, '../src-tauri/target/debug/examples', process.platform === 'win32' ? 'stdio.exe' : 'stdio');

/** Stands in for the Windows shell: the page is the real one, and so is the Rust core behind it. Only dialogs are answered here. */
export class Shell {
  readonly folder = mkdtempSync(path.join(tmpdir(), 'sbb-ui-'));
  session: string | null = null;
  demo = false;
  problem: string | null = null;
  options = { dailyBackup: true, keepBackups: 14 };
  readonly calls: [string, any][] = [];
  private child!: ChildProcess;
  private waiting = new Map<number, (a: any) => void>();
  private id = 0;
  constructor(demo: boolean) { this.open(demo); }
  private open(demo: boolean) {
    this.demo = demo;
    this.session = null;
    this.child = spawn(program, [path.join(this.folder, demo ? 'demo.db' : 'main.db')], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.child.stdout! }).on('line', (l) => { const m = JSON.parse(l); this.waiting.get(m.id)?.(m.answer); this.waiting.delete(m.id); });
  }
  ask(message: object) { return new Promise<any>((resolve) => { this.waiting.set(++this.id, resolve); this.child.stdin!.write(`${JSON.stringify({ id: this.id, ...message })}\n`); }); }
  async seed() { expect((await this.ask({ op: 'demo' })).status).toBe(200); }
  close() { this.child.kill(); rmSync(this.folder, { recursive: true, force: true }); }
  private get backups() { const f = path.join(this.folder, 'backups'); mkdirSync(f, { recursive: true }); return f; }

  async invoke(command: string, args: any): Promise<any> {
    this.calls.push([command, args]);
    switch (command) {
      case 'api': {
        const a = await this.ask({ session: this.session, method: args.method, path: args.path, body: args.body });
        if (a.session) this.session = a.session.token;
        if (a.file === undefined) return { status: a.status, body: a.body };
        return a.mime.startsWith('image/') ? { status: 200, image: `data:${a.mime};base64,${a.file}` } : { status: 200, saved: a.name };
      }
      case 'app_info': return {
        version: '1.0.0', demo: this.demo, problem: this.problem, manage: true, folder: 'C:\\Users\\demo\\AppData\\Local\\org.softbloodbridge.desktop', backupFolder: 'C:\\Users\\demo\\AppData\\Local\\org.softbloodbridge.desktop\\backups', backupProblem: null, options: this.options,
        backups: readdirSync(this.backups).map((name) => { const s = statSync(path.join(this.backups, name)); return { name, size: s.size, at: Math.round(s.mtimeMs) }; }).sort((x, y) => y.at - x.at),
      };
      case 'backup_now': { const name = `SoftBloodBridge ${Date.now()}.sbbackup`; expect((await this.ask({ op: 'backup', file: path.join(this.backups, name) })).status).toBe(200); return name; }
      case 'restore_backup': {
        const a = await this.ask({ op: 'restore', file: path.join(this.backups, args.file ?? readdirSync(this.backups)[0]), safety: this.backups });
        if (a.status !== 200) throw a.body.error;
        this.session = null; this.problem = null;
        return {};
      }
      case 'backup_options': this.options = { dailyBackup: args.daily, keepBackups: args.keep }; return null;
      case 'switch_mode': this.child.kill(); this.open(args.demo); if (args.demo) await this.seed(); return null;
      default: return null;
    }
  }
  async attach(page: Page) {
    await page.exposeFunction('sbbShell', async (command: string, args: any) => { try { return { ok: await this.invoke(command, args) }; } catch (e) { return { bad: (e as any).message ? e : { code: 'ERROR', message: String(e) } }; } });
    await page.addInitScript(() => {
      const w = window as any;
      w.__TAURI_INTERNALS__ = {
        invoke: async (command: string, args: any) => {
          const a = await w.sbbShell(command, args);
          if (a.bad) throw a.bad;
          return a.ok;
        },
      };
    });
  }
}

/** `shell` holds the demo data and is shared by the tests of a worker. `fresh` is a new, empty installation. */
export const test = base.extend<{ fresh: Shell; bridge: void }, { shell: Shell }>({
  shell: [async ({}, use) => { if (!existsSync(program)) throw new Error('Run "npm run test:core" first.'); const s = new Shell(true); await s.seed(); await use(s); s.close(); }, { scope: 'worker' }],
  bridge: async ({ page, shell }, use) => { shell.session = null; await shell.attach(page); await use(); },
  fresh: async ({ page }, use) => { const s = new Shell(false); await s.attach(page); await use(s); s.close(); },
});
export const demoTest = test.extend<{ auto: void }>({ auto: [async ({ bridge }, use) => { void bridge; await use(); }, { auto: true }] });
export { expect };

export async function login(page: Page, name: string, password = PASSWORD) {
  if (page.url().startsWith('http')) await page.evaluate(() => (window as any).__TAURI_INTERNALS__.invoke('api', { method: 'POST', path: '/auth/logout', body: {} }));
  await page.goto('/login');
  await page.getByLabel('Email').fill(name.includes('@') ? name : `${name}@demo.softbloodbridge.example`);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('main').getByRole('button', { name: 'Log in', exact: true }).click();
  await page.waitForURL('**/app');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}
/** Collects anything the page complains about. */
export function watch(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`${page.url()}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${page.url()}: ${m.text()}`); });
  // The program must never call the internet.
  page.on('request', (r) => { if (!/^(http:\/\/127\.0\.0\.1:4173|data:|blob:)/.test(r.url())) problems.push(`outside request: ${r.url()}`); });
  return problems;
}
export async function settled(page: Page) {
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[role=status]')).toHaveCount(0);
  await expect(page.getByText('This page stopped working')).toHaveCount(0);
  await expect(page.getByText('This could not be loaded')).toHaveCount(0);
}
export const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

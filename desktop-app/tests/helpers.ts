import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import type { OrgType, RoleCode } from '../shared/domain.ts';

/** Each test file talks to its own copy of the Rust core with its own database file. */
export const folder = mkdtempSync(path.join(tmpdir(), 'sbb-'));
const program = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src-tauri/target/debug/examples', process.platform === 'win32' ? 'stdio.exe' : 'stdio');
export function start(file = 'test.db', limits = false) {
  const child = spawn(program, [path.join(folder, file), ...(limits ? ['limits'] : [])], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map<number, (a: any) => void>();
  let id = 0;
  createInterface({ input: child.stdout }).on('line', (l) => { const m = JSON.parse(l); waiting.get(m.id)!(m.answer); waiting.delete(m.id); });
  child.unref();
  return (message: object) => new Promise<any>((resolve) => { waiting.set(++id, resolve); child.stdin.write(`${JSON.stringify({ id, ...message })}\n`); });
}
export type Core = ReturnType<typeof start>;
export const core = start();

export const sql = async (text: string, args: unknown[] = [], on = core) => { const a = await on({ op: 'sql', text, args }); if (a.status !== 200) throw new Error(a.problem ?? a.body.error.message); return a.body as any[]; };
export const runJobs = async () => expect((await core({ op: 'jobs' })).status).toBe(200);

export const PASSWORD = 'CorrectHorse42';
let n = 0;
export const unique = (p = 'x') => `${p}${Date.now().toString(36)}${n++}`;

export class Client {
  session: string | null = null;
  user: any = null;
  constructor(private on: Core = core) {}
  async send(method: string, url: string, body: unknown = {}) {
    const a = await this.on({ session: this.session, method, path: url, body });
    if (a.session) this.session = a.session.token;
    if (a.status === 500) console.error(method, url, a.problem);
    const data = a.file === undefined ? null : Buffer.from(a.file, 'base64');
    return { status: a.status as number, body: a.body, data, text: data?.toString() ?? '', mime: a.mime as string, name: a.name as string };
  }
  get = (url: string) => this.send('GET', url);
  post = (url: string, body?: object) => this.send('POST', url, body);
  patch = (url: string, body?: object) => this.send('PATCH', url, body);
  put = (url: string, body?: object) => this.send('PUT', url, body);
  delete = (url: string) => this.send('DELETE', url);
  async refresh() { this.user = (await this.get('/auth/me')).body.data; return this; }
  async login(email: string, password = PASSWORD) {
    const res = await this.post('/auth/login', { email, password });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return this.refresh();
  }
}

export async function makeOrg(type: OrgType, name = unique(type), status = 'ACTIVE') {
  const id = randomUUID();
  await sql('insert into organizations (id, type, name, city, country, phone, status) values (?, ?, ?, ?, ?, ?, ?)', [id, type, name, 'Lahore', 'PK', '+1 202 555 0100', status]);
  await sql("insert into organization_settings (organization_id, timezone) values (?, 'Asia/Karachi')", [id]);
  if (type === 'HOSPITAL') await sql('insert into hospitals (organization_id) values (?)', [id]);
  if (type === 'BLOOD_BANK') await sql('insert into blood_banks (organization_id) values (?)', [id]);
  return { id, name };
}
let hash: Promise<string> | undefined;
async function firstHash() {
  const email = `${unique('hash')}@test.example`;
  expect((await new Client().post('/auth/register/patient', { fullName: 'Hash', email, password: PASSWORD, phone: '+1 202 555 0101' })).status).toBe(201);
  return (await sql('select password_hash from users where email = ?', [email]))[0].passwordHash as string;
}
export async function makeUser(role: RoleCode, organizationId: string | null = null) {
  const [id, email] = [randomUUID(), `${unique('u')}@test.example`];
  await sql('insert into users (id, email, password_hash, full_name, role_code, organization_id) values (?, ?, ?, ?, ?, ?)', [id, email, await (hash ??= firstHash()), `Test ${role}`, role, organizationId]);
  if (organizationId) await sql('insert into staff (user_id, organization_id) values (?, ?)', [id, organizationId]);
  return new Client().login(email);
}
export async function makeBank() {
  const org = await makeOrg('BLOOD_BANK');
  const [manager, lab1, lab2] = await Promise.all([makeUser('BLOOD_BANK_MANAGER', org.id), makeUser('LAB_TECHNICIAN', org.id), makeUser('LAB_TECHNICIAN', org.id)]);
  return { org, manager: manager!, lab1: lab1!, lab2: lab2! };
}
export type Bank = Awaited<ReturnType<typeof makeBank>>;

export async function collect(bank: Bank, group = 'O+', component = 'RED_CELLS', extra: object = {}) {
  const res = await bank.manager.post('/donations', { externalSource: 'Test drive', bloodGroup: group, component, volumeMl: 300, collectedAt: new Date().toISOString(), ...extra });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data as { id: string; donationNo: string; unit: { id: string; unitNo: string } };
}
export async function runTests(bank: Bank, donationId: string, group = 'O+', positive?: string) {
  const { tests } = (await bank.lab1.get(`/lab/samples/${donationId}`)).body.data;
  for (const t of tests.filter((x: any) => !x.superseded && x.status === 'ASSIGNED')) {
    const result = t.testType === 'ABO_RH' ? group : t.testType === positive ? 'POSITIVE' : 'NEGATIVE';
    expect((await bank.lab1.post(`/lab/tests/${t.id}/result`, { result })).status).toBe(200);
    expect((await bank.lab2.post(`/lab/tests/${t.id}/verify`)).status).toBe(200);
  }
}
/** Collected, tested, verified and released: ready for use. */
export async function availableUnit(bank: Bank, group = 'O+', component = 'RED_CELLS') {
  const d = await collect(bank, group, component);
  await runTests(bank, d.id, group);
  const res = await bank.manager.post(`/inventory/units/${d.unit.id}/release`, { confirmed: true });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return { ...d.unit, donationId: d.id };
}
export const unitStatus = async (id: string) => (await sql('select status from blood_units where id = ?', [id]))[0].status;

export const requestBody = (extra: object = {}) => ({
  priority: 'URGENT', requiredBy: new Date(Date.now() + 86400_000).toISOString(), city: 'Lahore', country: 'PK', contactName: 'Desk', contactPhone: '+1 202 555 0111', patientReference: 'MRN-1',
  items: [{ bloodGroup: 'O+', component: 'RED_CELLS', quantity: 1 }], ...extra,
});

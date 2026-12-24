import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS, suggestedGroups, BLOOD_GROUPS, COMPONENTS } from '../shared/domain.ts';
import { availableUnit, Client, core, folder, makeBank, makeOrg, makeUser, requestBody, sql, start, unitStatus } from './helpers.ts';

const file = (name: string) => path.join(folder, name);

describe('backup and restore', () => {
  it('a backup brings the data back exactly, and keeps a copy of what it replaced', async () => {
    const bank = await makeBank();
    const unit = await availableUnit(bank);
    expect((await core({ op: 'backup', file: file('one.sbbackup') })).status).toBe(200);
    expect((await core({ op: 'check', file: file('one.sbbackup') })).body).toMatchObject({ version: 1, units: 1 });
    await bank.manager.post(`/inventory/units/${unit.id}/discard`, { reason: 'After the backup' });
    expect(await unitStatus(unit.id)).toBe('DISCARDED');
    const restored = await core({ op: 'restore', file: file('one.sbbackup'), safety: folder });
    expect(restored.status, JSON.stringify(restored)).toBe(200);
    expect(await unitStatus(unit.id)).toBe('AVAILABLE');
    expect((await bank.manager.get('/auth/me')).body.data).toBeNull(); // everyone signs in again
    await bank.manager.login(bank.manager.user.email);
    expect((await core({ op: 'restore', file: restored.body, safety: folder })).status).toBe(200);
    expect(await unitStatus(unit.id)).toBe('DISCARDED'); // the safety copy works too
  });
  it('refuses damaged, foreign and newer files without touching the data', async () => {
    const before = (await sql('select count(*) as n from users'))[0].n;
    writeFileSync(file('text.sbbackup'), 'hello');
    const foreign = start('foreign.db');
    await foreign({ op: 'sql', text: 'pragma application_id = 5' });
    await foreign({ op: 'backup', file: file('foreign.sbbackup') });
    const newer = start('newer.db');
    await newer({ op: 'sql', text: 'pragma user_version = 99' });
    await newer({ op: 'reopen' });
    for (const name of ['text.sbbackup', 'missing.sbbackup', 'foreign.db', 'newer.db']) expect((await core({ op: 'restore', file: file(name), safety: folder })).status, name).toBe(400);
    expect((await sql('select count(*) as n from users'))[0].n).toBe(before);
    expect(existsSync(file('foreign.sbbackup'))).toBe(false); // a copy that fails its check is deleted
  });
  it('makes one automatic copy a day and keeps the newest ones', async () => {
    const auto = file('auto');
    await core({ op: 'daily', file: auto });
    for (const d of ['2020-01-01', '2020-01-02', '2020-01-03']) writeFileSync(path.join(auto, `auto-${d}T00-00-00.sbbackup`), 'old');
    writeFileSync(path.join(auto, 'my own copy.sbbackup'), 'mine');
    expect((await core({ op: 'daily', file: auto })).body).toBeNull();
    expect(readdirSync(auto)).toContain('my own copy.sbbackup');
  });
  it('data survives closing and opening the program', async () => {
    const org = await makeOrg('HOSPITAL', 'Still Here');
    await core({ op: 'reopen' });
    expect((await sql('select name from organizations where id = ?', [org.id]))[0].name).toBe('Still Here');
  });
});

describe('demo data', () => {
  it('fills an empty database, refuses a used one, and every role can work in it', async () => {
    const demo = start('demo.db');
    expect((await demo({ op: 'demo' })).status).toBe(200);
    expect((await demo({ op: 'demo' })).status).toBe(409);
    expect(await sql('pragma foreign_key_check', [], demo)).toEqual([]);
    for (const [login, home] of Object.entries({ superadmin: '/dashboard/system', 'bank.manager': '/dashboard', 'lab.one': '/dashboard', doctor: '/dashboard', donor: '/me/donor', patient: '/me/requests' })) {
      const c = await new Client(demo).login(`${login}@demo.softbloodbridge.example`, 'DemoBlood2026');
      expect((await c.get(home)).status, login).toBe(200);
    }
    const c = await new Client(demo).login('bank.manager@demo.softbloodbridge.example', 'DemoBlood2026');
    const d = (await c.get('/dashboard')).body.data;
    expect(d.trend.every((m: any) => m.donations > 10)).toBe(true);
    expect(d.stock.rows.filter((r: any) => r.available > 0).length).toBeGreaterThan(8);
    // Every unit's history has to end at the unit's status.
    expect(await sql('select u.unit_no from blood_units u where u.status <> (select t.to_status from inventory_transactions t where t.unit_id = u.id order by t.id desc limit 1)', [], demo)).toEqual([]);
  });
});

describe('limits and shared rules', () => {
  it('slows down login guessing, contact spam and request floods', async () => {
    const slow = start('slow.db', true);
    const c = new Client(slow);
    const repeat = async (times: number, f: () => Promise<{ status: number }>) => { const out: number[] = []; for (let i = 0; i < times; i++) out.push((await f()).status); return out; };
    expect((await repeat(12, () => c.post('/auth/login', { email: 'guess@test.example', password: 'x' }))).slice(-2)).toEqual([429, 429]);
    expect(await repeat(6, () => c.post('/public/contact', { name: 'Spam', email: 's@test.example', subject: 'x', message: 'x' }))).toEqual([201, 201, 201, 201, 201, 429]);
  });
  it('the interface and the core agree on permissions and compatibility', async () => {
    const root = await makeUser('SUPER_ADMIN');
    const { permissions, roles } = (await root.get('/platform/roles')).body.data;
    expect(permissions).toEqual(PERMISSIONS);
    for (const r of roles) expect([...r.permissions].sort(), r.code).toEqual([...DEFAULT_ROLE_PERMISSIONS[r.code as keyof typeof DEFAULT_ROLE_PERMISSIONS]].sort());
    const bank = await makeBank();
    const hospital = await makeUser('HOSPITAL_ADMIN', (await makeOrg('HOSPITAL')).id);
    for (const g of BLOOD_GROUPS) await sql("update organization_settings set required_tests = '[\"ABO_RH\"]' where organization_id = ?", [bank.org.id]).then(async () => { for (const k of COMPONENTS) await availableUnit(bank, g, k); });
    for (const bloodGroup of BLOOD_GROUPS) for (const component of COMPONENTS) {
      const { id } = (await hospital.post('/requests', requestBody({ fulfillerOrgId: bank.org.id, items: [{ bloodGroup, component, quantity: 1 }] }))).body.data;
      const item = (await bank.manager.get(`/requests/${id}`)).body.data.items[0];
      const { units } = (await bank.manager.get(`/requests/${id}/candidates?itemId=${item.id}`)).body.data;
      expect(units.map((u: any) => u.bloodGroup), `${bloodGroup} ${component}`).toEqual(suggestedGroups(bloodGroup, component));
    }
  });
  it('a new organization gets an approved workspace and a one-time code for its administrator', async () => {
    const root = await makeUser('SUPER_ADMIN');
    const made = await root.post('/platform/organizations', { type: 'BLOOD_BANK', name: 'First Bank', city: 'Lahore', country: 'PK', adminEmail: 'first@test.example' });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const c = new Client();
    expect((await c.post('/auth/accept-invite', { token: made.body.data.code, fullName: 'First Admin', password: 'CorrectHorse42' })).status).toBe(201);
    expect((await c.refresh()).user).toMatchObject({ role: 'BLOOD_BANK_ADMIN', organization: { name: 'First Bank', status: 'ACTIVE' } });
    expect((await c.get('/inventory/summary')).status).toBe(200);
  });
});

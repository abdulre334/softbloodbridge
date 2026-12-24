import { describe, expect, it } from 'vitest';
import { Client, core, makeOrg, makeUser, PASSWORD, sql, unique } from './helpers.ts';

const account = () => ({ fullName: 'New Person', email: `${unique('n')}@test.example`, password: PASSWORD, phone: '+1 202 555 0123' });

describe('first administrator', () => {
  it('works once, then closes', async () => {
    const c = new Client();
    expect((await c.get('/auth/setup')).body.data.needed).toBe(true);
    expect((await c.post('/auth/setup', account())).status).toBe(201);
    await c.refresh();
    expect(c.user.role).toBe('SUPER_ADMIN');
    expect((await new Client().post('/auth/setup', account())).status).toBe(409);
  });
});

describe('accounts and sessions', () => {
  it('registers a patient, logs out and logs in again', async () => {
    const c = new Client();
    const a = account();
    expect((await c.post('/auth/register/patient', a)).status).toBe(201);
    await c.refresh();
    expect(c.user.role).toBe('PATIENT');
    expect((await c.post('/auth/logout')).status).toBe(200);
    expect((await c.get('/auth/me')).body.data).toBeNull();
    await c.login(a.email.toUpperCase());
    expect(c.user.email).toBe(a.email);
  });
  it('refuses weak passwords, duplicate emails and public admin roles', async () => {
    const a = account();
    const weak = await new Client().post('/auth/register/patient', { ...a, password: 'short' });
    expect(weak.status).toBe(400);
    expect(weak.body.error.fields.password).toContain('10');
    expect((await new Client().post('/auth/register/patient', { ...a, roleCode: 'SUPER_ADMIN', role: 'SUPER_ADMIN' })).status).toBe(201);
    const [row] = await sql('select * from users where email = ?', [a.email]);
    expect(row.roleCode).toBe('PATIENT');
    expect((await new Client().post('/auth/register/patient', a)).status).toBe(409);
  });
  it('stores a salted Argon2id hash and never returns it', async () => {
    const c = await makeUser('PATIENT');
    const [row] = await sql('select * from users where id = ?', [c.user.id]);
    expect(row.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(JSON.stringify((await c.get('/auth/me')).body)).not.toMatch(/passwordHash|argon2/);
  });
  it('locks an account after repeated failures', async () => {
    const c = await makeUser('PATIENT');
    for (let i = 0; i < 8; i++) expect((await new Client().post('/auth/login', { email: c.user.email, password: 'wrong' })).status).toBe(401);
    expect((await new Client().post('/auth/login', { email: c.user.email, password: PASSWORD })).status).toBe(401);
  });
  it('changing the password ends other sessions', async () => {
    const a = await makeUser('PATIENT');
    const b = await new Client().login(a.user.email);
    expect((await a.post('/auth/change-password', { currentPassword: 'nope', password: 'AnotherGood99' })).status).toBe(400);
    expect((await a.post('/auth/change-password', { currentPassword: PASSWORD, password: 'AnotherGood99' })).status).toBe(200);
    expect((await a.get('/auth/me')).body.data).not.toBeNull();
    expect((await b.get('/auth/me')).body.data).toBeNull();
  });
});

describe('signed-in state', () => {
  it('a made-up session is nobody, and restarting the program signs everyone out', async () => {
    const c = await makeUser('PATIENT');
    const stranger = new Client();
    stranger.session = 'f'.repeat(64);
    expect((await stranger.get('/auth/me')).body.data).toBeNull();
    expect((await stranger.post('/auth/change-password', {})).status).toBe(401);
    expect(await sql('select token_hash from sessions where token_hash = ?', [c.session])).toEqual([]); // only a hash is stored
    await core({ op: 'reopen' });
    expect((await c.get('/auth/me')).body.data).toBeNull();
    await c.login(c.user.email);
  });
});

describe('password reset and invitations', () => {
  it('asks an administrator, and the code works once', async () => {
    const org = await makeOrg('HOSPITAL');
    const admin = await makeUser('HOSPITAL_ADMIN', org.id);
    const nurse = await makeUser('MEDICAL_STAFF', org.id);
    const known = await new Client().post('/auth/forgot-password', { email: nurse.user.email });
    const unknown = await new Client().post('/auth/forgot-password', { email: 'nobody@test.example' });
    expect(known.body).toEqual(unknown.body);
    const note = (await admin.get('/notifications')).body.data[0];
    expect(note.title).toBe('Password reset requested');
    const { code } = (await admin.post(`/staff/${nurse.user.id}/reset-link`)).body.data;
    const body = { token: code.toLowerCase().replaceAll('-', ' '), password: 'BrandNewPass1' };
    expect((await new Client().post('/auth/reset-password', body)).status).toBe(200);
    expect((await new Client().post('/auth/reset-password', body)).status).toBe(400);
    expect((await nurse.get('/auth/me')).body.data).toBeNull();
    await new Client().login(nurse.user.email, 'BrandNewPass1');
  });
  it('invited staff join the right organization with the right role', async () => {
    const org = await makeOrg('BLOOD_BANK');
    const admin = await makeUser('BLOOD_BANK_ADMIN', org.id);
    const email = `${unique('i')}@test.example`;
    expect((await admin.post('/staff/invitations', { email, role: 'SUPER_ADMIN' })).status).toBe(400);
    expect((await admin.post('/staff/invitations', { email, role: 'HOSPITAL_ADMIN' })).status).toBe(400);
    const { code } = (await admin.post('/staff/invitations', { email, role: 'LAB_TECHNICIAN' })).body.data;
    const c = new Client();
    expect((await c.post('/auth/invite-details', { token: code })).body.data).toMatchObject({ email, role: 'LAB_TECHNICIAN', organization: org.name });
    expect((await c.post('/auth/accept-invite', { token: code, fullName: 'New Tech', password: PASSWORD })).status).toBe(201);
    await c.refresh();
    expect(c.user).toMatchObject({ role: 'LAB_TECHNICIAN', organization: { id: org.id } });
  });
});

describe('organization registration', () => {
  it('stays locked until the platform administrator approves it', async () => {
    const root = await makeUser('SUPER_ADMIN');
    const c = new Client();
    const res = await c.post('/auth/register/organization', { organization: { type: 'HOSPITAL', name: unique('H'), city: 'Quito', country: 'EC' }, admin: account(), timezone: 'America/Guayaquil' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    await c.refresh();
    expect(c.user.organization).toMatchObject({ status: 'PENDING', settings: { timezone: 'America/Guayaquil' } });
    expect((await c.get('/requests')).body.error.code).toBe('ORG_INACTIVE');
    expect((await c.get('/organization')).status).toBe(200);
    expect((await root.post(`/platform/organizations/${c.user.organization.id}/status`, { status: 'ACTIVE' })).status).toBe(200);
    expect((await c.get('/requests')).status).toBe(200);
    await root.post(`/platform/organizations/${c.user.organization.id}/status`, { status: 'SUSPENDED' });
    expect((await c.get('/organization')).status).toBe(403);
  });
});

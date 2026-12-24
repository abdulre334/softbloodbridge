import { beforeAll, describe, expect, it } from 'vitest';
import type { RoleCode } from '../shared/domain.ts';
import { availableUnit, type Bank, Client, collect, makeBank, makeOrg, makeUser, requestBody, sql } from './helpers.ts';

describe('role permissions are enforced by the server', () => {
  const staff: Partial<Record<RoleCode, Client>> = {};
  let root: Client, donor: Client, patient: Client;
  beforeAll(async () => {
    const org = await makeOrg('BLOOD_BANK');
    for (const role of ['BLOOD_BANK_ADMIN', 'BLOOD_BANK_MANAGER', 'DOCTOR', 'MEDICAL_STAFF', 'LAB_TECHNICIAN', 'RECEPTIONIST'] as const) staff[role] = await makeUser(role, org.id);
    [root, donor, patient] = [await makeUser('SUPER_ADMIN'), await makeUser('DONOR'), await makeUser('PATIENT')];
  });
  // path -> roles that may read it
  const matrix: [string, string[]][] = [
    ['/inventory/units', ['BLOOD_BANK_ADMIN', 'BLOOD_BANK_MANAGER', 'DOCTOR', 'MEDICAL_STAFF', 'LAB_TECHNICIAN']],
    ['/donors', ['BLOOD_BANK_ADMIN', 'BLOOD_BANK_MANAGER', 'DOCTOR', 'MEDICAL_STAFF', 'RECEPTIONIST']],
    ['/donors/search', ['BLOOD_BANK_ADMIN', 'BLOOD_BANK_MANAGER', 'DOCTOR', 'MEDICAL_STAFF']],
    ['/patients', ['DOCTOR', 'MEDICAL_STAFF', 'RECEPTIONIST']],
    ['/lab/samples', ['BLOOD_BANK_ADMIN', 'BLOOD_BANK_MANAGER', 'DOCTOR', 'LAB_TECHNICIAN']],
    ['/staff', ['BLOOD_BANK_ADMIN']],
    ['/reports', ['BLOOD_BANK_ADMIN', 'BLOOD_BANK_MANAGER', 'DOCTOR', 'SUPER_ADMIN']],
    ['/platform/users', ['SUPER_ADMIN']],
    ['/platform/organizations', ['SUPER_ADMIN']],
    ['/dashboard/system', ['SUPER_ADMIN']],
    ['/audit', ['BLOOD_BANK_ADMIN', 'SUPER_ADMIN']],
    ['/me/requests', ['PATIENT']],
  ];
  it.each(matrix)('GET %s', async (path, allowed) => {
    for (const [role, c] of Object.entries({ ...staff, SUPER_ADMIN: root, DONOR: donor, PATIENT: patient })) {
      expect((await c.get(path)).status, `${role} ${path}`).toBe(allowed.includes(role) ? 200 : 403);
    }
    expect((await new Client().get(path)).status).toBe(401);
  });
  it('managers cannot write laboratory results and technicians cannot release units', async () => {
    const bank = await makeBank();
    const d = await collect(bank);
    const { tests } = (await bank.manager.get(`/lab/samples/${d.id}`)).body.data;
    expect((await bank.manager.post(`/lab/tests/${tests[0].id}/result`, { result: 'NEGATIVE' })).status).toBe(403);
    expect((await bank.lab1.post(`/inventory/units/${d.unit.id}/release`, { confirmed: true })).status).toBe(403);
  });
  it('a permission change applies on the next request', async () => {
    const all = (await root.get('/platform/roles')).body.data;
    const role = all.roles.find((r: any) => r.code === 'RECEPTIONIST');
    expect((await staff.RECEPTIONIST!.get('/donors')).status).toBe(200);
    await root.put('/platform/roles/RECEPTIONIST', { permissions: role.permissions.filter((p: string) => p !== 'donors.view') });
    expect((await staff.RECEPTIONIST!.get('/donors')).status).toBe(403);
    await root.put('/platform/roles/RECEPTIONIST', { permissions: role.permissions });
    expect((await root.put('/platform/roles/RECEPTIONIST', { permissions: ['platform.users'] })).status).toBe(409);
    expect((await root.put('/platform/roles/SUPER_ADMIN', { permissions: [] })).status).toBe(409);
  });
});

describe('organizations cannot reach each other’s records', () => {
  let a: Bank, b: Bank;
  let hospitalA: Client, hospitalB: Client;
  beforeAll(async () => {
    [a, b] = [await makeBank(), await makeBank()];
    hospitalA = await makeUser('HOSPITAL_ADMIN', (await makeOrg('HOSPITAL')).id);
    hospitalB = await makeUser('HOSPITAL_ADMIN', (await makeOrg('HOSPITAL')).id);
  });
  it('units, samples and donations', async () => {
    const unit = await availableUnit(a);
    expect((await b.manager.get(`/inventory/units/${unit.id}`)).status).toBe(404);
    expect((await b.manager.post(`/inventory/units/${unit.id}/discard`, { reason: 'x' })).status).toBe(404);
    expect((await b.manager.post(`/inventory/units/${unit.id}/move`, { storageLocation: 'x' })).status).toBe(404);
    expect((await b.lab1.get(`/lab/samples/${unit.donationId}`)).status).toBe(404);
    expect((await b.lab1.post(`/lab/samples/${unit.donationId}/tests`, { testType: 'HIV' })).status).toBe(404);
    expect((await b.manager.get(`/donations/${unit.donationId}`)).status).toBe(404);
    expect((await b.manager.get(`/search?q=${unit.unitNo}`)).body.data).toEqual([]);
    expect((await a.manager.get(`/search?q=${unit.unitNo}`)).body.data[0].to).toBe(`/app/inventory/${unit.id}`);
    expect((await b.manager.get('/inventory/units')).body.data.map((u: any) => u.id)).not.toContain(unit.id);
  });
  it('donors, patients, staff and departments', async () => {
    const donor = (await a.manager.post('/donors', { fullName: 'Private Person', city: 'Lahore', country: 'PK', phone: '+1 202 555 0199', consentData: true })).body.data;
    expect((await b.manager.get(`/donors/${donor.id}`)).status).toBe(404);
    expect((await b.manager.post(`/donors/${donor.id}/screenings`, { decision: 'CLEARED' })).status).toBe(404);
    const patient = (await hospitalA.post('/patients', { reference: 'P-1', fullName: 'Secret Patient' })).body.data;
    expect((await hospitalB.get(`/patients/${patient.id}`)).status).toBe(404);
    expect((await hospitalB.patch(`/patients/${patient.id}`, { reference: 'P-1', fullName: 'Changed' })).status).toBe(404);
    expect((await hospitalB.post('/requests', requestBody({ patientId: patient.id }))).status).toBe(400);
    expect((await hospitalB.patch(`/staff/${hospitalA.user.id}`, { role: 'DOCTOR', status: 'SUSPENDED' })).status).toBe(404);
    expect((await hospitalB.post(`/staff/${hospitalA.user.id}/reset-link`)).status).toBe(404);
    const dep = (await hospitalA.post('/organization/departments', { name: 'ICU' })).body.data;
    expect((await hospitalB.patch(`/organization/departments/${dep.id}`, { name: 'Hacked' })).status).toBe(404);
  });
  it('requests are visible to requester and supplier only, without the patient’s name', async () => {
    const patient = (await hospitalA.post('/patients', { reference: 'P-2', fullName: 'Named Patient' })).body.data;
    const res = await hospitalA.post('/requests', requestBody({ patientId: patient.id, fulfillerOrgId: a.org.id }));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const { id } = res.body.data;
    expect((await hospitalA.get(`/requests/${id}`)).body.data.patient.fullName).toBe('Named Patient');
    const supplier = await a.manager.get(`/requests/${id}`);
    expect(supplier.status).toBe(200);
    expect(JSON.stringify(supplier.body)).not.toContain('Named Patient');
    expect((await b.manager.get(`/requests/${id}`)).status).toBe(404);
    expect((await hospitalB.get(`/requests/${id}`)).status).toBe(404);
    expect((await hospitalB.post(`/requests/${id}/cancel`)).status).toBe(404);
  });
  it('audit log and notifications stay inside the organization', async () => {
    const admin = await makeUser('BLOOD_BANK_ADMIN', b.org.id);
    const rows = (await admin.get('/audit?pageSize=100')).body.data;
    expect(rows.every((r: any) => r.organization === b.org.name)).toBe(true);
    const [note] = await sql('select * from notifications where user_id = ? limit 1', [a.manager.user.id]);
    if (note) expect((await b.manager.post(`/notifications/${note.id}/read`)).status).toBe(404);
  });
  it('history tables refuse edits, even in SQL', async () => {
    await expect(sql("update audit_logs set action = 'x'")).rejects.toThrow();
    await expect(sql('delete from inventory_transactions')).rejects.toThrow();
  });
});

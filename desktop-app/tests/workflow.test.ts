import { beforeAll, describe, expect, it } from 'vitest';
import { suggestedGroups } from '../shared/domain.ts';
import { availableUnit, type Bank, Client, collect, makeBank, makeOrg, makeUser, requestBody, runJobs, runTests, sql, unique, unitStatus, PASSWORD } from './helpers.ts';

const PAST = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 minute')";
let bank: Bank;
let hospital: Client;
beforeAll(async () => {
  bank = await makeBank();
  hospital = await makeUser('HOSPITAL_ADMIN', (await makeOrg('HOSPITAL')).id);
});
const stock = async (c: Client, group: string, component = 'RED_CELLS') =>
  (await c.get('/inventory/summary')).body.data.rows.find((r: any) => r.bloodGroup === group && r.component === component) ?? { available: 0, reserved: 0, quarantined: 0 };

describe('donors', () => {
  const body = { fullName: 'Walk In', city: 'Lahore', country: 'PK', phone: '+1 202 555 0150', bloodGroup: 'A+', consentData: true };
  it('registration never decides eligibility, and collection needs a cleared screening', async () => {
    const donor = (await bank.manager.post('/donors', body)).body.data;
    expect(donor.eligibilityStatus).toBe('NOT_REVIEWED');
    const collectBody = { donorId: donor.id, bloodGroup: 'A+', component: 'WHOLE_BLOOD', volumeMl: 450, collectedAt: new Date().toISOString() };
    expect((await bank.manager.post('/donations', collectBody)).status).toBe(409);
    expect((await bank.manager.post(`/donors/${donor.id}/screenings`, { decision: 'DEFERRED' })).status).toBe(400);
    await bank.manager.post(`/donors/${donor.id}/screenings`, { decision: 'DEFERRED', notes: 'Low hemoglobin' });
    expect((await bank.manager.post('/donations', collectBody)).status).toBe(409);
    await bank.manager.post(`/donors/${donor.id}/screenings`, { decision: 'CLEARED', hemoglobin: 14 });
    expect((await bank.manager.post('/donations', collectBody)).status).toBe(201);
    await bank.manager.post(`/donors/${donor.id}/screenings`, { decision: 'CLEARED' });
    const again = await bank.manager.post('/donations', collectBody);
    expect(again.body.error.message).toContain('days between donations');
  });
  it('needs recorded consent', async () => {
    expect((await bank.manager.post('/donors', { ...body, consentData: false })).status).toBe(400);
  });
  it('search shows only listed donors and only the contact details they share', async () => {
    const hidden = unique('Hidden');
    const listed = unique('Listed');
    await bank.manager.post('/donors', { ...body, fullName: `${hidden} Person`, city: 'Searchville' });
    await bank.manager.post('/donors', { ...body, fullName: `${listed} Surname`, city: 'Searchville', email: 'secret@test.example', consentSearch: true, consentPhone: true });
    const res = await hospital.get('/donors/search?city=searchville&bloodGroup=A%2B');
    expect(res.body.total).toBe(1);
    expect(res.body.data[0]).toMatchObject({ name: `${listed} S.`, phone: '+1 202 555 0150', email: null });
    expect(JSON.stringify(res.body)).not.toMatch(/Surname|secret@|address|dateOfBirth/);
  });
  it('a contact request opens the record only after the donor accepts', async () => {
    const c = new Client();
    const reg = await c.post('/auth/register/donor', { fullName: 'Online Donor', email: `${unique('d')}@test.example`, password: PASSWORD, phone: '+1 202 555 0160', city: unique('City'), country: 'PK', dateOfBirth: '1990-05-05', sex: 'FEMALE', bloodGroup: 'O-', consentData: true, consentSearch: true });
    expect(reg.status, JSON.stringify(reg.body)).toBe(201);
    await c.refresh();
    const id = c.user.donorId;
    expect((await hospital.get(`/donors/${id}`)).status).toBe(404);
    expect((await hospital.post(`/donors/${id}/contact-requests`, { message: 'Please help' })).status).toBe(201);
    expect((await hospital.post(`/donors/${id}/contact-requests`, { message: 'Please help' })).status).toBe(409);
    const mine = (await c.get('/me/donor')).body.data;
    expect((await c.post(`/me/donor/contact-requests/${mine.contactRequests[0].id}`, { accept: true })).status).toBe(200);
    expect((await hospital.get(`/donors/${id}`)).body.data.fullName).toBe('Online Donor');
    await c.put('/me/donor/consents', { SEARCH_LISTING: false });
    expect((await hospital.get(`/donors/search?city=${encodeURIComponent(mine.city)}`)).body.total).toBe(0);
  });
});

describe('laboratory and release', () => {
  it('blood stays unavailable until tested, verified by a second person and released', async () => {
    const before = await stock(bank.manager, 'B-');
    const d = await collect(bank, 'B-');
    expect(await unitStatus(d.unit.id)).toBe('QUARANTINED');
    expect((await stock(bank.manager, 'B-')).available).toBe(before.available);
    expect((await bank.manager.post(`/inventory/units/${d.unit.id}/release`, { confirmed: true })).status).toBe(409);
    const { tests } = (await bank.lab1.get(`/lab/samples/${d.id}`)).body.data;
    await bank.lab1.post(`/lab/tests/${tests[0].id}/result`, { result: tests[0].testType === 'ABO_RH' ? 'B-' : 'NEGATIVE' });
    expect((await bank.lab1.post(`/lab/tests/${tests[0].id}/verify`)).body.error.message).toContain('second technician');
    await bank.lab2.post(`/lab/tests/${tests[0].id}/verify`);
    await runTests(bank, d.id, 'B-');
    expect(await unitStatus(d.unit.id)).toBe('QUARANTINED');
    expect((await bank.manager.post(`/inventory/units/${d.unit.id}/release`, {})).status).toBe(400);
    expect((await bank.manager.post(`/inventory/units/${d.unit.id}/release`, { confirmed: true })).status).toBe(200);
    expect((await stock(bank.manager, 'B-')).available).toBe(before.available + 1);
  });
  it('batch entry and verification keep the second-person rule', async () => {
    const d = await collect(bank);
    const { tests } = (await bank.lab1.get(`/lab/samples/${d.id}`)).body.data;
    const results = tests.map((t: any) => ({ testId: t.id, result: t.testType === 'ABO_RH' ? 'O+' : 'NEGATIVE' }));
    expect((await bank.lab1.post(`/lab/samples/${d.id}/results`, { results: [...results.slice(1), { testId: results[0].testId, result: 'MAYBE' }] })).status).toBe(400);
    expect((await bank.lab1.get(`/lab/samples/${d.id}`)).body.data.testingStatus).toBe('PENDING');
    expect((await bank.lab1.post(`/lab/samples/${d.id}/results`, { results })).status).toBe(200);
    const testIds = tests.map((t: any) => t.id);
    expect((await bank.lab1.post(`/lab/samples/${d.id}/verify`, { testIds, confirmed: true })).status).toBe(409);
    expect((await bank.lab2.post(`/lab/samples/${d.id}/verify`, { testIds, confirmed: true })).status).toBe(200);
    expect((await bank.lab1.get(`/lab/samples/${d.id}`)).body.data.testingStatus).toBe('PASSED');
    expect((await (await makeBank()).lab1.post(`/lab/samples/${d.id}/results`, { results })).status).toBe(404);
  });
  it('a reactive result blocks release, and the database blocks it too', async () => {
    const d = await collect(bank);
    await runTests(bank, d.id, 'O+', 'HIV');
    expect((await bank.lab1.get(`/lab/samples/${d.id}`)).body.data.testingStatus).toBe('FAILED');
    expect((await bank.manager.post(`/inventory/units/${d.unit.id}/release`, { confirmed: true })).status).toBe(409);
    await expect(sql("update blood_units set status = 'AVAILABLE' where id = ?", [d.unit.id])).rejects.toThrow();
  });
  it('a repeat test pulls released units back and keeps the old result', async () => {
    const unit = await availableUnit(bank);
    expect((await bank.lab1.post(`/lab/samples/${unit.donationId}/tests`, { testType: 'HIV', reason: 'Quality check' })).status).toBe(201);
    expect(await unitStatus(unit.id)).toBe('QUARANTINED');
    await runTests(bank, unit.donationId, 'O+', 'HIV');
    const sample = (await bank.lab1.get(`/lab/samples/${unit.donationId}`)).body.data;
    expect(sample.testingStatus).toBe('FAILED');
    expect(sample.tests.filter((t: any) => t.testType === 'HIV')).toHaveLength(2);
  });
  it('verified typing corrects a wrong label', async () => {
    const d = await collect(bank, 'A+');
    await runTests(bank, d.id, 'A-');
    const unit = (await bank.manager.get(`/inventory/units/${d.unit.id}`)).body.data;
    expect(unit.bloodGroup).toBe('A-');
    expect(unit.history.map((h: any) => h.type)).toContain('GROUP_CORRECTED');
  });
  it('an outside laboratory sees the sample but not the donor', async () => {
    const lab = await makeOrg('LABORATORY');
    const tech = await makeUser('LAB_TECHNICIAN', lab.id);
    const d = await collect(bank, 'O+', 'RED_CELLS', { labOrganizationId: lab.id, notes: 'private note' });
    const sample = (await tech.get(`/lab/samples/${d.id}`)).body.data;
    expect(sample.canWork).toBe(true);
    expect(sample).not.toHaveProperty('donorId');
    expect(JSON.stringify(sample)).not.toContain('private note');
    expect((await bank.lab1.post(`/lab/tests/${sample.tests[0].id}/result`, { result: 'NEGATIVE' })).status).toBe(404);
  });
});

describe('inventory rules', () => {
  it('separates whole blood into traceable components', async () => {
    const d = await collect(bank, 'O+', 'WHOLE_BLOOD', { volumeMl: 450 });
    const tooMuch = [{ component: 'RED_CELLS', volumeMl: 300 }, { component: 'PLASMA', volumeMl: 200 }];
    expect((await bank.manager.post(`/inventory/units/${d.unit.id}/separate`, { components: tooMuch })).status).toBe(400);
    const res = await bank.manager.post(`/inventory/units/${d.unit.id}/separate`, { components: [{ component: 'RED_CELLS', volumeMl: 250 }, { component: 'PLASMA', volumeMl: 180 }] });
    expect(res.status).toBe(201);
    expect(await unitStatus(d.unit.id)).toBe('PROCESSED');
    const child = (await bank.manager.get(`/inventory/units/${res.body.data[0].id}`)).body.data;
    expect(child.status).toBe('QUARANTINED');
    expect(child.related.find((r: any) => r.parent).id).toBe(d.unit.id);
    expect((await bank.manager.post(`/inventory/units/${d.unit.id}/separate`, { components: [{ component: 'PLASMA', volumeMl: 50 }] })).status).toBe(409);
  });
  it('refuses impossible status changes', async () => {
    const unit = await availableUnit(bank);
    expect((await bank.manager.post(`/inventory/units/${unit.id}/discard`, { reason: 'Broken bag' })).status).toBe(200);
    expect((await bank.manager.post(`/inventory/units/${unit.id}/quarantine`, { reason: 'x' })).status).toBe(409);
    expect((await bank.manager.post(`/inventory/units/${unit.id}/release`, { confirmed: true })).status).toBe(409);
  });
  it('expired units leave stock immediately, even before the hourly job', async () => {
    const unit = await availableUnit(bank, 'AB-', 'PLATELETS');
    expect((await stock(bank.manager, 'AB-', 'PLATELETS')).available).toBe(1);
    await sql(`update blood_units set collected_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-6 days'), expires_at = ${PAST} where id = ?`, [unit.id]);
    expect((await stock(bank.manager, 'AB-', 'PLATELETS')).available).toBe(0);
    expect((await new Client().get('/public/availability?bloodGroup=AB-&component=PLATELETS')).body.data.map((x: any) => x.id)).not.toContain(bank.org.id);
    await runJobs();
    expect(await unitStatus(unit.id)).toBe('EXPIRED');
    expect((await bank.manager.get('/notifications?type=EXPIRING')).body.total).toBeGreaterThan(0);
  });
  it('sends one low-stock alert per day', async () => {
    const fresh = await makeBank();
    await availableUnit(fresh, 'A-');
    await runJobs();
    await runJobs();
    expect((await fresh.manager.get('/notifications?type=LOW_STOCK')).body.total).toBe(1);
  });
});

describe('requests, reservations and transfers', () => {
  async function approved(quantity = 1, group = 'O+') {
    const { id } = (await hospital.post('/requests', requestBody({ fulfillerOrgId: bank.org.id, items: [{ bloodGroup: group, component: 'RED_CELLS', quantity }] }))).body.data;
    expect((await bank.manager.post(`/requests/${id}/review`, { action: 'APPROVE' })).status).toBe(200);
    const item = (await bank.manager.get(`/requests/${id}`)).body.data.items[0];
    return { id, itemId: item.id as string };
  }
  it('runs the whole path: request, reserve, dispatch, receive, crossmatch, issue', async () => {
    const [u1, u2] = [await availableUnit(bank), await availableUnit(bank)];
    const r = await approved(2);
    const step = async (c: Client) => (await c.get('/requests/queue')).body.data.find((x: any) => x.id === r.id)?.next;
    expect(await step(bank.manager)).toMatchObject({ code: 'RESERVE', ours: true, count: 2 });
    expect((await bank.manager.get('/requests/queue')).body.data.find((x: any) => x.id === r.id).items[0].exact).toBeGreaterThanOrEqual(2);
    expect((await bank.manager.post(`/requests/${r.id}/reservations`, { requestItemId: r.itemId, unitIds: [u1.id, u2.id] })).status).toBe(201);
    expect(await step(bank.manager)).toMatchObject({ code: 'DISPATCH', ours: true });
    const extra = await availableUnit(bank);
    expect((await bank.manager.post(`/requests/${r.id}/reservations`, { requestItemId: r.itemId, unitIds: [extra.id] })).status).toBe(409);
    const t1 = await bank.manager.post('/transfers', { requestId: r.id, unitIds: [u1.id], courier: 'Van' });
    expect(t1.status, JSON.stringify(t1.body)).toBe(201);
    expect(await unitStatus(u1.id)).toBe('IN_TRANSIT');
    expect(await step(hospital)).toMatchObject({ code: 'RECEIVE', ours: true, count: 1 });
    expect((await hospital.post(`/transfers/${t1.body.data.id}/receive`, { items: [] })).status).toBe(400);
    expect((await bank.manager.post(`/transfers/${t1.body.data.id}/receive`, { items: [{ unitId: u1.id, accepted: true }] })).status).toBe(404);
    expect((await hospital.post(`/transfers/${t1.body.data.id}/receive`, { items: [{ unitId: u1.id, accepted: true }] })).status).toBe(200);
    expect((await hospital.get(`/requests/${r.id}`)).body.data.status).toBe('PARTIALLY_FULFILLED');
    const t2 = (await bank.manager.post('/transfers', { requestId: r.id, unitIds: [u2.id] })).body.data;
    await hospital.post(`/transfers/${t2.id}/receive`, { items: [{ unitId: u2.id, accepted: true }] });
    expect(await step(hospital)).toMatchObject({ code: 'ISSUE', ours: true, count: 2 });
    const done = (await hospital.get(`/requests/${r.id}`)).body.data;
    expect(done.status).toBe('FULFILLED');
    expect(done.history.map((h: any) => h.toStatus)).toEqual(['PENDING', 'APPROVED', 'PARTIALLY_FULFILLED', 'FULFILLED']);
    const res = done.reservations.find((x: any) => x.unitId === u1.id);
    const issue = { authorizedBy: 'Dr Test', issuedTo: 'Ward 3', confirmed: true };
    expect((await hospital.post(`/reservations/${res.id}/issue`, issue)).body.error.message).toContain('crossmatch');
    await hospital.post(`/reservations/${res.id}/crossmatch`, { result: 'COMPATIBLE', reference: 'XM-1' });
    expect((await hospital.post(`/reservations/${res.id}/issue`, issue)).status).toBe(200);
    expect(await unitStatus(u1.id)).toBe('ISSUED');
    const trace = (await bank.manager.get(`/inventory/units/${u1.id}`)).body.data;
    expect(trace.history.map((h: any) => h.type)).toEqual(['COLLECTED', 'RELEASED', 'RESERVED', 'DISPATCHED', 'RECEIVED', 'ISSUED']);
    const other = done.reservations.find((x: any) => x.unitId === u2.id);
    await hospital.post(`/reservations/${other.id}/crossmatch`, { result: 'INCOMPATIBLE', reference: 'XM-2' });
    expect(await unitStatus(u2.id)).toBe('AVAILABLE');
    expect((await hospital.get(`/requests/${r.id}`)).body.data.status).toBe('PARTIALLY_FULFILLED');
  });
  it('two people cannot reserve the same unit at the same time', async () => {
    const unit = await availableUnit(bank);
    const wants = await Promise.all(Array.from({ length: 8 }, () => approved()));
    const results = await Promise.all(wants.map((r) => bank.manager.post(`/requests/${r.id}/reservations`, { requestItemId: r.itemId, unitIds: [unit.id] })));
    expect(results.map((r) => r.status).sort()).toEqual([201, ...Array(7).fill(409)]);
    const active = await sql('select * from reservations where unit_id = ?', [unit.id]);
    expect(active.filter((a) => a.status === 'ACTIVE')).toHaveLength(1);
  });
  it('one unit cannot be sent to two places at the same time', async () => {
    const unit = await availableUnit(bank);
    const target = await makeOrg('HOSPITAL');
    const results = await Promise.all(Array.from({ length: 6 }, () => bank.manager.post('/transfers', { toOrgId: target.id, unitIds: [unit.id] })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
  });
  it('different groups need an explicit confirmation and unsuitable ones are refused', async () => {
    const neg = await availableUnit(bank, 'O-');
    const b = await availableUnit(bank, 'B+');
    const r = await approved(1, 'A+');
    const reserve = (unitId: string, acknowledgeSubstitution = false) => bank.manager.post(`/requests/${r.id}/reservations`, { requestItemId: r.itemId, unitIds: [unitId], acknowledgeSubstitution });
    expect((await reserve(b.id, true)).status).toBe(400);
    expect((await reserve(neg.id)).status).toBe(400);
    expect((await reserve(neg.id, true)).status).toBe(201);
    const candidates = (await bank.manager.get(`/requests/${r.id}/candidates?itemId=${r.itemId}`)).body.data.units;
    expect(candidates.some((u: any) => u.bloodGroup.startsWith('B') || u.bloodGroup.startsWith('AB'))).toBe(false);
  });
  it('cancelling a request or a transfer gives the units back', async () => {
    const unit = await availableUnit(bank);
    const r = await approved();
    await bank.manager.post(`/requests/${r.id}/reservations`, { requestItemId: r.itemId, unitIds: [unit.id] });
    const t = (await bank.manager.post('/transfers', { requestId: r.id, unitIds: [unit.id] })).body.data;
    expect((await hospital.post(`/requests/${r.id}/cancel`)).status).toBe(409);
    expect((await bank.manager.post(`/transfers/${t.id}/cancel`)).status).toBe(200);
    expect(await unitStatus(unit.id)).toBe('RESERVED');
    expect((await hospital.post(`/requests/${r.id}/cancel`, { note: 'Not needed' })).status).toBe(200);
    expect(await unitStatus(unit.id)).toBe('AVAILABLE');
  });
  it('a rejected or recalled unit arrives in quarantine and does not count as delivered', async () => {
    const [u1, u2] = [await availableUnit(bank), await availableUnit(bank)];
    const r = await approved(2);
    await bank.manager.post(`/requests/${r.id}/reservations`, { requestItemId: r.itemId, unitIds: [u1.id, u2.id] });
    const t = (await bank.manager.post('/transfers', { requestId: r.id, unitIds: [u1.id, u2.id] })).body.data;
    await bank.lab1.post(`/lab/samples/${u2.donationId}/tests`, { testType: 'HCV' });
    await hospital.post(`/transfers/${t.id}/receive`, { items: [{ unitId: u1.id, accepted: false, note: 'Leaking' }, { unitId: u2.id, accepted: true }] });
    expect([await unitStatus(u1.id), await unitStatus(u2.id)]).toEqual(['QUARANTINED', 'QUARANTINED']);
    expect((await hospital.get(`/requests/${r.id}`)).body.data).toMatchObject({ status: 'APPROVED', items: [{ fulfilledQuantity: 0 }] });
  });
  it('unused reservations run out', async () => {
    const unit = await availableUnit(bank);
    const r = await approved();
    await bank.manager.post(`/requests/${r.id}/reservations`, { requestItemId: r.itemId, unitIds: [unit.id] });
    await sql(`update reservations set expires_at = ${PAST} where unit_id = ?`, [unit.id]);
    await runJobs();
    expect(await unitStatus(unit.id)).toBe('AVAILABLE');
  });
});

describe('emergencies and patient requests', () => {
  it('only verified, published emergencies are public, without patient data', async () => {
    const nurse = await makeUser('MEDICAL_STAFF', hospital.user.organization.id);
    const body = requestBody({ priority: 'EMERGENCY', patientReference: 'TOPSECRET-77', contactName: 'Private Nurse', contactPhone: '+1 202 555 0177', notes: 'Private note', publicVisible: true });
    const { id } = (await nurse.post('/requests', body)).body.data;
    const board = async () => (await new Client().get('/public/emergencies?pageSize=100')).body.data as any[];
    expect((await board()).map((e) => e.id)).not.toContain(id);
    expect((await bank.manager.get(`/requests/${id}`)).status).toBe(404);
    expect((await nurse.post(`/requests/${id}/verification`, { verified: true })).status).toBe(403);
    expect((await hospital.post(`/requests/${id}/verification`, { verified: true, publicVisible: true })).status).toBe(200);
    expect((await board()).map((e) => e.id)).toContain(id);
    expect(JSON.stringify(await board())).not.toMatch(/TOPSECRET|Private/);
    const open = await bank.manager.get(`/requests/${id}`);
    expect(open.body.data.patientReference).toBeNull();
    expect((await bank.manager.get('/notifications?type=EMERGENCY')).body.total).toBeGreaterThan(0);
  });
  it('a patient request goes to one organization, which must verify it first', async () => {
    const patient = await makeUser('PATIENT');
    const res = await patient.post('/me/requests', { ...requestBody(), hospitalName: 'Some Hospital', organizationId: bank.org.id });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const { id } = res.body.data;
    expect((await bank.manager.post(`/requests/${id}/review`, { action: 'APPROVE' })).status).toBe(409);
    await bank.manager.post(`/requests/${id}/verification`, { verified: true });
    expect((await bank.manager.post(`/requests/${id}/review`, { action: 'APPROVE' })).status).toBe(200);
    expect((await patient.get(`/me/requests/${id}`)).body.data.status).toBe('APPROVED');
    expect((await patient.get('/notifications')).body.total).toBeGreaterThan(0);
    const other = await makeUser('PATIENT');
    expect((await other.get(`/me/requests/${id}`)).status).toBe(404);
  });
});

describe('reports and exports', () => {
  const keys = ['monthly-donations', 'yearly-donations', 'blood-groups', 'inventory', 'distribution', 'hospital-activity', 'blood-bank-activity', 'donor-activity', 'expired-units', 'discarded-units', 'pending-requests', 'emergency-requests'];
  it.each(keys)('%s works as JSON, CSV and PDF', async (key) => {
    const q = 'bloodGroup=O%2B&component=RED_CELLS&from=2020-01-01';
    expect((await bank.manager.get(`/reports/${key}`)).status).toBe(200);
    expect((await bank.manager.get(`/reports/${key}?${q}&hospitalId=${hospital.user.organization.id}`)).status).toBe(200);
    const csv = await bank.manager.get(`/reports/${key}?format=csv`);
    expect(csv.mime).toBe('text/csv');
    expect(csv.text.split('\r\n').length).toBeGreaterThan(1);
    const pdf = await bank.manager.get(`/reports/${key}?format=pdf`);
    expect(pdf.data!.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.name).toMatch(/\.pdf$/);
  });
  it('numbers match the database and stop at the organization border', async () => {
    const rows = (await bank.manager.get('/reports/yearly-donations')).body.data.rows;
    const [{ n }] = await sql('select count(*) as n from donations where organization_id = ?', [bank.org.id]);
    expect(rows.reduce((a: number, r: any) => a + r.donations, 0)).toBe(n);
    const empty = await makeUser('BLOOD_BANK_ADMIN', (await makeOrg('BLOOD_BANK')).id);
    expect((await empty.get('/reports/yearly-donations')).body.data.rows).toEqual([]);
    const root = await makeUser('SUPER_ADMIN');
    expect((await root.get('/reports/donor-activity')).status).toBe(403);
  });
  it('spreadsheet formulas in exports are defused', async () => {
    const unit = await availableUnit(bank);
    await bank.manager.post(`/inventory/units/${unit.id}/discard`, { reason: '=HYPERLINK("http://evil")' });
    expect((await bank.manager.get('/reports/discarded-units?format=csv')).text).toContain(`'=HYPERLINK`);
  });
});

describe('other endpoints', () => {
  it('lists sort by allowed columns only', async () => {
    const asc = (await bank.manager.get('/inventory/units?sort=unit:asc&pageSize=100')).body.data.map((u: any) => u.unitNo);
    const desc = (await bank.manager.get('/inventory/units?sort=unit:desc&pageSize=100')).body.data.map((u: any) => u.unitNo);
    expect(asc).toEqual([...asc].sort());
    expect(desc).toEqual([...desc].sort().reverse());
    expect((await bank.manager.get('/inventory/units?sort=passwordHash:asc')).status).toBe(200);
    expect((await bank.manager.get('/inventory/units?sort=unit;drop:asc')).status).toBe(400);
    for (const path of ['/donations?sort=volume:desc', '/donors?sort=last:desc', '/requests?sort=due:asc', '/transfers?sort=from:asc', '/lab/samples?sort=status:asc&testing=OPEN', '/inventory/outlook']) expect((await bank.manager.get(path)).status, path).toBe(200);
  });
  it('logos accept real images only', async () => {
    const put = (body: Buffer) => hospital.put('/organization/logo', { base64: body.toString('base64') });
    expect((await put(Buffer.from('<svg onload="alert(1)"/>'))).status).toBe(400);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    expect((await put(png)).status).toBe(200);
    await hospital.refresh();
    expect((await new Client().get(`/public/files/${hospital.user.organization.logoFileId}`)).mime).toBe('image/png');
  });
  it('contact messages reach the platform administrator', async () => {
    const root = await makeUser('SUPER_ADMIN');
    expect((await new Client().post('/public/contact', { name: 'A', email: 'a@test.example', subject: 'Hello', message: 'Hi' })).status).toBe(201);
    expect((await root.get('/platform/messages')).body.data[0].subject).toBe('Hello');
    expect((await root.get('/notifications')).body.data[0].title).toContain('Hello');
  });
  it('dashboards answer for every kind of staff', async () => {
    for (const c of [bank.manager, bank.lab1, hospital]) expect((await c.get('/dashboard')).status).toBe(200);
    const d = (await bank.manager.get('/dashboard')).body.data;
    expect(d.trend).toHaveLength(12);
    expect((await bank.lab1.get('/dashboard')).body.data.donors).toBeNull();
  });
  it('bad input gives clear errors, not crashes', async () => {
    expect((await bank.manager.get('/inventory/units/not-a-uuid')).status).toBe(404);
    expect((await bank.manager.get('/inventory/units?page=-1')).status).toBe(400);
    expect((await bank.manager.get(`/inventory/units?q=${encodeURIComponent("'; drop table users; --")}`)).status).toBe(200);
    expect((await bank.manager.get('/nope')).status).toBe(404);
    for (const body of [null, [], 'text', 7, { fullName: { a: 1 }, city: [], consentData: 'yes' }]) expect((await bank.manager.send('POST', '/donors', body)).status).toBe(400);
  });
  it('compatibility suggestions follow ABO/Rh rules', () => {
    expect(suggestedGroups('O-', 'RED_CELLS')).toEqual(['O-']);
    expect(suggestedGroups('AB+', 'RED_CELLS')).toHaveLength(8);
    expect(suggestedGroups('O+', 'PLASMA')).toHaveLength(8);
    expect(suggestedGroups('AB-', 'PLASMA').every((g) => g.startsWith('AB'))).toBe(true);
    expect(suggestedGroups('A+', 'WHOLE_BLOOD')).toEqual(['A+', 'A-']);
  });
});

import type { Page } from '@playwright/test';
import { demoTest as test, expect } from './helpers.ts';
import { login, PASSWORD, watch } from './helpers.ts';

const main = (page: Page) => page.getByRole('main');
const dialog = (page: Page) => page.getByRole('dialog');
const toast = (page: Page, text: string | RegExp) => expect(page.getByText(text).last()).toBeVisible();

test('blood travels from a new donor to a patient through the screens', async ({ page }) => {
  const problems = watch(page);
  const donor = `Workflow Tester ${Date.now().toString(36)}`;

  await login(page, 'reception');
  await page.goto('/app/donors');
  await page.getByRole('button', { name: 'Register donor' }).click();
  await dialog(page).getByLabel('Full name').fill(donor);
  await dialog(page).getByLabel('Phone').fill('+1 202 555 0142');
  await dialog(page).getByLabel('Blood group').selectOption('A-');
  await dialog(page).getByLabel('The donor agreed that we store').check();
  await dialog(page).getByRole('button', { name: 'Register donor' }).click();
  await expect(page.getByRole('heading', { level: 1, name: donor })).toBeVisible();
  const donorUrl = page.url();
  await page.getByRole('button', { name: 'Verify identity' }).click();
  await dialog(page).getByRole('checkbox').check();
  await dialog(page).getByRole('button', { name: 'Mark as verified' }).click();
  await toast(page, 'Donor verified');
  await expect(page.getByRole('button', { name: 'Record screening' })).toHaveCount(0);

  await login(page, 'bank.staff');
  await page.goto(donorUrl);
  await expect(page.getByRole('link', { name: 'Record donation' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Record screening' }).click();
  await dialog(page).getByLabel('Hemoglobin').fill('14.2');
  await dialog(page).getByLabel('Your decision').selectOption('CLEARED');
  await dialog(page).getByRole('button', { name: 'Save decision' }).click();
  await toast(page, 'Screening saved');
  await main(page).getByRole('link', { name: 'Record donation' }).click();
  await dialog(page).getByLabel('Collected as').selectOption('RED_CELLS');
  await dialog(page).getByRole('button', { name: 'Record donation' }).click();
  await toast(page, /Donation recorded/);
  await page.goto(donorUrl);
  const donationNo = (await main(page).getByText(/^C\d\d-\d+/).first().innerText()).match(/C\d\d-\d+/)![0];

  await login(page, 'lab.one');
  await page.goto('/app/lab');
  const line = page.locator('tr', { hasText: donationNo });
  await line.getByRole('button', { name: 'Enter results' }).click();
  await dialog(page).getByRole('button', { name: 'A-', exact: true }).click();
  for (const button of await dialog(page).getByRole('button', { name: 'Non-reactive' }).all()) await button.click();
  await dialog(page).getByRole('button', { name: 'Save results' }).click();
  await toast(page, /Results saved/);
  await expect(line.getByText('Needs a second technician')).toBeVisible();
  await login(page, 'lab.two');
  await page.goto('/app/lab');
  await line.getByRole('button', { name: 'Verify 5' }).click();
  await dialog(page).getByRole('checkbox').check();
  await dialog(page).getByRole('button', { name: 'Verify results' }).click();
  await toast(page, 'Results verified');
  await expect(line).toHaveCount(0);
  await page.goto(`/app/lab?view=all&q=${donationNo}`);
  await expect(page.locator('tbody').getByText('Passed')).toBeVisible();

  await login(page, 'bank.manager');
  await page.goto(`/app/inventory?view=units&q=${donationNo}`);
  await page.locator('tbody tr').first().click();
  const unitNo = await page.getByRole('heading', { level: 1, name: /^U\d/ }).innerText();
  const unitUrl = page.url();
  await page.getByRole('button', { name: 'Release for use' }).click();
  await dialog(page).getByRole('checkbox').check();
  await dialog(page).getByRole('button', { name: 'Release unit' }).click();
  await toast(page, 'Unit released');
  await page.goto('/app');
  await expect(page.getByText('To do now')).toBeVisible();
  await page.keyboard.press('Control+k');
  await dialog(page).getByPlaceholder('Unit, sample, request, donor or patient').pressSequentially(unitNo);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(unitUrl);
  await page.getByRole('button', { name: 'Print label' }).click();
  await expect(dialog(page).getByRole('img', { name: unitNo })).toBeVisible();
  await page.keyboard.press('Escape');

  await login(page, 'doctor');
  await page.goto('/app/requests/new');
  await page.getByLabel('Blood group').selectOption('A-');
  await page.getByLabel('Priority').selectOption('EMERGENCY');
  await page.getByLabel('Supplier').selectOption({ label: 'Ravi Demo Blood Centre (Blood bank, Lahore, Pakistan)' });
  await page.getByLabel('Patient record').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Send request' }).click();
  await page.waitForURL(/requests\/[0-9a-f-]{36}/);
  const requestUrl = page.url();
  const requestNo = await page.getByRole('heading', { level: 1, name: /^R\d/ }).innerText();

  await login(page, 'bank.manager');
  await page.goto('/app/requests?priority=EMERGENCY');
  await main(page).getByRole('link', { name: new RegExp(requestNo) }).click();
  await expect(page.getByText('Next for us:')).toBeVisible();
  await page.getByRole('button', { name: 'Approve' }).click();
  await toast(page, 'Request approved');
  await page.getByRole('button', { name: 'Reserve units' }).click();
  await dialog(page).locator('label', { hasText: unitNo }).getByRole('checkbox').check();
  await dialog(page).getByRole('button', { name: 'Reserve units' }).click();
  await toast(page, 'Units reserved');
  await page.getByRole('button', { name: 'Dispatch reserved units' }).click();
  await dialog(page).getByLabel('Courier').fill('Van 7');
  await dialog(page).getByRole('button', { name: 'Dispatch' }).click();
  await toast(page, 'Units are on their way');

  await login(page, 'hospital.admin');
  await page.goto('/app/transfers?direction=incoming&status=DISPATCHED');
  await page.locator('tbody tr').first().click();
  await page.getByRole('button', { name: 'Confirm delivery' }).click();
  await dialog(page).getByRole('button', { name: 'Confirm delivery' }).click();
  await toast(page, 'Delivery confirmed');
  await page.goto(requestUrl);
  await expect(page.getByText('Fulfilled').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Issue', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Record crossmatch' }).click();
  await dialog(page).getByLabel('Result').selectOption('COMPATIBLE');
  await dialog(page).getByLabel('Laboratory reference').fill('XM-E2E');
  await dialog(page).getByRole('button', { name: 'Save crossmatch' }).click();
  await toast(page, 'Crossmatch saved');
  await page.getByRole('button', { name: 'Issue', exact: true }).click();
  await dialog(page).getByLabel('Authorizing clinician').fill('Dr Demo');
  await dialog(page).getByLabel('Issued to').fill('Ward 2');
  await dialog(page).getByRole('checkbox').check();
  await dialog(page).getByRole('button', { name: 'Issue unit' }).click();
  await toast(page, 'Unit issued');

  await login(page, 'bank.manager');
  await page.goto(unitUrl);
  for (const step of ['Collected', 'Released', 'Reserved', 'Dispatched', 'Received', 'Issued']) await expect(main(page).getByRole('listitem').filter({ hasText: step }).first()).toBeVisible();
  expect(problems).toEqual([]);
});

test('visitors register as donor, patient and organization, and the administrator approves', async ({ page }) => {
  const stamp = Date.now().toString(36);
  const account = async (kind: string, prefix = '') => {
    if (page.url().startsWith('http')) await page.evaluate(() => (window as any).__TAURI_INTERNALS__.invoke('api', { method: 'POST', path: '/auth/logout', body: {} }));
    await page.goto(`/register?as=${kind}`);
    await page.locator(`[name="${prefix}fullName"]`).fill(`New ${kind}`);
    await page.locator(`[name="${prefix}email"]`).fill(`${kind}.${stamp}@test.example`);
    await page.locator(`[name="${prefix}phone"]`).fill('+1 202 555 0155');
    await page.locator(`[name="${prefix}password"]`).fill(PASSWORD);
  };
  await account('donor');
  await page.getByLabel('Date of birth').fill('1992-03-04');
  await page.getByLabel('Sex').selectOption('FEMALE');
  await page.getByLabel('Country').selectOption('PK');
  await page.getByLabel('City').fill('Multan');
  await page.getByLabel('SoftBloodBridge may store').check();
  await page.getByLabel('Verified organizations may find me').check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Hello, New' })).toBeVisible();
  await page.getByRole('button', { name: 'Set me as unavailable' }).click();
  await expect(page.getByRole('button', { name: 'Set me as available' })).toBeVisible();

  await account('patient');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('link', { name: 'New request' }).first().click();
  await page.getByLabel('Send to').selectOption({ label: 'Ravi Demo Blood Centre (Blood bank, Lahore, Pakistan)' });
  await page.getByLabel('Hospital where the patient').fill('City Hospital');
  await page.getByLabel('Blood group').selectOption('B+');
  await page.getByLabel('Country').selectOption('PK');
  await page.getByLabel('City').fill('Lahore');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText('still has to verify this request')).toBeVisible();

  await account('organization', 'admin.');
  await page.getByLabel('Type').selectOption('HOSPITAL');
  await page.getByLabel('Organization name').fill(`Hospital ${stamp}`);
  await page.getByLabel('Country').selectOption('AR');
  await page.getByLabel('City').fill('Rosario');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Waiting for approval')).toBeVisible();

  await login(page, 'superadmin');
  await page.goto(`/app/admin/organizations?q=${stamp}`);
  await page.getByRole('button', { name: 'Review' }).click();
  await dialog(page).getByRole('checkbox').check();
  await dialog(page).getByRole('button', { name: 'Approve' }).click();
  await toast(page, 'Organization approved');
});

test('invitations, settings and exports work', async ({ page }) => {
  await login(page, 'bank.admin');
  await page.goto('/app/staff');
  await page.getByRole('button', { name: 'Invite staff' }).click();
  const email = `invitee.${Date.now().toString(36)}@test.example`;
  await dialog(page).getByLabel('Email').fill(email);
  await dialog(page).getByLabel('Role').selectOption('RECEPTIONIST');
  await dialog(page).getByRole('button', { name: 'Create invitation' }).click();
  const code = await page.getByLabel('One-time code').innerText();
  await dialog(page).getByRole('button', { name: 'Close' }).last().click();

  await page.goto('/app/organization?view=settings');
  await page.getByLabel('Alert when fewer units than').fill('4');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await toast(page, 'Changes saved');

  await page.goto('/app/reports?report=inventory');
  for (const kind of ['CSV', 'PDF']) {
    await page.getByRole('button', { name: `Save as ${kind}` }).click();
    await toast(page, new RegExp(`Saved as .*\\.${kind.toLowerCase()}$`));
  }
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.goto('/login');
  await page.getByRole('link', { name: 'I have a code' }).click();
  await page.getByLabel('One-time code').fill(code);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Full name').fill('Invited Person');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('**/app');
  await expect(page.getByRole('link', { name: 'Donors', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Log in' })).toBeVisible();
});

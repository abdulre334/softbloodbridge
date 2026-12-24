import type { Page } from '@playwright/test';
import { expect, login, PASSWORD, settled, test, watch } from './helpers.ts';

const dialog = (page: Page) => page.getByRole('dialog');
const toast = (page: Page, text: string | RegExp) => expect(page.getByText(text).last()).toBeVisible();

async function setUp(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Start with my own records/ }).click();
  await page.getByLabel('Full name').fill('Amina Owner');
  await page.getByLabel('Email').fill('owner@test.example');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create administrator' }).click();
  await expect(dialog(page).getByRole('heading', { name: 'Add organization' })).toBeVisible();
}

test('a new installation is set up, gets its first blood bank, and survives a restore', async ({ page, fresh }) => {
  const problems = watch(page);
  await setUp(page);
  await dialog(page).getByLabel('Type').selectOption('BLOOD_BANK');
  await dialog(page).getByLabel('Name', { exact: true }).fill('First Bank');
  await dialog(page).getByLabel('Country').selectOption('PK');
  await dialog(page).getByLabel('City').fill('Gujranwala');
  await dialog(page).getByLabel('Email of its first administrator').fill('bank@test.example');
  await dialog(page).getByRole('button', { name: 'Add organization' }).click();
  const code = await page.getByLabel('One-time code').innerText();
  expect(code).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/);
  await dialog(page).getByRole('button', { name: 'Close' }).last().click();
  await expect(page.getByText('First Bank')).toBeVisible();

  await page.getByRole('link', { name: 'Backup and restore' }).click();
  await expect(page.getByText('There is no backup yet')).toBeVisible();
  await page.getByRole('button', { name: 'Back up now' }).click();
  await toast(page, 'Backup saved');
  await expect(page.getByText('made by hand')).toBeVisible();
  await page.getByRole('checkbox').click();
  await expect.poll(() => fresh.options.dailyBackup).toBe(false);

  // A change after the backup must be gone after the restore.
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.goto('/accept-invite');
  await page.getByLabel('One-time code').fill(code.toLowerCase().replaceAll('-', ' '));
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Full name').fill('Bank Person');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('**/app');
  await login(page, 'owner@test.example');
  await page.goto('/app/admin/users');
  await expect(page.getByText('Bank Person')).toBeVisible();
  await page.goto('/app/data');
  await page.getByRole('button', { name: 'Restore', exact: true }).last().click();
  await dialog(page).getByRole('button', { name: 'Restore', exact: true }).click();
  await toast(page, 'Backup restored. Log in again.');
  await login(page, 'owner@test.example');
  await page.goto('/app/admin/users');
  await settled(page);
  await expect(page.getByText('Bank Person')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('the demo opens from the first screen and leads back', async ({ page, fresh }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Look around with demo data/ }).click();
  await page.getByRole('button', { name: 'Blood bank manager' }).click({ timeout: 60_000 });
  await page.getByRole('main').getByRole('button', { name: 'Log in', exact: true }).click();
  await page.waitForURL('**/app');
  await page.getByRole('button', { name: 'Leave the demo' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome to SoftBloodBridge' })).toBeVisible();
  expect(fresh.demo).toBe(false);
});

test('shortcuts, zoom and the automatic lock work', async ({ page, fresh }) => {
  await page.clock.install();
  await setUp(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+b');
  await expect(page.getByRole('heading', { level: 1, name: 'Backup and restore' })).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Use dark theme' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.keyboard.press('Control+Equal');
  expect(await page.evaluate(() => document.documentElement.style.zoom)).toBe('1.1');
  await page.keyboard.press('Control+Digit0');
  await page.clock.fastForward('14:00');
  await expect(page.getByRole('heading', { level: 1, name: 'Backup and restore' })).toBeVisible();
  await page.mouse.move(300, 300);
  await page.mouse.move(310, 310);
  await page.clock.fastForward('14:00');
  await expect(page.getByRole('heading', { level: 1, name: 'Backup and restore' })).toBeVisible();
  await page.clock.fastForward('02:00');
  await toast(page, 'Locked because nobody used it for a while.');
  await expect(page.getByRole('heading', { level: 1, name: 'Log in' })).toBeVisible();
  expect((await fresh.ask({ session: fresh.session, method: 'GET', path: '/auth/me', body: null })).body.data).toBeNull();
});

test('a damaged database shows the recovery screen instead of an empty program', async ({ page, fresh }) => {
  fresh.problem = 'The database file is damaged.';
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your records could not be opened' })).toBeVisible();
  await expect(page.getByText('The database file is damaged.')).toBeVisible();
  await page.getByRole('button', { name: 'Open the backup folder' }).click();
  await expect.poll(() => fresh.calls.some(([c]) => c === 'open_place')).toBe(true);
});

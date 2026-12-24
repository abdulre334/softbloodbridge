import { demoTest as test, expect } from './helpers.ts';
import { login, overflow, settled, watch } from './helpers.ts';

const PUBLIC = ['/privacy', '/login', '/register', '/register?as=donor', '/register?as=patient', '/register?as=organization', '/forgot-password', '/reset-password', '/accept-invite'];
const ROLES = ['superadmin', 'bank.admin', 'bank.manager', 'bank.staff', 'lab.one', 'reception', 'hospital.admin', 'doctor', 'nurse', 'lab.admin', 'ngo.admin', 'pending.admin', 'donor', 'patient'];
const SIZES = [{ width: 1360, height: 900 }, { width: 820, height: 1180 }, { width: 390, height: 844 }];

test('screens before the login work at every size and every internal link resolves', async ({ page }) => {
  const problems = watch(page);
  const links = new Set<string>();
  for (const size of SIZES) {
    await page.setViewportSize(size);
    for (const path of PUBLIC) {
      await page.goto(path);
      await settled(page);
      await expect(page.locator('h1')).toHaveCount(1);
      expect(await overflow(page), `${path} at ${size.width}px`).toBeLessThanOrEqual(0);
      for (const href of await page.locator('a[href^="/"]').evaluateAll((a) => a.map((x) => x.getAttribute('href')!))) links.add(href);
    }
  }
  for (const href of links) {
    await page.goto(href);
    await expect(page.getByText('Page not found'), href).toHaveCount(0);
  }
  expect(problems).toEqual([]);
});

for (const role of ROLES) {
  test(`${role}: every menu page, tab and first record opens`, async ({ page }) => {
    const problems = watch(page);
    await login(page, role);
    const menu = await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link').evaluateAll((a) => a.map((x) => x.getAttribute('href')!));
    const paths = [...menu, '/app/notifications', '/app/account', ...(menu.includes('/app/inventory') ? ['/app/inventory?view=units', '/app/inventory?view=history'] : []), ...(menu.includes('/app/organization') ? ['/app/organization?view=departments', '/app/organization?view=settings'] : [])];
    for (const path of paths) {
      await page.goto(path);
      await settled(page);
      await expect(page.locator('h1'), path).toHaveCount(1);
      await expect(page.getByText('You do not have access')).toHaveCount(0);
      for (const size of SIZES) {
        await page.setViewportSize(size);
        expect(await overflow(page), `${path} at ${size.width}px`).toBeLessThanOrEqual(0);
      }
      await page.setViewportSize(SIZES[0]!);
      const row = page.locator('tbody tr.cursor-pointer').first();
      if (await row.count()) {
        await row.locator('td').first().click();
        await settled(page);
        expect(page.url(), path).not.toMatch(new RegExp(`${path.replace(/[?]/g, '\\?')}$`));
      }
    }
    expect(problems).toEqual([]);
  });
}

test('pages without permission explain themselves, and visitors go to the login page', async ({ page }) => {
  await page.goto('/app/inventory');
  await expect(page).toHaveURL(/\/login\?next=/);
  await login(page, 'reception');
  await page.goto('/app/staff');
  await expect(page.getByText('You do not have access to this page')).toBeVisible();
  await page.goto('/login?next=https://evil.example');
  await expect(page).toHaveURL(/\/app$/);
});

test('dark mode and right-to-left Urdu keep the layout intact', async ({ page }) => {
  await login(page, 'bank.manager');
  await page.getByRole('button', { name: 'Use dark theme' }).click();
  await page.goto('/app/account');
  await page.locator('main').getByLabel('Language').last().selectOption('ur');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  for (const path of ['/app', '/app/inventory', '/app/requests', '/app/account']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('html')).toHaveClass(/dark/);
    expect(await overflow(page), path).toBeLessThanOrEqual(0);
  }
});

test('the program opens at the login, not at a website', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await login(page, 'donor');
  await page.getByRole('link', { name: 'Find blood' }).click();
  await page.getByRole('button', { name: 'O+', exact: true }).click();
  await expect(page.getByText('Ravi Demo Blood Centre').first()).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL(/\/app$/);
});

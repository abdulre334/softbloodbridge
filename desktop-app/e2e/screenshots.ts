/** Makes the pictures for the README from the real program with demo data: npm run screenshots */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { login, settled, Shell } from './helpers.ts';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/screenshots');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const context = await browser.newContext({ baseURL: 'http://127.0.0.1:4173', viewport: { width: 1360, height: 850 }, deviceScaleFactor: 1.5, reducedMotion: 'reduce' });
const shots = async (shell: Shell, work: (page: import('@playwright/test').Page, take: (name: string, url?: string) => Promise<void>) => Promise<void>) => {
  const page = await context.newPage();
  await shell.attach(page);
  await work(page, async (name, url) => {
    if (url) await page.goto(url);
    await settled(page);
    // The website says under the pictures that the data is fictional.
    await page.addStyleTag({ content: '.demo-banner { display: none; }' });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(out, `${name}.png`) });
  });
  await page.close();
  shell.close();
};
const demo = new Shell(true);
await demo.seed();
await shots(demo, async (page, take) => {
  await login(page, 'bank.manager');
  await take('dashboard', '/app');
  await take('inventory', '/app/inventory');
  await take('requests', '/app/requests');
  await take('reports', '/app/reports');
  await page.goto('/app/inventory?view=units&status=AVAILABLE');
  await page.locator('tbody tr.cursor-pointer').first().click();
  await take('unit');
  await page.evaluate(() => localStorage.setItem('bb-theme', 'dark'));
  await take('dashboard-dark', '/app');
  await page.evaluate(() => { localStorage.setItem('bb-theme', 'light'); localStorage.setItem('bb-language', 'ur'); });
  await take('dashboard-urdu', '/app');
  await page.evaluate(() => localStorage.clear());
  await login(page, 'lab.one');
  await take('laboratory', '/app/lab');
  await login(page, 'reception');
  await take('donors', '/app/donors');
});
const empty = new Shell(false);
await shots(empty, async (page, take) => {
  await take('first-start', '/');
  await page.getByRole('button', { name: /Start with my own records/ }).click();
  await page.getByLabel('Full name').fill('Sample Administrator');
  await page.getByLabel('Email').fill('admin@example.org');
  await page.getByLabel('Password').fill('SamplePassword1');
  await page.getByRole('button', { name: 'Create administrator' }).click();
  await page.getByRole('dialog').waitFor();
  await page.goto('/app/data');
  await page.getByRole('button', { name: 'Back up now' }).click();
  await page.getByText('Backup saved').waitFor();
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await take('backup');
});
await browser.close();

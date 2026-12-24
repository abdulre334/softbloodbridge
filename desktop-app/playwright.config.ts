import { defineConfig } from '@playwright/test';

/** Drives the built interface against the real Rust core. The Windows window itself is not part of these tests. */
export default defineConfig({
  testDir: 'e2e', timeout: 180_000, workers: 1, retries: 0, reporter: 'list', outputDir: 'test-results',
  use: { baseURL: 'http://127.0.0.1:4173', viewport: { width: 1360, height: 900 }, contextOptions: { reducedMotion: 'reduce' /* test machines have no graphics card */ }, trace: 'retain-on-failure', launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {} },
  webServer: { command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort', url: 'http://127.0.0.1:4173', reuseExistingServer: true },
});

// Real-browser login contrast regression. Run against the actual user-facing
// server, not just jsdom or a fresh server that can hide stale generated CSS.
// Use installed Playwright, or PLAYWRIGHT_MODULE=/absolute/path/to/index.mjs.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const modulePath = process.env.PLAYWRIGHT_MODULE;
const { chromium } = await import(modulePath ? pathToFileURL(resolve(modulePath)).href : 'playwright');
const baseURL = process.env.THEME_TEST_URL ?? 'http://localhost:5173';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'chrome' });
const results = [];

async function checkContrast(page, mode) {
  await page.mouse.move(0, 0);
  await page.waitForTimeout(250);
  const measurements = await page.locator('main > section').evaluate((card) => {
    const rgba = (value) => {
      const numbers = value.match(/[\d.]+/g)?.map(Number);
      if (!numbers || numbers.length < 3) throw new Error(`Unsupported color: ${value}`);
      return [...numbers.slice(0, 3), numbers[3] ?? 1];
    };
    const luminance = (rgb) => rgb.slice(0, 3).map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
    const background = (node) => {
      let color = [255, 255, 255];
      const ancestors = [];
      for (let current = node; current; current = current.parentElement) ancestors.unshift(current);
      for (const ancestor of ancestors) {
        const layer = rgba(getComputedStyle(ancestor).backgroundColor);
        color = color.map((value, i) => layer[i] * layer[3] + value * (1 - layer[3]));
      }
      return color;
    };
    const style = getComputedStyle(card);
    const expected = (token) => rgba(`rgb(${style.getPropertyValue(token).trim().split(/\s+/).join(', ')})`).slice(0, 3);
    const nodes = [...card.querySelectorAll('h1, h2, p, label, input, button, [role="alert"]')];
    const pairs = nodes.filter((node) => node.getClientRects().length > 0).map((node) => {
      const foreground = rgba(getComputedStyle(node).color);
      const bg = background(node);
      const painted = foreground.slice(0, 3).map((value, i) => value * foreground[3] + bg[i] * (1 - foreground[3]));
      const a = luminance(painted);
      const b = luminance(bg);
      return {
        element: node.tagName.toLowerCase(),
        label: node.getAttribute('aria-label') ?? node.textContent.trim().slice(0, 70) ?? node.getAttribute('type'),
        contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
      };
    });
    return {
      card: rgba(style.backgroundColor).slice(0, 3), expectedCard: expected('--surface'),
      button: rgba(getComputedStyle(card.querySelector('button[type="submit"]')).backgroundColor).slice(0, 3),
      expectedButton: expected('--green'), pairs,
    };
  });
  assert.deepEqual(measurements.card, measurements.expectedCard, `${mode}: stale/non-themed card background`);
  assert.deepEqual(measurements.button, measurements.expectedButton, `${mode}: stale/missing button background`);
  for (const pair of measurements.pairs) {
    assert.ok(pair.contrast >= 4.5, `${mode}: ${pair.element} "${pair.label}" contrast ${pair.contrast.toFixed(2)}:1 < 4.5:1`);
  }
  return Math.min(...measurements.pairs.map((pair) => pair.contrast));
}

try {
  for (const width of [1440, 390]) {
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({
        viewport: { width, height: 1000 }, colorScheme: theme === 'dark' ? 'light' : 'dark',
      });
      try {
        await context.addInitScript((savedTheme) => {
          if (!localStorage.getItem('optishift.theme')) localStorage.setItem('optishift.theme', savedTheme);
        }, theme);
        const page = await context.newPage();
        const pageErrors = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        await page.goto(baseURL);
        await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
        assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
        const normal = await checkContrast(page, `${theme}/${width}/login`);
        if (process.env.THEME_SCREENSHOTS) {
          await page.screenshot({ path: resolve(process.env.THEME_SCREENSHOTS, `login-${theme}-${width}.png`), fullPage: true });
        }
        // Exercise the visible error without sending passwords to the backend.
        await page.route('**/api/v1/auth/login', (route) => route.fulfill({
          status: route.request().method() === 'OPTIONS' ? 204 : 401,
          headers: {
            'access-control-allow-origin': new URL(baseURL).origin,
            'access-control-allow-methods': 'POST, OPTIONS',
            'access-control-allow-headers': 'Content-Type',
            'content-type': 'application/json',
          },
          body: route.request().method() === 'OPTIONS' ? '' : JSON.stringify({ detail: 'Contrast test: invalid credentials' }),
        }));
        await page.getByLabel('Email', { exact: true }).fill('contrast-check@example.test');
        await page.getByLabel('Password', { exact: true }).fill('invalid-test-password');
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
        await page.getByRole('alert').waitFor();
        const error = await checkContrast(page, `${theme}/${width}/error`);
        await page.getByRole('button', { name: 'First run? Set up the owner account' }).click();
        await page.getByRole('heading', { name: 'Set up the workspace owner' }).waitFor();
        const bootstrap = await checkContrast(page, `${theme}/${width}/bootstrap`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'Mobile document overflow');
        await page.getByRole('button', { name: theme === 'dark' ? 'Use light mode' : 'Use dark mode' }).click();
        const switched = theme === 'dark' ? 'light' : 'dark';
        assert.equal(await page.locator('html').getAttribute('data-theme'), switched);
        await checkContrast(page, `${switched}/${width}/switched`);
        await page.reload();
        await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
        assert.equal(await page.locator('html').getAttribute('data-theme'), switched);
        await checkContrast(page, `${switched}/${width}/reloaded`);
        assert.deepEqual(pageErrors, []);
        results.push({ width, theme, minimumContrast: Number(Math.min(normal, error, bootstrap).toFixed(2)) });
      } finally {
        await context.close();
      }
    }
  }
  console.log(JSON.stringify({ result: 'passed', baseURL, results }, null, 2));
} finally {
  await browser.close();
}

// Public site: legal pages, links, 404, SEO tags, cookie-free by default.
import { test, expect } from '@playwright/test';

test('footer links work: legal pages, phone and email', async ({ page }) => {
  await page.goto('/');
  for (const [text, path, h1] of [['Privacy Policy', '/privacy', 'Privacy Policy'], ['Terms & Conditions', '/terms', 'Terms and Conditions'], ['Refund & cancellation', '/refund', 'Refund & Cancellation Policy'], ['Cookie policy', '/cookies', 'Cookie Policy'], ['Grievances & data requests', '/grievance', 'Grievances & data requests']]) {
    await page.goto('/'); await page.locator('footer').getByRole('link', { name: text }).click();
    await expect(page).toHaveURL(new RegExp(path + '$')); await expect(page.locator('h1')).toHaveText(h1);
    await expect(page.getByRole('link', { name: 'manoj@theramify.in' }).first()).toHaveAttribute('href', /^mailto:/);
  }
  await page.goto('/');
  await expect(page.locator('footer a[href="tel:+918073669684"]')).toBeVisible();
  await expect(page.locator('a.wafloat')).toHaveAttribute('href', /wa\.me\/918073669684/);
  await expect(page.locator('a.brand').first()).toHaveAttribute('href', '/');
});

test('every link on the home page points somewhere real', async ({ page, request }) => {
  await page.goto('/');
  const hrefs = await page.$$eval('a[href]', as => [...new Set(as.map(a => a.getAttribute('href')))]);
  for (const h of hrefs.filter(h => h.startsWith('/') && !h.startsWith('/#'))) expect((await request.get(h)).status(), h).toBe(200);
  for (const h of hrefs.filter(h => /^https?:/.test(h))) expect(h).toMatch(/^https:\/\/(wa\.me|theramify\.in)/);
  // every clickable element has a handler
  const acts = await page.$$eval('[data-act]', els => [...new Set(els.map(e => e.dataset.act))]);
  const missing = await page.evaluate(a => a.filter(x => typeof ACT[x] !== 'function'), acts); // eslint-disable-line no-undef
  expect(missing).toEqual([]);
});

test('custom 404 page', async ({ page }) => {
  const r = await page.goto('/this-page-does-not-exist');
  expect(r.status()).toBe(404); await expect(page.locator('h1')).toHaveText('Page not found');
  await page.getByRole('link', { name: 'Go to the home page' }).click(); await expect(page.locator('h1').first()).toContainText('Run your tuition');
});

test('SEO basics: one H1, title, description, canonical, social image, structured data, robots', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page).toHaveTitle(/Ramshala — tuition, coaching/);
  expect(await page.getAttribute('meta[name=description]', 'content')).toMatch(/free trial/);
  expect(await page.getAttribute('link[rel=canonical]', 'href')).toMatch(/^http:\/\/localhost:8090\/$/);
  expect(await page.getAttribute('meta[property="og:image"]', 'content')).toMatch(/og-image\.png$/);
  expect(JSON.parse(await page.locator('script[type="application/ld+json"]').textContent())['@graph'][1].name).toBe('Ramshala');
  expect((await request.get('/og-image.png')).status()).toBe(200); expect((await request.get('/favicon.svg')).status()).toBe(200);
  expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap:');
});

test('no cookies or third-party requests on the public site', async ({ page, context }) => {
  const external = []; page.on('request', r => { if (!r.url().startsWith('http://localhost:8090') && !r.url().startsWith('data:')) external.push(r.url()); });
  await page.goto('/'); await page.waitForLoadState('networkidle');
  expect(external).toEqual([]);
  expect(await context.cookies()).toEqual([]);
  await expect(page.locator('.ckb')).toHaveCount(0); // no banner needed while analytics is off
});

test('a class name containing HTML cannot run code for teachers or owners', async ({ page }) => {
  await page.goto('/app'); await page.fill('#lph', '98765 43210'); await page.fill('#lpw', 'ramshala-demo'); await page.click('[data-act=lvlogin]');
  await page.click('[data-act=nav][data-v=team]');
  await page.fill('#ncn', '<img src=x onerror="window.__pwn=1">'); await page.click('[data-act=lvcladd]');
  await page.selectOption('#bc', { index: (await page.locator('#bc option').count()) - 1 });
  await page.fill('#bs', '<svg onload="window.__pwn=2">'); await page.fill('#bti', '1 PM'); await page.check('.bday[value="1"]'); await page.click('[data-act=addbatch]');
  for (const v of ['team', 'marks', 'attendance', 'students', 'settings', 'notices']) await page.click(`[data-act=nav][data-v=${v}]`);
  expect(await page.evaluate(() => window.__pwn)).toBeUndefined();
  await page.click('[data-act=nav][data-v=team]');
  await expect(page.locator('main table').getByText('<img src=x onerror="window.__pwn=1">').first()).toBeVisible();
});

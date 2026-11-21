import { test, expect } from '@playwright/test';
import { nav, toast } from './helpers.js';

test('Starter plan: teachers type marks (no microphone), save works', async ({ page, request }) => {
  const admin = { authorization: 'Bearer test-admin' };
  const centres = await (await request.get('/api/admin/centres', { headers: admin })).json();
  const sunrise = centres.find(c => c.name === 'Sunrise Tutorials');
  await request.patch('/api/admin/centres/' + sunrise.id, { headers: admin, data: { plan: 'starter', sub_status: 'active' } });
  try {
    await page.goto('/app'); await page.fill('#lph', '98450 10001'); await page.fill('#lpw', 'teacher-demo'); await page.click('[data-act=lvlogin]');
    await expect(page.locator('.shell')).toBeVisible();
    await expect(page.locator('[data-act=vmic]')).toHaveCount(0);
    await page.fill('#vt', '10th A maths class test out of 20. Rahul 15, Priya 17');
    await page.click('[data-act=vparse]'); await page.click('[data-act=rconfirm]');
    await expect(toast(page)).toContainText('Saved');
  } finally {
    await request.patch('/api/admin/centres/' + sunrise.id, { headers: admin, data: { plan: 'growth', sub_status: 'active' } });
  }
  void nav;
});

test('Starter plan: owner sees only Starter screens, plan limits and WhatsApp alert options', async ({ page, request }) => {
  const admin = { authorization: 'Bearer test-admin' };
  const sunrise = (await (await request.get('/api/admin/centres', { headers: admin })).json()).find(c => c.name === 'Sunrise Tutorials');
  await request.patch('/api/admin/centres/' + sunrise.id, { headers: admin, data: { plan: 'starter', sub_status: 'active' } });
  try {
    await page.goto('/app'); await page.fill('#lph', '98765 43210'); await page.fill('#lpw', 'ramshala-demo'); await page.click('[data-act=lvlogin]');
    await expect(page.locator('.shell')).toBeVisible();
    for (const v of ['enquiries', 'ai', 'knowledge']) await expect(page.locator(`nav [data-act=nav][data-v=${v}], .side [data-act=nav][data-v=${v}]`)).toHaveCount(0);
    await expect(page.getByText('At-risk students').first()).toBeVisible();
    await expect(page.getByText('Growth plan').first()).toBeVisible();
    await page.click('[data-act=nav][data-v=settings]');
    await expect(page.getByText('Plan limits · Starter')).toBeVisible();
    await expect(page.locator('#alA')).toBeVisible();
    await page.click('[data-act=nav][data-v=notices]');
    await expect(page.locator('#nsend')).toBeVisible();
  } finally {
    await request.patch('/api/admin/centres/' + sunrise.id, { headers: admin, data: { plan: 'growth', sub_status: 'active' } });
  }
});

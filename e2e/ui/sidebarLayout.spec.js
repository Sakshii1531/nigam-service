import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { API, call, lastOtp } from '../helpers/partnerApplicant.js';

// Settings → Sidebar: a Super Admin creates a category, moves links into it by
// drag and drop and by "Move to", renames a category, saves, and the sidebar
// follows; "Reset to default" brings the original menu back.
async function adminSession(request) {
  const email = `sidebar-${randomUUID().slice(0, 8)}@e2e.test`;
  await request.post(`${API}/_dev/test-user`, { data: { role: 'super_admin', email, password: 'password123', name: 'Menu Admin' } });
  await call(request, 'post', '/auth/login', '', { role: 'super_admin', identifier: email, password: 'password123' });
  return call(request, 'post', '/auth/otp/verify', '', { role: 'super_admin', identifier: email, code: await lastOtp(request, email) });
}
// Header and link texts of the sidebar, in order.
const menuText = page => page.locator('div.overflow-y-auto').first().evaluate(el => [...el.children].map(c => c.textContent.trim()));

test('a Super Admin rearranges the sidebar into their own categories and can reset it', async ({ page, request }) => {
  test.setTimeout(120_000);
  const admin = await adminSession(request);
  await call(request, 'put', '/super-admin/settings/sidebar-layout', admin.accessToken, { layout: null });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.addInitScript(v => { localStorage.setItem('ncc_access_token_super_admin', v.accessToken); localStorage.setItem('ncc_refresh_token_super_admin', v.refreshToken); localStorage.setItem('ncc_user_super_admin', JSON.stringify(v.user)); localStorage.setItem('admin_sidebar_open', 'true'); }, admin);
  await page.goto('/super-admin/settings?tab=sidebar');
  await expect(page.getByRole('heading', { name: 'Sidebar menu' })).toBeVisible();
  const save = page.getByRole('button', { name: 'Save menu' });
  await expect(save).toBeDisabled();

  // A new category, then links into it: one by "Move to", one by drag and drop.
  await page.getByLabel('New category').fill('Daily work');
  await page.getByRole('button', { name: 'Add category' }).click();
  const daily = page.getByRole('region', { name: 'Category Daily work' });
  await expect(daily.getByText('Empty: drag links here')).toBeVisible();
  // Move the new category up to just below the top one.
  for (let i = 0; i < 30; i++) {
    const up = daily.getByRole('button', { name: 'Move category up' });
    if (await up.isDisabled()) break;
    await up.click();
  }
  await expect(page.getByRole('region').nth(0)).toHaveAccessibleName('Category Daily work');
  await daily.getByRole('button', { name: 'Move category down' }).click();
  await page.getByLabel('Move NCC Shield Verification to').selectOption({ label: 'Daily work' });
  await expect(daily.getByText('NCC Shield Verification')).toBeVisible();
  await page.getByRole('listitem').filter({ hasText: 'Service Requests' }).dragTo(daily.getByRole('listitem').filter({ hasText: 'NCC Shield Verification' }));
  await expect(daily.getByRole('listitem')).toHaveText([/Service Requests/, /NCC Shield Verification/]);
  // Rename a category.
  await page.getByRole('region', { name: 'Category OPERATIONS' }).getByLabel('Category name').fill('Field operations');
  // Only the first category may stay without a heading.
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByText('Sidebar menu saved for all Super Admins')).toBeVisible();
  if (process.env.SPM_SHOTS) await page.screenshot({ path: `${process.env.SPM_SHOTS}/sidebar-editor.png` });

  const menu = await menuText(page);
  expect(menu.indexOf('Daily work')).toBeGreaterThan(-1);
  expect(menu.slice(menu.indexOf('Daily work'), menu.indexOf('Daily work') + 3)).toEqual(['Daily work', 'Service Requests', 'NCC Shield Verification']);
  expect(menu).toContain('Field operations');
  expect(menu).not.toContain('OPERATIONS');
  expect(menu.filter(t => t === 'NCC Shield Verification')).toHaveLength(1);

  // Saved on the server: a fresh page load shows the same menu.
  await page.goto('/super-admin/cities');
  expect((await menuText(page)).slice(0, 5)).toEqual(menu.slice(0, 5));
  await page.locator('div.overflow-y-auto').first().getByRole('link', { name: 'NCC Shield Verification' }).click();
  await expect(page).toHaveURL(/warranty-verification/);

  // Reset to default.
  await page.goto('/super-admin/settings?tab=sidebar');
  page.once('dialog', d => d.accept());
  await page.getByRole('button', { name: 'Reset to default' }).click();
  await expect(page.getByText('Sidebar menu reset to the default')).toBeVisible();
  const reset = await menuText(page);
  expect(reset).toContain('OPERATIONS');
  expect(reset).not.toContain('Daily work');
  expect(errors).toEqual([]);
});

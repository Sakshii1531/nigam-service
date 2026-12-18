import { test, expect } from '@playwright/test';
import { randomUUID, createHmac } from 'node:crypto';

// The AMC section (separate from NCC Shield): appliance → age, plan, units →
// one checkout → pay → book the first visit; My AMC; Super Admin's AMC pages.
const API = `${process.env.UI_API_ORIGIN || 'http://localhost:4111'}/api/v1`;
const STUB_SECRET = 'dev-only-razorpay-stub-secret-never-used-in-production';
const SHOTS = process.env.SPM_SHOTS;
const SHOT_CSS = '[aria-label="Notifications"] { display: none !important; }';
const phone = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
async function call(request, method, path, token, data) {
  const response = await request[method](`${API}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, ...(data ? { data } : {}) });
  const body = await response.json();
  expect(response.ok(), `${method} ${path}: ${JSON.stringify(body.error)}`).toBeTruthy();
  return body.data;
}
async function session(request, role) {
  const identifier = role === 'customer' ? phone() : `amc-${randomUUID()}@e2e.test`;
  await call(request, 'post', '/_dev/test-user', null, { role, ...(role === 'customer' ? { phone: identifier, name: 'Meena Joshi' } : { email: identifier }), password: 'password123' });
  const loginSession = await call(request, 'post', '/auth/login', null, { role, identifier, password: 'password123' });
  if (role === 'customer') return loginSession;
  const { code } = await call(request, 'get', `/_dev/last-otp/${encodeURIComponent(identifier)}`);
  return call(request, 'post', '/auth/otp/verify', null, { role, identifier, code });
}

test('a customer buys an AMC in three steps without uploading anything, and Super Admin sees it on the AMC desk', async ({ browser, request }) => {
  test.setTimeout(150_000);
  const admin = await session(request, 'super_admin'), customer = await session(request, 'customer');
  const tag = randomUUID().slice(0, 5);
  const label = SHOTS ? '' : ` ${tag}`;
  // The guide screenshots use a brand already in the AC list.
  const brand = SHOTS ? 'Voltas' : `Coolair ${tag}`;
  if (!SHOTS) await call(request, 'post', '/super-admin/catalogue/brands', admin.accessToken, { name: brand, categories: ['AC'], warrantyMonths: 12 });
  const common = { applianceCategory: 'AC', durationMonths: 12, maxUnits: 3, labourCovered: true };
  const ours = [];
  ours.push((await call(request, 'post', '/super-admin/plans/amc', admin.accessToken, { ...common, name: `AC Silver AMC${label}`, tier: 'Silver', price: 1999, agePrices: { under2: 1499, from2to5: 1999, over5: 2499 }, visitsTotal: 2, preventiveServices: 2, gasServices: 1, partsCovered: false, covered: ['Two jet services a year', 'Breakdown visits'], notCovered: ['Spare parts', 'Gas refill beyond one'], displayOrder: -2 })).id);
  ours.push((await call(request, 'post', '/super-admin/plans/amc', admin.accessToken, { ...common, name: `AC Gold AMC${label}`, tier: 'Gold', price: 3499, agePrices: { under2: 2999, from2to5: 3499, over5: 3999 }, visitsTotal: 3, preventiveServices: 3, gasServices: 1, partsCovered: true, isPopular: true, covered: ['Spare parts included'], displayOrder: -1 })).id);

  // Guide screenshots: show only this test's two plans.
  if (SHOTS) for (const p of await call(request, 'get', '/super-admin/plans/amc', admin.accessToken)) if (!ours.includes(p.id) && p.isActive) await call(request, 'put', `/super-admin/plans/amc/${p.id}`, admin.accessToken, { isActive: false });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((s) => { localStorage.setItem('ncc_access_token', s.accessToken); localStorage.setItem('ncc_refresh_token', s.refreshToken); localStorage.setItem('ncc_user', JSON.stringify(s.user)); }, customer);
  await page.exposeFunction('testGatewaySignature', (orderId) => { const id = `pay_${randomUUID()}`; return { razorpay_payment_id: id, razorpay_signature: createHmac('sha256', STUB_SECRET).update(`${orderId}|${id}`).digest('hex') }; });
  await page.addInitScript(() => { window.Razorpay = class { constructor(o) { this.options = o; } on() {} async open() { this.options.handler(await window.testGatewaySignature(this.options.order_id)); } }; });
  const shot = (name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true, style: SHOT_CSS });

  // Old AMC links land in the new section.
  await page.goto('/buy/amc/select-appliance');
  await expect(page).toHaveURL(/\/amc$/);
  // 1. Which appliance?
  await expect(page.getByRole('heading', { name: 'Which appliance?' })).toBeVisible();
  await shot('amc-1-appliance');
  await page.getByRole('button', { name: /Air Conditioner|^AC/ }).first().click();
  // 2. Age, plan, how many.
  await expect(page).toHaveURL(/\/amc\/AC/);
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await page.getByRole('radio', { name: '2 to 5 years' }).click();
  const silver = page.locator('article').filter({ hasText: `AC Silver AMC${label}` });
  await silver.getByRole('button', { name: 'Choose' }).click();
  await expect(silver.getByText('₹1,999')).toBeVisible();
  await page.getByRole('button', { name: 'One more' }).click();
  await expect(page.getByLabel('Number of appliances')).toHaveText('2');
  await shot('amc-2-plans');
  await expect(page.locator('.fixed').getByText('₹3,998')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  // 3. Checkout: brand, working?, address, terms, pay. No photos, serial or invoice.
  await expect(page.getByRole('heading', { name: 'Checkout' })).toBeVisible();
  await expect(page.locator('input[type=file]')).toHaveCount(0);
  await expect(page.getByLabel(/serial|invoice/i)).toHaveCount(0);
  await page.getByRole('button', { name: /^Pay ₹3,998$/ }).click();
  await expect(page.getByRole('alert')).toHaveText('Choose your appliance brand');
  await page.getByRole('radio', { name: brand }).click();
  await page.getByRole('radio', { name: 'Yes, working' }).click();
  await page.getByLabel('House / Flat / Building').fill('Flat 12, Shanti Residency');
  await page.getByLabel('Area / Landmark').fill('MG Road');
  await page.getByLabel('City').fill('Indore');
  await page.getByLabel('Pincode').fill('452001');
  await page.getByLabel('State').selectOption('Madhya Pradesh');
  await page.getByText('I accept the AMC terms and conditions').click();
  await shot('amc-3-checkout');
  await page.getByRole('button', { name: /^Pay ₹3,998$/ }).click();
  // Paid: book the first visit.
  await expect(page.getByRole('heading', { name: 'Now book your first visit' })).toBeVisible();
  await shot('amc-4-paid');
  const mine = await call(request, 'get', '/amc/mine', customer.accessToken);
  expect(mine[0]).toMatchObject({ stage: 'Book first visit', amount: 3998, units: 2, brand, visitsTotal: 4 });
  await page.getByRole('button', { name: 'View my AMC' }).click();
  await expect(page.getByRole('heading', { name: `AC Silver AMC${label}` })).toBeVisible();
  await expect(page.getByText('Book first visit').first()).toBeVisible();
  await expect(page.getByText('On the first visit', { exact: true })).toBeVisible();
  await shot('amc-5-my-amc');
  await page.getByRole('button', { name: 'Book first visit' }).click();
  await expect(page).toHaveURL(new RegExp(`/book/AC\\?planKind=amc&planId=${mine[0].id}`));
  // NCC Shield's "My protection plans" points to My AMC instead of listing AMCs.
  await page.goto('/protection-plans?kind=amc');
  await expect(page).toHaveURL(/\/amc\/my$/);
  await expect(page.getByText(`AC Silver AMC${label}`)).toBeVisible();
  expect(errors).toEqual([]);
  await ctx.close();

  // Super Admin: its own AMC section.
  const actx = await browser.newContext({ viewport: { width: 1440, height: 950 } }), apage = await actx.newPage();
  await apage.addInitScript((v) => { localStorage.setItem('ncc_access_token_super_admin', v.accessToken); localStorage.setItem('ncc_refresh_token_super_admin', v.refreshToken); localStorage.setItem('ncc_user_super_admin', JSON.stringify(v.user)); localStorage.setItem('admin_sidebar_open', 'true'); }, admin);
  await apage.goto('/super-admin/amc');
  await expect(apage).toHaveURL(/\/super-admin\/amc\/orders$/);
  const nav = apage.locator('div.overflow-y-auto').first();
  await expect(nav.getByRole('link', { name: 'AMC Orders & Visits' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'AMC Plans' })).toBeVisible();
  await apage.getByRole('button', { name: /^Awaiting first visit/ }).click();
  const row = apage.locator('tbody tr').filter({ hasText: mine[0].number });
  await expect(row).toContainText('Starts at first visit');
  await row.click();
  await expect(apage.getByText('First-visit check: Due')).toBeVisible();
  if (SHOTS) await apage.screenshot({ path: `${SHOTS}/amc-6-admin-orders.png` });
  await apage.keyboard.press('Escape');
  await apage.goto('/super-admin/plans?tab=amc');
  await expect(apage).toHaveURL(/\/super-admin\/amc\/plans$/);
  await expect(apage.getByText(`AC Silver AMC${label}`).first()).toBeVisible();
  await expect(apage.getByText('Maximum appliance age')).toHaveCount(0);
  if (SHOTS) await apage.screenshot({ path: `${SHOTS}/amc-7-admin-plans.png` });
  await actx.close();
});

import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

// Area Service Manager set-up and panel: a base city plus a zone, permissions
// module by module, and a panel showing only what was allowed, for the whole area.
const API = `${process.env.UI_API_ORIGIN || 'http://localhost:4111'}/api/v1`;
const SHOTS = process.env.SPM_SHOTS;
async function call(request, method, path, token, data) {
  const res = await request[method](`${API}${path}`, { headers: { Authorization: `Bearer ${token}` }, ...(data ? { data } : {}) });
  const body = await res.json();
  if (!res.ok()) throw new Error(`${method.toUpperCase()} ${path} → ${res.status()}: ${JSON.stringify(body.error)}`);
  return body.data;
}
async function staff(request, role, identifier, password = 'password123') {
  await call(request, 'post', '/auth/login', '', { role, identifier, password });
  const code = (await (await request.get(`${API}/_dev/last-otp/${encodeURIComponent(identifier)}`)).json()).data.code;
  return call(request, 'post', '/auth/otp/verify', '', { role, identifier, code });
}
async function signIn(page, s) {
  await page.addInitScript(s => { localStorage.setItem('ncc_access_token_super_admin', s.accessToken); localStorage.setItem('ncc_refresh_token_super_admin', s.refreshToken); localStorage.setItem('ncc_user_super_admin', JSON.stringify(s.user)); }, s);
}

test('Super Admin gives a manager a base city, a zone and some modules; the manager sees exactly that', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const tag = randomUUID().slice(0, 6), email = `area-admin-${tag}@e2e.test`;
  await request.post(`${API}/_dev/test-user`, { data: { role: 'super_admin', email, password: 'password123' } });
  const admin = await staff(request, 'super_admin', email);
  const city = name => call(request, 'post', '/super-admin/cities', admin.accessToken, { name, state: 'Madhya Pradesh', status: 'Active' });
  const cities = { base: await city(`Basepur ${tag}`), zone: await city(`Zonepur ${tag}`), other: await city(`Farpur ${tag}`) };

  // Partners and a brand job in each city.
  const partner = async (c, name) => {
    const phone = `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
    const { serviceProviderId } = await call(request, 'post', '/_dev/test-serviceProvider', '', { phone, password: 'password123', serviceCityName: c.name, city: c.id });
    return { id: serviceProviderId, name, phone };
  };
  const people = { base: await partner(cities.base, 'Base Partner'), zone: await partner(cities.zone, 'Zone Partner'), far: await partner(cities.other, 'Far Partner') };

  const page = await (await browser.newContext({ viewport: { width: 1440, height: 950 } })).newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await signIn(page, admin);
  await page.goto('/super-admin/asm');
  await page.getByRole('button', { name: 'Add New ASM' }).click();
  const form = page.locator('form');
  await form.getByPlaceholder('e.g. Rajesh Kumar').fill(`Area Manager ${tag}`);
  const asmEmail = `area-asm-${tag}@e2e.test`;
  await form.getByPlaceholder('e.g. name@ncc.com').fill(asmEmail);
  await form.getByPlaceholder('e.g. +91 98765 43210').fill('9811122233');
  await form.getByLabel('Base city *').selectOption(cities.base.id);
  await form.getByRole('checkbox', { name: cities.zone.name, exact: true }).check();
  await form.getByPlaceholder('At least 6 characters').fill('temp1234');
  // Defaults: partners, bookings and tracking to view. Take tracking away.
  await expect(form.getByLabel('Service partners: View')).toBeChecked();
  await expect(form.getByLabel('Bookings and brand jobs: Assign')).not.toBeChecked();
  await form.getByLabel('Live tracking: View').uncheck();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/asm-form.png`, fullPage: true });
  await form.getByRole('button', { name: 'Save ASM' }).click();
  const row = page.getByRole('row').filter({ hasText: `Area Manager ${tag}` });
  await expect(row).toContainText(cities.base.name);
  await expect(row).toContainText(`+ ${cities.zone.name}`);

  // A second manager cannot take the zone.
  const clash = await request.post(`${API}/super-admin/asms`, { headers: { Authorization: `Bearer ${admin.accessToken}` }, data: { name: 'Another', email: `x-${tag}@e2e.test`, password: 'password123', city: cities.zone.id } });
  expect(clash.status()).toBe(409);

  // The manager signs in, sets their own password, and sees their area.
  const first = await staff(request, 'asm', asmEmail, 'temp1234');
  await call(request, 'patch', '/auth/password', first.accessToken, { currentPassword: 'temp1234', newPassword: 'password123' });
  const manager = await staff(request, 'asm', asmEmail);
  const view = await (await browser.newContext({ viewport: { width: 1440, height: 950 } })).newPage();
  view.on('pageerror', e => errors.push(e.message));
  await signIn(view, manager);
  await view.goto('/super-admin/zone-dashboard');
  await expect(view.getByText(`My area: ${cities.base.name}, ${cities.zone.name}`)).toBeVisible();
  for (const item of ['Bookings', 'Brand Jobs (B2B)', 'All Service Partners']) await expect(view.getByRole('link', { name: item, exact: true })).toBeVisible();
  for (const item of ['Live Tracking', 'Job Assignment']) await expect(view.getByRole('link', { name: item, exact: true })).toHaveCount(0);
  if (SHOTS) await view.screenshot({ path: `${SHOTS}/asm-dashboard.png` });
  // A module that was not given is closed, even by its address.
  await view.goto('/super-admin/tracking');
  await expect(view).toHaveURL(/\/super-admin\/zone-dashboard$/);
  await view.goto('/super-admin/service-partners');
  // Partners in the base city and the zone, none from elsewhere.
  await expect(view.locator('tbody')).toContainText(people.zone.phone);
  await expect(view.locator('tbody')).toContainText(people.base.phone);
  await expect(view.locator('tbody')).not.toContainText(people.far.phone);
  await view.getByRole('link', { name: 'Brand Jobs (B2B)', exact: true }).click();
  await expect(view.getByRole('combobox').filter({ hasText: 'Brand jobs (B2B2C)' })).toHaveValue('B2B2C');
  expect(errors).toEqual([]);
});

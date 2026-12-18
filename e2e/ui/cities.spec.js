import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/**
 * Browser-level tests for admin-configured operational cities.
 *
 * Two bugs these cover, both invisible to the api/ specs (the endpoints were
 * always correct) and to `vite build`:
 *
 *  1. super-admin/Cities.jsx read `data.data` off a response apiRequest had
 *     already unwrapped, so the table rendered empty no matter what was in the
 *     database — every successful "Add City" looked like it had silently
 *     failed.
 *  2. service provider/Apply.jsx seeded its dropdown with a hardcoded
 *     ['Delhi NCR', 'Mumbai', ...] that was only replaced when the fetch
 *     returned rows. /service-provider/register resolves that value with an exact
 *     City.findOne({ name }), so applying from one of those fabricated options
 *     stored the service provider with city: null.
 */

const API = `${process.env.UI_API_ORIGIN || 'http://localhost:4111'}/api/v1`;

async function otpFor(request, identifier) {
  const res = await request.get(`${API}/_dev/last-otp/${encodeURIComponent(identifier)}`);
  return (await res.json()).data.code;
}

async function verifyOtp(request, role, identifier) {
  const loginRes = await request.post(`${API}/auth/login`, { data: { role, identifier, password: 'password123' } });
  expect(loginRes.status()).toBe(200);
  if (role === 'customer' || role === 'service_provider') return (await loginRes.json()).data;
  const code = await otpFor(request, identifier);
  const res = await request.post(`${API}/auth/otp/verify`, { data: { role, identifier, code } });
  return (await res.json()).data;
}

async function superAdminSession(request) {
  const email = `cities-ui-${randomUUID()}@e2e.test`;
  await request.post(`${API}/_dev/test-user`, { data: { role: 'super_admin', email, password: 'password123' } });
  return verifyOtp(request, 'super_admin', email);
}

async function createCity(request, token, city) {
  const res = await request.post(`${API}/super-admin/cities`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { status: 'Active', ...city },
  });
  expect(res.status()).toBe(201);
  return (await res.json()).data;
}

/** Put a real session in localStorage before any app code runs. */
async function signIn(page, session) {
  await page.addInitScript(([a, r, u]) => {
    localStorage.setItem('ncc_access_token', a);
    localStorage.setItem('ncc_refresh_token', r);
    localStorage.setItem('ncc_user', u);
    localStorage.setItem('ncc_access_token_super_admin', a);
    localStorage.setItem('ncc_refresh_token_super_admin', r);
    localStorage.setItem('ncc_user_super_admin', u);
  }, [session.accessToken, session.refreshToken, JSON.stringify(session.user)]);
}

test('a city added by the admin is listed in the Cities table', async ({ page, request }) => {
  const session = await superAdminSession(request);
  const name = `Testpur ${randomUUID().slice(0, 8)}`;
  await createCity(request, session.accessToken, { name, state: 'Testrajya', district: name });

  await signIn(page, session);
  await page.goto('/super-admin/cities');

  // The whole bug: this row exists server-side but never reached the table.
  await expect(page.getByText(name).first()).toBeVisible({ timeout: 15_000 });
});

// Partners join with mobile + OTP and choose their working city on E-KYC screen 2.
async function applicantAtStep2(page, request) {
  const phone = uniquePhone();
  await request.post(`${API}/service-provider/register/mobile/otp`, { data: { phone } });
  const session = (await (await request.post(`${API}/service-provider/register/mobile/verify`, { data: { phone, code: await otpFor(request, phone) } })).json()).data;
  const step1 = await request.patch(`${API}/service-provider/application/steps/1`, { headers: { Authorization: `Bearer ${session.accessToken}` }, data: { name: 'Ravi Kumar', dob: '1992-04-10', gender: 'Male' } });
  expect(step1.status()).toBe(200);
  await page.addInitScript(([a, r, u]) => {
    localStorage.setItem('ncc_access_token_service_provider', a);
    localStorage.setItem('ncc_refresh_token_service_provider', r);
    localStorage.setItem('ncc_user_service_provider', u);
  }, [session.accessToken, session.refreshToken, JSON.stringify(session.user)]);
  await page.goto('/service-provider/ekyc');
  const select = page.getByLabel(/^Working city/);
  await expect(select).toBeVisible({ timeout: 15_000 });
  return select;
}

test('the serviceProvider application offers admin-configured cities, not hardcoded ones', async ({ page, request }) => {
  const session = await superAdminSession(request);
  const name = `Techville ${randomUUID().slice(0, 8)}`;
  await createCity(request, session.accessToken, { name, state: 'Testrajya', district: name });
  const select = await applicantAtStep2(page, request);
  // The configured city is offered, and its state fills in when chosen...
  await expect(select.locator('option', { hasText: name })).toHaveCount(1);
  await expect(select.locator('option', { hasText: name })).toHaveText(`${name}, Testrajya`);
  await select.selectOption({ label: `${name}, Testrajya` });
  // ...and the fabricated fallbacks are gone. 'Delhi NCR' was never a City
  // document, so it could only ever have come from the hardcoded seed list.
  await expect(select.locator('option', { hasText: 'Delhi NCR' })).toHaveCount(0);
});

test('with no operational cities configured, the application offers none rather than fabricated ones', async ({ page, request }) => {
  // Forced at the network edge rather than by emptying the table: this is the
  // state a fresh deployment is in before the admin adds a city, and it is
  // exactly when the old hardcoded seed list used to surface.
  await page.route('**/api/v1/super-admin/cities/public', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [], error: null, meta: {} }) }),
  );
  const select = await applicantAtStep2(page, request);
  // Only the placeholder and "not listed", which leads to "coming soon".
  await expect(select.locator('option')).toHaveText(['Select a city', 'My city is not in this list']);
  for (const fake of ['Delhi NCR', 'Mumbai', 'Bangalore', 'Chennai', 'Kolkata']) {
    await expect(select.locator('option', { hasText: fake })).toHaveCount(0);
  }
  await select.selectOption('My city is not in this list');
  await expect(page.getByRole('heading', { name: /^NCC is coming soon to / })).toBeVisible();
});

function uniquePhone() {
  return `9${String(Math.floor(Math.random() * 1_000_000_000)).padStart(9, '0')}`;
}

async function signedInCustomer(request) {
  const phone = uniquePhone();
  await request.post(`${API}/_dev/test-user`, { data: { role: 'customer', phone, password: 'password123' } });
  return verifyOtp(request, 'customer', phone);
}

test('customer app header location is clickable, opens modal, and routes unserviceable cities to /area-not-serviceable', async ({ page, request }) => {
  const admin = await superAdminSession(request);
  const activeCityName = `ActiveCity ${randomUUID().slice(0, 6)}`;
  await createCity(request, admin.accessToken, { name: activeCityName, state: 'Delhi', district: activeCityName });

  const customer = await signedInCustomer(request);
  await signIn(page, customer);
  await page.addInitScript(([city]) => {
    localStorage.setItem('ncc_customer_city', city);
    localStorage.setItem('ncc_customer_location', JSON.stringify({
      city,
      state: 'Delhi',
      area: 'Civil Lines',
      fullAddress: `Civil Lines, ${city}`,
      isServiceable: true,
    }));
  }, [activeCityName]);

  await page.goto('/dashboard');
  await expect(page.getByRole('button', { name: /Change location/i })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(activeCityName).first()).toBeVisible();

  // Click location to open modal
  await page.getByRole('button', { name: /Change location/i }).click();
  await expect(page.getByRole('heading', { name: /Select Location/i })).toBeVisible();
  await expect(page.getByText(/Use My Current Location/i)).toBeVisible();

  // Search for an unserviceable city
  const searchInput = page.getByPlaceholder(/Search city/i);
  await searchInput.fill('NowhereCity');
  await expect(page.getByText(/No matching city found/i)).toBeVisible();

  // Click check NowhereCity
  await page.getByRole('button', { name: /Check "NowhereCity"/i }).click();

  // Redirects to /area-not-serviceable
  await expect(page).toHaveURL(/.*area-not-serviceable/);
  await expect(page.getByRole('heading', { name: /We're Not in Your Area Yet!/i })).toBeVisible();
  await expect(page.getByText(/NowhereCity/).first()).toBeVisible();

  // Change location from AreaNotServiceable
  await page.getByRole('button', { name: /Change Location \/ Select Another City/i }).click();
  await expect(page.getByRole('heading', { name: /Select Location/i })).toBeVisible();

  // Select active city chip
  await page.locator('button', { hasText: activeCityName }).first().click();

  // Navigates back to dashboard
  await expect(page).toHaveURL(/.*dashboard/);
  await expect(page.getByText(activeCityName).first()).toBeVisible();
});


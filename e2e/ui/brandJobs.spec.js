import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

// Brand (B2B) work from start to finish: Super Admin gives a partner a brand
// for one category, a customer's claim goes to that partner and not to a nearer
// one, and the partner does the job through to settlement.
const API = `${process.env.UI_API_ORIGIN || 'http://localhost:4111'}/api/v1`;
const SHOTS = process.env.SPM_SHOTS;
const PDF = Buffer.from('%PDF-1.4\n%e2e\n');
const HERE = { latitude: 21.1458, longitude: 79.0882 }, kmAway = km => ({ latitude: HERE.latitude + km / 111, longitude: HERE.longitude });
const uniquePhone = () => `9${String(Math.floor(Math.random() * 1_000_000_000)).padStart(9, '0')}`;

async function call(request, method, path, token, data) {
  const res = await request[method](`${API}${path}`, { headers: { Authorization: `Bearer ${token}` }, ...(data ? { data } : {}) });
  const body = await res.json();
  if (!res.ok()) throw new Error(`${method.toUpperCase()} ${path} → ${res.status()}: ${JSON.stringify(body.error)}`);
  return body.data;
}
async function session(request, role, identifier) {
  const login = (await (await request.post(`${API}/auth/login`, { data: { role, identifier, password: 'password123' } })).json()).data;
  if (role !== 'super_admin') return login;
  const code = (await (await request.get(`${API}/_dev/last-otp/${encodeURIComponent(identifier)}`)).json()).data.code;
  return (await (await request.post(`${API}/auth/otp/verify`, { data: { role, identifier, code } })).json()).data;
}
async function signIn(page, s, portal) {
  await page.addInitScript(([s, p]) => { localStorage.setItem(`ncc_access_token_${p}`, s.accessToken); localStorage.setItem(`ncc_refresh_token_${p}`, s.refreshToken); localStorage.setItem(`ncc_user_${p}`, JSON.stringify(s.user)); }, [s, portal]);
}

test('a brand job reaches the partner assigned to that brand and category, and is completed and settled', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const tag = randomUUID().slice(0, 6), city = `Brandpur${tag}`;
  const email = `brand-admin-${tag}@e2e.test`;
  await request.post(`${API}/_dev/test-user`, { data: { role: 'super_admin', email, password: 'password123' } });
  const adminSession = await session(request, 'super_admin', email), admin = adminSession.accessToken;
  const categories = await call(request, 'get', '/super-admin/catalogue/categories', admin);
  const ac = categories.find(c => c.key === 'AC'), tv = categories.find(c => c.key === 'TV' && c.isActive);
  const brand = await call(request, 'post', '/super-admin/brands', admin, { name: `E2E Brand ${tag}`, status: 'Active' });
  await call(request, 'put', `/super-admin/warranty-catalog/brands/${brand.id}`, admin, { warrantyEnabled: true, coverage: [ac.id, tv.id] });
  const issue = await call(request, 'post', '/super-admin/warranty-catalog/issues', admin, { category: ac.id, name: `Not cooling ${tag}` });
  const tvIssue = await call(request, 'post', '/super-admin/warranty-catalog/issues', admin, { category: tv.id, name: `No picture ${tag}` });

  // Two online partners do AC and TV; the nearer one is not on this brand.
  const partner = async km => {
    const phone = uniquePhone();
    await request.post(`${API}/_dev/test-serviceProvider`, { data: { phone, password: 'password123', specs: ['AC', 'TV'], serviceCityName: city, availability: 'Offline' } });
    const s = await session(request, 'service_provider', phone);
    await call(request, 'patch', '/service-provider/profile/availability', s.accessToken, { availability: 'Available', location: kmAway(km) });
    return { ...s, phone, id: (await call(request, 'get', '/service-provider/profile/profile', s.accessToken)).id };
  };
  const nearer = await partner(1), assigned = await partner(8);

  // Super Admin gives the second one this brand, for AC only, on the partner's own page.
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await signIn(page, adminSession, 'super_admin');
  await page.goto(`/super-admin/service-partners/${assigned.id}?tab=account`);
  await page.getByRole('checkbox', { name: brand.name, exact: true }).check();
  const group = page.getByRole('group', { name: `Categories for ${brand.name}` });
  await expect(group.getByRole('checkbox')).toHaveCount(2);
  await group.getByRole('checkbox', { name: ac.name, exact: true }).uncheck();
  await group.getByRole('checkbox', { name: tv.name, exact: true }).uncheck();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(`Choose at least one category for ${brand.name}`);
  await group.getByRole('checkbox', { name: ac.name, exact: true }).check();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/brand-work.png`, fullPage: true });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved. Applies to the next warranty job offered.')).toBeVisible();
  await page.reload();
  await expect(group.getByRole('checkbox', { name: ac.name, exact: true })).toBeChecked();
  await expect(group.getByRole('checkbox', { name: tv.name, exact: true })).not.toBeChecked();

  // The partner list finds them by brand.
  await page.goto(`/super-admin/service-partners?brand=${brand.id}`);
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(page.locator('tbody tr')).toContainText(assigned.phone);

  // A customer's AC claim is approved: it goes past the nearer partner to the assigned one.
  const phone = uniquePhone();
  await request.post(`${API}/_dev/test-user`, { data: { role: 'customer', phone, password: 'password123' } });
  const customer = (await session(request, 'customer', phone)).accessToken;
  const invoice = (await (await request.post(`${API}/uploads`, { headers: { Authorization: `Bearer ${customer}` }, multipart: { file: { name: 'invoice.pdf', mimeType: 'application/pdf', buffer: PDF } } })).json()).data.url;
  const claim = (category, iss, n) => call(request, 'post', '/partner-warranty/claims', customer, { brandId: brand.id, categoryId: category.id, issueId: iss.id, modelNumber: 'M-1', serialNumber: `BJ-${tag}-${n}`, purchaseDate: new Date(Date.now() - 30 * 864e5).toISOString(), address: { house: '7 Civil Lines', city, pincode: '440001', ...HERE }, documents: [{ kind: 'invoice', url: invoice, name: 'invoice.pdf' }] });
  const app = await (await browser.newContext({ viewport: { width: 390, height: 844 }, geolocation: kmAway(8), permissions: ['geolocation'] })).newPage();
  app.on('pageerror', e => errors.push(e.message));
  await signIn(app, assigned, 'service_provider');
  const acClaim = await claim(ac, issue, 1);
  await call(request, 'post', `/super-admin/warranty-claims/${acClaim.id}/approve`, admin, { reason: 'Approved' });
  const srId = (await call(request, 'get', `/partner-warranty/claims/${acClaim.id}`, customer)).serviceRequestId;
  const offers = async s => (await call(request, 'get', '/service-provider/jobs/available', s.accessToken)).map(j => j.id);
  expect(await offers(assigned)).toContain(srId);
  expect(await offers(nearer)).not.toContain(srId);

  // The partner sees the brand on the offer and accepts it in the app.
  await app.goto('/service-provider/dashboard');
  await expect(app.getByText(brand.name).first()).toBeVisible({ timeout: 15_000 });
  if (SHOTS) await app.screenshot({ path: `${SHOTS}/brand-offer.png` });
  await app.getByRole('button', { name: /^Accept/ }).first().click();
  await expect.poll(async () => (await call(request, 'get', '/service-provider/jobs/active', assigned.accessToken)).length).toBe(1);
  const job = (await call(request, 'get', '/service-provider/jobs/active', assigned.accessToken))[0];

  // Work, customer OTP, completion, then the payout waits for NCC.
  const t = assigned.accessToken, step = (path, data) => call(request, 'post', `/service-provider/jobs/${job.id}/${path}`, t, data);
  await step('start-travel'); await step('arrive');
  await step('diagnosis', { photos: { product: 'https://example.test/product.jpg', serial: 'https://example.test/serial.jpg' }, notes: 'Gas low' });
  await step('spare-parts', { parts: [] }); await step('repair-complete'); await step('billing');
  await step('collect-payment', { paymentMethod: 'Cash', otp: (await call(request, 'get', `/partner-warranty/claims/${acClaim.id}/track`, customer)).completionOtp });
  await page.goto('/super-admin/partner-warranty/payouts');
  await page.getByRole('row').filter({ hasText: assigned.phone }).click();
  await page.getByLabel(/Transfer reference/).fill(`UTR-${tag}`);
  await page.getByRole('button', { name: 'Record settlement' }).click();
  await expect(page.getByText(new RegExp(`reference UTR-${tag}`))).toBeVisible();

  // The same brand's TV job: nobody is assigned for TV, so it waits for NCC.
  await call(request, 'patch', '/service-provider/profile/availability', t, { availability: 'Available', location: kmAway(8) });
  const tvClaim = await claim(tv, tvIssue, 2);
  await call(request, 'post', `/super-admin/warranty-claims/${tvClaim.id}/approve`, admin, { reason: 'Approved' });
  const tvJob = (await call(request, 'get', `/partner-warranty/claims/${tvClaim.id}`, customer)).serviceRequestId;
  for (const s of [assigned, nearer]) expect(await offers(s)).not.toContain(tvJob);
  await page.goto('/super-admin/partner-warranty/claims?view=allocation');
  await expect(page.getByRole('link', { name: tvClaim.humanId })).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

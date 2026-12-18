import { Role } from '../auth/role.model.js';
import { Permission } from '../auth/permission.model.js';
import { Router } from 'express';
import { assignTemplateRole } from '../brand-crm/roleTemplates.service.js';
import { SUPER_ADMIN_TEMPLATE } from '../brand-crm/permissions.js';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { ok } from '../../utils/respond.js';
import { parsePagination, paginationMeta } from '../../utils/pagination.js';
import { upload, storeUploadedFile } from './fileUpload.js';
import { generateHumanId } from './idGenerator.js';
import { ID_PREFIXES, ROLES } from '../../config/constants.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { isTest } from '../../config/env.js';
import { getLastOtpForTesting } from '../auth/otpProvider.js';
import { signForTesting } from '../payments-wallet/paymentGateway.js';
import { User } from '../auth/user.model.js';
import { hashPassword } from '../auth/password.js';
import { ServiceProvider } from '../service-provider/serviceProvider.model.js';
import { ProviderKitOrder } from '../provider-onboarding/kitOrder.model.js';
import { AMCPlan } from '../warranty-amc-exchange/amcPlan.model.js';
import { AMCSubscription } from '../warranty-amc-exchange/amcSubscription.model.js';
import { Brand } from '../super-admin/brand.model.js';
import { Job } from '../service-provider/job.model.js';
import { Notification } from '../notifications/notification.model.js';

// Non-production only (mounted conditionally in app.js) — exercises the Phase 2
// shared plumbing (pagination, validation-error shape, file upload, id generation)
// end-to-end via real HTTP, per the roadmap's Phase 2 exit criterion. Covered by
// e2e/api/dev.spec.js; both retire once real Phase 4+ routes make this redundant.
export const devRouter = Router();

devRouter.get('/_dev/paginate', (req, res) => {
  const all = Array.from({ length: 47 }, (_, i) => ({ n: i + 1 }));
  const { page, limit, skip } = parsePagination(req.query);
  ok(res, all.slice(skip, skip + limit), paginationMeta({ page, limit, total: all.length }));
});

const devValidateSchema = z.object({
  name: z.string().min(1),
  amount: z.coerce.number().positive(),
});

devRouter.post('/_dev/validate', validate(devValidateSchema, 'body'), (req, res) => {
  ok(res, req.body);
});

devRouter.post('/_dev/upload', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) throw new ApiError(400, 'No file provided (expected multipart field "file")');
    const url = await storeUploadedFile(req.file);
    ok(res, { url });
  } catch (err) {
    next(err);
  }
});

devRouter.post('/_dev/id/:prefixKey', async (req, res, next) => {
  try {
    const prefix = ID_PREFIXES[req.params.prefixKey];
    if (!prefix) throw new ApiError(400, `Unknown prefix key: ${req.params.prefixKey}`);
    const id = await generateHumanId(prefix);
    ok(res, { id });
  } catch (err) {
    next(err);
  }
});

// Demonstrates requireAuth/requireRole per the Phase 3 exit criterion
// ("protected-route access -> 403 on wrong role").
devRouter.get('/_dev/whoami', requireAuth, (req, res) => {
  ok(res, req.user);
});

devRouter.get('/_dev/admin-only', requireAuth, requireRole(ROLES.SUPER_ADMIN), (req, res) => {
  ok(res, { message: 'Welcome, super admin' });
});

// NODE_ENV=test only (not just non-production) — lets e2e specs read back the code
// the 'test' OTP provider captured, since Playwright can't scrape server stdout the
// way a shell script can. Never reachable in dev or prod regardless of OTP_PROVIDER.
if (isTest) {
  devRouter.get('/_dev/last-otp/:identifier', (req, res, next) => {
    const entry = getLastOtpForTesting(req.params.identifier);
    if (!entry) return next(new ApiError(404, 'No OTP captured for this identifier'));
    ok(res, entry);
  });

  // A notification addressed to the calling user, so the notification specs
  // can exercise read / read-all without driving a real event (booking,
  // payment…) that happens to notify.
  const testNotificationSchema = z.object({
    type: z.enum(['assigned', 'created', 'payment', 'completed', 'service', 'promo']).default('created'),
    title: z.string().min(1).max(120),
    message: z.string().max(500).optional(),
  });
  devRouter.post('/_dev/test-notification', requireAuth, validate(testNotificationSchema), async (req, res, next) => {
    try {
      ok(res, await Notification.create({ recipient: req.user.id, ...req.body }));
    } catch (err) {
      next(err);
    }
  });

  // E2E fixture creation — there's no signup endpoint yet (Phase 3 doesn't include
  // one; accounts come from admin panels/seeding in later phases), so specs need
  // some way to get a real user into the e2e database over HTTP. Upserts (deletes
  // any prior user with the same role+identifier first) so specs are re-runnable.
  const testUserSchema = z.object({
    role: z.enum(Object.values(ROLES)),
    phone: z.string().optional(),
    email: z.string().optional(),
    password: z.string().min(6),
    walletCoins: z.coerce.number().int().nonnegative().optional(), // lets commerce specs test coin redemption without a real earn flow
    brand: z.string().optional(), // brand_admin-only — links the account to a real Brand tenant, see /_dev/test-brand
    // brand_admin-only: which role template the account gets (docs/brand-crm
    // Phase 2). Defaults to Brand Super Admin so existing specs keep full access.
    brandRoleTemplate: z.string().optional(),
    platformPermissions: z.array(z.string()).optional(),
    employeeId: z.string().optional(),
  });
  // Gives a partner a passed NCC certificate without sitting the MCQ test, so
  // onboarding specs can reach final approval (skillCertification specs cover the test itself).
  devRouter.post('/_dev/certify-partner/:id', async (req, res, next) => {
    try {
      const provider = await ServiceProvider.findByIdAndUpdate(req.params.id, { $push: { certifications: { name: 'E2E Certified Skill', issuer: 'NCC Academy', date: new Date(), status: 'Verified', certificateId: `NCC-CERT-TEST-${Date.now()}` } } }, { new: true });
      if (!provider) throw new ApiError(404, 'Partner not found');
      ok(res, { id: provider.id });
    } catch (err) { next(err); }
  });

  // Moves a partner's joining date into the past, to test what falls due over time.
  devRouter.post('/_dev/partner-joined/:id/:days', async (req, res, next) => {
    try {
      const provider = await ServiceProvider.findByIdAndUpdate(req.params.id, { $set: { joinedAt: new Date(Date.now() - Number(req.params.days) * 864e5) } }, { new: true });
      if (!provider) throw new ApiError(404, 'Partner not found');
      ok(res, { id: provider.id, joinedAt: provider.joinedAt });
    } catch (err) { next(err); }
  });

  devRouter.post('/_dev/deliver-partner-kit/:id', async (req, res, next) => {
    try {
      const provider = await ServiceProvider.findById(req.params.id);
      if (!provider) throw new ApiError(404, 'Partner not found');
      const tag = `TEST-${Date.now()}`;
      await ProviderKitOrder.create({ serviceProvider: provider._id, user: provider.user, checkoutKey: tag, humanId: `KIT-${tag}`, items: [{ kit: provider._id, name: 'E2E Onboarding Kit', price: 799, quantity: 1, qualifiesForOnboarding: true }], recipient: { name: provider.name, phone: provider.phone, house: '12 Test Street', city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' }, total: 799, paymentStatus: 'Paid', status: 'ReceiptVerified', receiptVerifiedAt: new Date() });
      ok(res, { id: provider.id });
    } catch (err) { next(err); }
  });

  devRouter.post('/_dev/test-user', validate(testUserSchema), async (req, res, next) => {
    try {
      const { role, phone, email, password, walletCoins, brand, brandRoleTemplate, employeeId, platformPermissions } = req.body;
      if (!phone && !email) throw new ApiError(400, 'phone or email required');

      await User.deleteOne({ role, ...(phone ? { phone } : {}), ...(email ? { email } : {}) });
      const user = await User.create({
        role,
        phone,
        email,
        name: 'E2E Test User',
        passwordHash: await hashPassword(password),
        status: 'Active',
        walletCoins,
        brand: brand || null,
        employeeId: employeeId || undefined,
      });
      if (role === ROLES.BRAND_ADMIN && brand) {
        await assignTemplateRole(user._id, brand, brandRoleTemplate || SUPER_ADMIN_TEMPLATE);
      }
      if (role === ROLES.SUPER_ADMIN && platformPermissions?.length) {
        const permissions = await Permission.find({key:{$in:platformPermissions},scope:'platform'});
        const assigned = await Role.create({name:`Test finance ${user.id}`,scope:'platform',permissions:permissions.map(p=>p._id)});
        user.assignedRoles = [assigned._id]; await user.save();
      }
      ok(res, { id: user.id }, {}, 201);
    } catch (err) {
      next(err);
    }
  });

  // Same reasoning as /_dev/test-user, one level up: booking/service-request specs
  // need a service provider that's exclusively theirs (Active+Available, specific specs),
  // not the shared seeded one — reusing that across parallel workers would race on
  // auto-assignment and OTP login. Creates both the User and its Service Provider profile.
  const testServiceProviderSchema = z.object({
    phone: z.string().min(1),
    password: z.string().min(6),
    specs: z.array(z.string()).optional(),
    availability: z.enum(['Available', 'Busy', 'Offline']).optional(),
    city: z.string().optional(),
    serviceCityName: z.string().optional(),
    serviceStateName: z.string().optional(),
  });
  devRouter.post('/_dev/test-serviceProvider', validate(testServiceProviderSchema), async (req, res, next) => {
    try {
      const { phone, password, specs = ['AC'], availability = 'Available', city, serviceCityName, serviceStateName } = req.body;

      await User.deleteOne({ role: ROLES.SERVICE_PROVIDER, phone });
      const user = await User.create({
        role: ROLES.SERVICE_PROVIDER,
        phone,
        name: 'E2E Test ServiceProvider',
        passwordHash: await hashPassword(password),
        status: 'Active',
      });

      await ServiceProvider.deleteOne({ user: user._id });
      const serviceProvider = await ServiceProvider.create({
        user: user._id,
        name: 'E2E Test ServiceProvider',
        phone,
        status: 'Active',
        availability,
        specs,
        city: city || null,
        serviceCityName: serviceCityName || undefined,
        serviceStateName: serviceStateName || undefined,
      });

      ok(res, { userId: user.id, serviceProviderId: serviceProvider.id }, {}, 201);
    } catch (err) {
      next(err);
    }
  });

  // Brand has no real CRUD surface yet (that's Phase 8 — super-admin domain), but
  // Phase 7's brand-admin specs need real, separate Brand tenants to prove
  // cross-tenant isolation against.
  const testBrandSchema = z.object({ name: z.string().min(1), coverage: z.array(z.string()).optional() });
  devRouter.post('/_dev/test-brand', validate(testBrandSchema), async (req, res, next) => {
    try {
      const brand = await Brand.create({ name: req.body.name, category: 'Appliances', status: 'Active', coverage: req.body.coverage || [] });
      ok(res, { id: brand.id }, {}, 201);
    } catch (err) {
      next(err);
    }
  });

  // AMC subscription purchase is a deferred flow (Phase 5 scope decision — see
  // DATA_MODEL.md) with no real HTTP surface yet, but Phase 6's service provider "AMC
  // Visit" job type needs a real subscription to link against and decrement.
  // Same reasoning as /_dev/test-service provider: gives specs something real to set up
  // and read back without building the deferred purchase flow early.
  const testAmcSubscriptionSchema = z.object({
    customerId: z.string().min(1),
    brand: z.string().min(1).default('LG'),
    visitsTotal: z.coerce.number().int().positive().default(4),
  });
  devRouter.post('/_dev/test-amc-subscription', validate(testAmcSubscriptionSchema), async (req, res, next) => {
    try {
      const { customerId, brand, visitsTotal } = req.body;
      const plan = await AMCPlan.findOneAndUpdate(
        { name: 'E2E AMC Plan' },
        { name: 'E2E AMC Plan', tier: 'Gold', price: 2499, visitsTotal },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
      const subscription = await AMCSubscription.create({
        user: customerId,
        plan: plan._id,
        brand,
        expiryDate: new Date(Date.now() + 300 * 24 * 60 * 60 * 1000),
        visitsTotal,
        visitsRemaining: visitsTotal,
        visitNumber: 1,
      });
      ok(res, { id: subscription.id }, {}, 201);
    } catch (err) {
      next(err);
    }
  });

  // Non-booking ServiceRequests (warranty/AMC complaints raised directly, not via
  // a Booking) also have no real HTTP surface yet (same deferred-flow reasoning as
  // above) — this creates one already 'Assigned' to a given service provider so E2E specs
  // can exercise AMC/Brand-Warranty job acceptance without a real complaint-raising flow.
  const testServiceRequestSchema = z.object({
    customerId: z.string().min(1),
    // Omit to get a request still sitting in 'New' with no service provider — what the
    // assignment console works against.
    serviceProviderId: z.string().min(1).optional(),
    category: z.string().min(1),
    brand: z.string().optional(), // real Brand tenant ObjectId — no production flow sets this on a ServiceRequest yet (Brand-Warranty/AMC/EW purchase flows are deferred), needed for Phase 7 brand-scoping specs
  });
  devRouter.post('/_dev/test-service-request', validate(testServiceRequestSchema), async (req, res, next) => {
    try {
      const { createServiceRequest, transitionStatus } = await import('../service-requests/serviceRequest.service.js');
      let serviceRequest = await createServiceRequest({
        user: req.body.customerId,
        serviceProvider: req.body.serviceProviderId || null,
        category: req.body.category,
        brand: req.body.brand || null,
        description: `${req.body.category} — E2E fixture request`,
        requestMode: 'B2C',
      });
      if (req.body.serviceProviderId) {
        serviceRequest = await transitionStatus(serviceRequest.id, 'Assigned', { description: 'E2E fixture: pre-assigned' });
      }
      ok(res, { id: serviceRequest.id, completionOtp: serviceRequest.completionOtp }, {}, 201);
    } catch (err) {
      next(err);
    }
  });

  // e2e specs can't import backend source directly (they only speak real HTTP
  // to a running server), so the only way to exercise the real Razorpay
  // create-order -> verify-signature round trip end-to-end is a dev-only
  // endpoint wrapping the same signForTesting() the Jest tests call in-process.
  const signPaymentSchema = z.object({ orderId: z.string().min(1), paymentId: z.string().min(1) });
  devRouter.post('/_dev/razorpay-sign', validate(signPaymentSchema), (req, res) => {
    ok(res, { signature: signForTesting(req.body) });
  });

  // Creates a minimal ServiceRequest + Job for E2E live-tracking specs so they
  // don't need to run a full booking + acceptance flow just to get a job ID.
  const testJobSchema = z.object({ serviceProviderId: z.string().min(1) });
  devRouter.post('/_dev/test-job', validate(testJobSchema), async (req, res, next) => {
    try {
      const provider = await ServiceProvider.findById(req.body.serviceProviderId);
      if (!provider) throw new ApiError(404, 'Service Provider not found');

      // Seed a stub customer
      const customer = await User.create({
        role: ROLES.CUSTOMER,
        // `phone` is uniquely indexed and Playwright runs specs in parallel
        // workers, so a bare Date.now() collides whenever two fixtures land in
        // the same millisecond — hence the random suffix.
        phone: `${Date.now()}${Math.floor(Math.random() * 1000)}`,
        name: 'E2E Tracking Customer',
        passwordHash: 'stub',
        status: 'Active',
      });

      const { createServiceRequest } = await import('../service-requests/serviceRequest.service.js');
      const sr = await createServiceRequest({
        user: customer._id,
        serviceProvider: provider._id,
        category: provider.specs?.[0] || 'AC',
        description: 'E2E tracking fixture',
        requestMode: 'B2C',
      });

      const job = await Job.create({
        serviceRequest: sr._id,
        serviceProvider: provider._id,
        type: 'NCC Paid Service',
        isD2C: true,
        activeStep: 'ontheway',
      });

      ok(res, { jobId: job.id, serviceRequestId: sr.id }, {}, 201);
    } catch (err) {
      next(err);
    }
  });

  devRouter.get('/_dev/amc-subscription/:id', async (req, res, next) => {
    try {
      const subscription = await AMCSubscription.findById(req.params.id);
      if (!subscription) throw new ApiError(404, 'AMC subscription not found');
      ok(res, subscription);
    } catch (err) {
      next(err);
    }
  });
}

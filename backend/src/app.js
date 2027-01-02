import { customerInvoiceAdminRouter } from './modules/booking/customerInvoice.routes.js';
import { intakeRouter } from './modules/brand-crm/intake.routes.js';
import { apiKeyRouter } from './modules/brand-crm/apiKey.routes.js';
import { brandReportsRouter } from './modules/brand-crm/brandReports.routes.js';
import { auditRequestContext } from './modules/shared/auditContext.js';
import { auditMutations } from './modules/brand-crm/auditMutations.js';
import { brandAuditRouter } from './modules/brand-crm/brandAudit.routes.js';
import { ticketPartsRouter } from './modules/brand-crm/ticketParts.routes.js';
import express from 'express';
import { requireAuth, requireRole } from './middleware/auth.js';
import { attachServiceProvider } from './middleware/serviceProvider.js';
import { restrictOnboardingApplicant } from './middleware/providerOnboardingAccess.js';
import { providerOnboardingRouter, providerKitRouter, adminOnboardingRouter, adminKitRouter, adminKitOrderRouter, providerPaymentWebhookRouter } from './modules/provider-onboarding/onboarding.routes.js';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env, isProd, isTest } from './config/env.js';
import { requestLogger } from './middleware/requestLogger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { healthRouter } from './modules/health/health.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { catalogRouter } from './modules/catalog/catalog.routes.js';
import { catalogAdminRouter } from './modules/catalog/catalogAdmin.routes.js';
import { bookingRouter } from './modules/booking/booking.routes.js';
import { serviceRequestRouter } from './modules/service-requests/serviceRequest.routes.js';
import { applianceRouter } from './modules/service-requests/ownedAppliance.routes.js';
import { productRouter } from './modules/buy-commerce/product.routes.js';
import { productCategoryRouter } from './modules/buy-commerce/productCategory.routes.js';
import { cartRouter } from './modules/buy-commerce/cart.routes.js';
import { wishlistRouter } from './modules/buy-commerce/wishlist.routes.js';
import { orderRouter } from './modules/buy-commerce/order.routes.js';
import { couponRouter } from './modules/rewards-loyalty/coupon.routes.js';
import { exchangeRouter } from './modules/warranty-amc-exchange/exchange.routes.js';
import { walletRouter } from './modules/payments-wallet/wallet.routes.js';
import warrantyAmcRouter from './modules/warranty-amc-exchange/warrantyAmc.routes.js';
import { protectionCheckoutRouter } from './modules/warranty-amc-exchange/protectionCheckout.routes.js';
import { protectionActivationRouter } from './modules/warranty-amc-exchange/protectionActivation.routes.js';
import { amcRouter, amcPartnerRouter, amcAdminRouter } from './modules/amc/amc.routes.js';
import { protectionVerificationRouter } from './modules/super-admin/protectionVerification.routes.js';
import { City } from './modules/super-admin/city.model.js';
import { serviceProviderRouter } from './modules/service-provider/serviceProvider.routes.js';
import { partnerRegistrationRouter, partnerApplicationRouter, servicePartnersRouter, onboardingExecutivesRouter } from './modules/provider-onboarding/partnerApplication.routes.js';
import { assistantRouter } from './modules/service-provider/assistant.routes.js';
import { jobRouter } from './modules/service-provider/job.routes.js';
import { claimRouter as serviceProviderClaimRouter } from './modules/service-provider/claim.routes.js';
import { inventoryRouter } from './modules/service-provider/inventory.routes.js';
import { earningsRouter } from './modules/service-provider/earnings.routes.js';
import { academyRouter } from './modules/service-provider/academy.routes.js';
import { skillCertificationRouter, adminSkillCertificationRouter } from './modules/service-provider/skillCertification.routes.js';
import { brandBillingRouter, adminBrandBillingRouter } from './modules/brand-crm/billing.routes.js';
import { brandRateRouter, adminBrandRateRouter, adminBillingLineRouter } from './modules/brand-crm/brandRate.routes.js';
import { replacementApprovalRouter } from './modules/brand-admin/replacementApproval.routes.js';
import { reverseLogisticsReturnRouter } from './modules/brand-admin/reverseLogisticsReturn.routes.js';
import { brandCatalogRouter } from './modules/brand-admin/brandCatalog.routes.js';
import { teamRouter } from './modules/brand-admin/team.routes.js';
import { brandRoleRouter } from './modules/brand-admin/brandRole.routes.js';
import { brandUserRouter } from './modules/brand-admin/brandUser.routes.js';
import { generatedDocumentRouter } from './modules/brand-admin/generatedDocument.routes.js';
import { brandEscalationRouter } from './modules/brand-admin/brandEscalation.routes.js';
import { brandInsightsRouter } from './modules/brand-admin/brandInsights.routes.js';
import { brandSettingsRouter } from './modules/brand-admin/brandSettings.routes.js';
import { brandAcademyRouter } from './modules/brand-admin/brandAcademy.routes.js';
import { brandRouter } from './modules/super-admin/brand.routes.js';
import { brandAccessControl } from './modules/brand-crm/brandAccess.js';
import { warrantyPolicyRouter, adminWarrantyPolicyRouter } from './modules/brand-crm/warrantyPolicy.routes.js';
import { ticketCommRouter } from './modules/brand-crm/ticketComm.routes.js';
import { brandTicketRouter } from './modules/brand-crm/brandTicket.routes.js';
import { registrationRouter } from './modules/brand-crm/registration.routes.js';
import { customer360Router } from './modules/brand-crm/customer360.routes.js';
import { brandPermissionRouter } from './modules/brand-crm/brandPermission.routes.js';
import { brandAdminRouter } from './modules/super-admin/brandAdmin.routes.js';
import { cityRouter } from './modules/super-admin/city.routes.js';
import { asmRouter } from './modules/super-admin/asm.routes.js';
import { assignmentWeightingRouter } from './modules/super-admin/assignmentWeighting.routes.js';
import { platformSettingsRouter } from './modules/super-admin/platformSettings.routes.js';
import { sparePartCatalogRouter } from './modules/super-admin/sparePartCatalog.routes.js';
import { adminPartnerDepositRouter, providerDepositRouter } from './modules/spare-parts/partnerDeposit.routes.js';
import { adminStockOrderRouter, providerStockOrderRouter } from './modules/spare-parts/partnerStockOrder.routes.js';
import { adminSparePartsReportsRouter, providerWalletTxnRouter } from './modules/spare-parts/sparePartsReports.routes.js';
import { escalationRouter } from './modules/super-admin/escalation.routes.js';
import { auditLogRouter } from './modules/super-admin/auditLog.routes.js';
import { liveTrackingRouter } from './modules/super-admin/liveTracking.routes.js';
import { cmsRouter } from './modules/super-admin/cms.routes.js';
import { homeTileRouter } from './modules/super-admin/homeTile.routes.js';
import { homeSectionRouter } from './modules/super-admin/homeSection.routes.js';
import { loyaltyConfigRouter } from './modules/super-admin/loyaltyConfig.routes.js';
import { partnerGrowthRouter, adminPartnerGrowthRouter } from './modules/partner-growth/partnerGrowth.routes.js';
import { platformRoleRouter } from './modules/super-admin/platformRole.routes.js';
import { staffRouter } from './modules/super-admin/staff.routes.js';
import { platformUserRouter } from './modules/super-admin/platformUser.routes.js';
import { adminServiceProviderRouter } from './modules/super-admin/adminServiceProvider.routes.js';
import { cityChangeRequestRouter } from './modules/super-admin/cityChangeRequest.routes.js';
import { adminPartOrderRouter } from './modules/super-admin/adminPartOrder.routes.js';
import { warrantyRegistrationRouter } from './modules/super-admin/warrantyRegistration.routes.js';
import { analyticsRouter } from './modules/super-admin/analytics.routes.js';
import { adminAmcRouter } from './modules/super-admin/adminAmc.routes.js';
import { revenueRouter } from './modules/super-admin/revenue.routes.js';
import { reportsRouter } from './modules/super-admin/marginReport.routes.js';
import { plansAdminRouter } from './modules/super-admin/plansAdmin.routes.js';
import { billingTransactionRouter } from './modules/super-admin/billingTransaction.routes.js';
import { gatewayTransactionRouter } from './modules/super-admin/gatewayTransaction.routes.js';
import { adminPartnerPayoutRouter } from './modules/service-provider/partnerPayoutAdmin.routes.js';
import { superAdminClaimRouter } from './modules/super-admin/claim.routes.js';
import { extendedWarrantyPlanRouter } from './modules/super-admin/extendedWarrantyPlan.routes.js';
import { adminOrderRouter } from './modules/super-admin/adminOrder.routes.js';
import { brandActionsRouter } from './modules/brand-admin/brandActions.routes.js';
import {
  warrantyCatalogPublicRouter,
  warrantyCatalogAdminRouter,
  warrantyCoverageBrandRouter,
} from './modules/partner-warranty/warrantyCatalog.routes.js';
import { warrantyClaimCustomerRouter } from './modules/partner-warranty/warrantyClaim.routes.js';
import { brandWarrantyClaimRouter } from './modules/partner-warranty/brandClaim.routes.js';
import { warrantyPartnerJobRouter } from './modules/partner-warranty/partnerWarrantyJob.routes.js';
import { adminWarrantyClaimRouter } from './modules/partner-warranty/adminClaim.routes.js';
import { brandWarrantyWebhookRouter, adminWarrantyWebhookRouter } from './modules/partner-warranty/claimWebhooks.routes.js';
import { adminB2b2cPayoutRouter } from './modules/partner-warranty/b2b2cPayout.routes.js';
import { uploadRouter } from './modules/shared/upload.routes.js';
import { superAdminExchangeRequestRouter } from './modules/super-admin/exchangeRequest.routes.js';
import { chatRouter } from './modules/chat/chat.routes.js';
import { notificationRouter } from './modules/notifications/notification.routes.js';
import { reviewRouter } from './modules/reviews/review.routes.js';
import { callRouter } from './modules/calls/call.routes.js';
import { devRouter } from './modules/shared/dev.routes.js';
import { LOCAL_UPLOAD_DIR } from './modules/shared/fileUpload.js';

export function createApp() {
  const app = express();

  // Trust reverse proxy (Nginx) so req.ip and express-rate-limit read real client IP from X-Forwarded-For
  app.set('trust proxy', 1);

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (!isProd && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
          return callback(null, true);
        }
        if (
          env.corsOrigins.includes(origin) ||
          env.corsOrigins.includes('*') ||
          /\.vercel\.app$/.test(origin)
        ) {
          return callback(null, true);
        }
        callback(null, false);
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '50mb', verify: (req, _res, buffer) => {
    if (req.originalUrl.startsWith('/api/v1/provider-kit-payment-webhook') || req.originalUrl.startsWith('/api/v1/razorpay-webhook')) req.rawBody = buffer;
  } }));
  app.use(express.urlencoded({ limit: '50mb', extended: true }));
  app.use(requestLogger);
  app.use(auditRequestContext);

  // Generous global ceiling; auth.routes.js applies a tighter one on top for its
  // brute-force-sensitive endpoints (login, OTP). Skipped in NODE_ENV=test for the
  // same reason auth.routes.js's authRateLimit is: the E2E suite's total request
  // volume across ~15 spec files in one server process (each with heavy multi-step
  // fixture setup) now legitimately exceeds 600 requests inside a single test run,
  // well before 15 minutes elapse — found by the Phase 8 addition pushing the full
  // suite over the threshold for the first time (two tests failed with "Too many
  // requests" instead of their real assertions). This isn't a real request-volume
  // signal to test against; it's an artifact of Playwright reusing one long-lived
  // server process for the whole suite.
  if (!isTest) {
    app.use(
      rateLimit({
        windowMs: 15 * 60 * 1000,
        // A page makes ~15 API calls and some screens poll (Bookings every 5 s),
        // so 600 per IP per 15 minutes was reached by one active customer — and
        // far sooner by users sharing an office or mobile-carrier IP. This is a
        // flood backstop; the credential endpoints have their own tight limit.
        limit: isProd ? 4000 : 20000,
        standardHeaders: true,
        legacyHeaders: false,
        message: {
          data: null,
          error: { message: 'Too many requests, please try again later.' },
          meta: {},
        },
      }),
    );
  }

  // Static uploads directory — serves local uploads and fallback files when Cloudinary is unconfigured or offline.
  app.use('/uploads', express.static(LOCAL_UPLOAD_DIR, {
    // Uploaded media is embedded by the frontend on its own origin. Keep
    // Helmet's stricter resource policy on API responses, but allow media.
    setHeaders: res => res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'),
  }));

  // Seamless fallback for requests sent without /api/v1 prefix (e.g. /auth/login -> /api/v1/auth/login)
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/') && !req.path.startsWith('/uploads')) {
      req.url = '/api/v1' + req.url;
    }
    next();
  });

  app.use('/api/v1', healthRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/catalog', catalogRouter);
  app.use('/api/v1/bookings', bookingRouter);
  app.use('/api/v1/super-admin/customer-invoices', customerInvoiceAdminRouter);
  app.use('/api/v1/service-requests', serviceRequestRouter);
  app.use('/api/v1/appliances', applianceRouter);
  app.use('/api/v1/products', productRouter);
  app.use('/api/v1/product-categories', productCategoryRouter);
  app.use('/api/v1/cart', cartRouter);
  app.use('/api/v1/wishlist', wishlistRouter);
  app.use('/api/v1/orders', orderRouter);
  app.use('/api/v1/coupons', couponRouter);
  app.use('/api/v1/exchange', exchangeRouter);
  app.use('/api/v1/wallet', walletRouter);
  app.use('/api/v1/service-provider/register', partnerRegistrationRouter);
  app.use('/api/v1/service-provider', requireAuth, requireRole('service_provider'), attachServiceProvider, restrictOnboardingApplicant);
  app.use('/api/v1/service-provider/onboarding', providerOnboardingRouter);
  app.use('/api/v1/service-provider/application', partnerApplicationRouter);
  app.use('/api/v1/service-provider/kits', providerKitRouter);
  app.use('/api/v1/super-admin/provider-onboarding', adminOnboardingRouter);
  app.use('/api/v1/super-admin/service-partners', servicePartnersRouter);
  app.use('/api/v1/super-admin/onboarding-executives', onboardingExecutivesRouter);
  app.use('/api/v1/super-admin/provider-kits', adminKitRouter);
  app.use('/api/v1/super-admin/provider-kit-orders', adminKitOrderRouter);
  app.use('/api/v1/provider-kit-payment-webhook', providerPaymentWebhookRouter);
  // The same handler under a name that says what it is: point Razorpay's
  // webhook (payment.captured, refund.processed) here.
  app.use('/api/v1/razorpay-webhook', providerPaymentWebhookRouter);
  app.use('/api/v1/service-provider/profile', serviceProviderRouter);
  app.use('/api/v1/service-provider/assistant', assistantRouter);
  app.use('/api/v1/service-provider/jobs', jobRouter);
  app.use('/api/v1/service-provider/warranty-jobs', warrantyPartnerJobRouter);
  app.use('/api/v1/service-provider/claims', serviceProviderClaimRouter);
  app.use('/api/v1/service-provider/inventory', inventoryRouter);
  app.use('/api/v1/service-provider/deposit', providerDepositRouter);
  app.use('/api/v1/service-provider/stock-orders', providerStockOrderRouter);
  app.use('/api/v1/service-provider/wallet-transactions', providerWalletTxnRouter);
  app.use('/api/v1/service-provider/earnings', earningsRouter);
  app.use('/api/v1/service-provider/academy', academyRouter);
  app.use('/api/v1/service-provider/certifications', skillCertificationRouter);
  app.use('/api/v1/service-provider/growth', partnerGrowthRouter);
  // Brand Panel access control (docs/brand-crm Phase 2): authenticates, checks
  // brand scope and the route's permission — deny by default — before any
  // brand router runs.
  app.use('/api/v1/brand', ...brandAccessControl, auditMutations);
  app.use('/api/v1/intake', intakeRouter);
  app.use('/api/v1/brand/api-keys', apiKeyRouter());
  app.use('/api/v1/super-admin/api-keys', apiKeyRouter({ platform: true }));
  app.use('/api/v1/brand/audit-logs', brandAuditRouter);
  app.use('/api/v1/brand/customers', customer360Router);
  app.use('/api/v1/brand', ticketPartsRouter);
  app.use('/api/v1/brand', ticketCommRouter);
  app.use('/api/v1/brand/tickets', registrationRouter);
  app.use('/api/v1/brand/tickets',brandTicketRouter);
  app.use('/api/v1/brand/warranty-policies', warrantyPolicyRouter);
  app.use('/api/v1/super-admin/brands/:brandId/warranty-policies', adminWarrantyPolicyRouter);
  app.use('/api/v1/brand/permissions', brandPermissionRouter);
  app.use('/api/v1/brand/reports', brandReportsRouter);
  app.use('/api/v1/brand/billing', brandBillingRouter);
  app.use('/api/v1/super-admin/brand-billing', adminBrandBillingRouter);
  app.use('/api/v1/brand/rates', brandRateRouter);
  app.use('/api/v1/super-admin/brand-rates', adminBrandRateRouter);
  app.use('/api/v1/super-admin/billing-lines', adminBillingLineRouter);
  app.use('/api/v1/brand/replacement-approvals', replacementApprovalRouter);
  app.use('/api/v1/brand/returns', reverseLogisticsReturnRouter);
  app.use('/api/v1/brand/catalog', brandCatalogRouter);
  app.use('/api/v1/brand/teams', teamRouter);
  app.use('/api/v1/brand/roles', brandRoleRouter);
  app.use('/api/v1/brand/users', brandUserRouter);
  app.use('/api/v1/brand/documents', generatedDocumentRouter);
  app.use('/api/v1/brand/escalations', brandEscalationRouter);
  app.use('/api/v1/brand/settings', brandSettingsRouter);
  app.use('/api/v1/brand/actions', brandActionsRouter);
  app.use('/api/v1/brand/academy', brandAcademyRouter);
  app.use('/api/v1/brand/warranty-coverage', warrantyCoverageBrandRouter);
  app.use('/api/v1/brand/warranty-claims', brandWarrantyClaimRouter);
  app.use('/api/v1/brand/warranty-webhook', brandWarrantyWebhookRouter);
  app.use('/api/v1/brand', brandInsightsRouter);
  app.use('/api/v1/super-admin/brands', brandRouter);
  app.use('/api/v1/super-admin/brand-admins', brandAdminRouter);
  app.use('/api/v1/super-admin/cities', cityRouter);
  app.use('/api/v1/super-admin/catalogue', catalogAdminRouter);
  app.use('/api/v1/super-admin/asms', asmRouter);
  app.use('/api/v1/super-admin/assignment-weighting', assignmentWeightingRouter);
  app.use('/api/v1/super-admin/settings', platformSettingsRouter);
  app.use('/api/v1/super-admin/spare-parts', sparePartCatalogRouter);
  app.use('/api/v1/super-admin/partner-deposits', adminPartnerDepositRouter);
  app.use('/api/v1/super-admin/stock-orders', adminStockOrderRouter);
  app.use('/api/v1/super-admin/spare-parts-reports', adminSparePartsReportsRouter);
  app.use('/api/v1/super-admin/escalations', escalationRouter);
  app.use('/api/v1/super-admin/audit-logs', auditLogRouter);
  app.use('/api/v1/super-admin/tracking', liveTrackingRouter);
  app.use('/api/v1/super-admin/loyalty', loyaltyConfigRouter);
  app.use('/api/v1/super-admin/partner-growth', adminPartnerGrowthRouter);
  app.use('/api/v1/super-admin/certifications', adminSkillCertificationRouter);
  app.use('/api/v1/super-admin/roles', platformRoleRouter);
  app.use('/api/v1/super-admin/staff', staffRouter);
  app.use('/api/v1/super-admin/users', platformUserRouter);
  app.use('/api/v1/super-admin/service-providers', adminServiceProviderRouter);
  app.use('/api/v1/super-admin/city-change-requests', cityChangeRequestRouter);
  app.use('/api/v1/super-admin/part-orders', adminPartOrderRouter);
  app.use('/api/v1/super-admin/warranty-registrations', warrantyRegistrationRouter);
  app.use('/api/v1/super-admin/protection-verification', protectionVerificationRouter);
  app.use('/api/v1/super-admin/analytics', analyticsRouter);
  // AMC has its own journey (modules/amc); its order desk sits beside the older AMC console.
  app.use('/api/v1/super-admin/amc/orders', amcAdminRouter);
  app.use('/api/v1/super-admin/amc', adminAmcRouter);
  app.use('/api/v1/super-admin/revenue', revenueRouter);
  app.use('/api/v1/super-admin/reports', reportsRouter);
  app.use('/api/v1/super-admin/plans', plansAdminRouter);
  app.use('/api/v1/super-admin/billing', billingTransactionRouter);
  app.use('/api/v1/super-admin/transactions', gatewayTransactionRouter);
  app.use('/api/v1/super-admin/claims', superAdminClaimRouter);
  app.use('/api/v1/super-admin/extended-warranty-plans', extendedWarrantyPlanRouter);
  app.use('/api/v1/super-admin/orders', adminOrderRouter);
  app.use('/api/v1/uploads', uploadRouter);
  app.use('/api/v1/super-admin/exchange-requests', superAdminExchangeRequestRouter);
  app.use('/api/v1/amc/partner', amcPartnerRouter);
  app.use('/api/v1/amc', amcRouter);
  app.use('/api/v1/warranty-amc/checkouts', protectionCheckoutRouter);
  app.use('/api/v1/warranty-amc/activation', protectionActivationRouter);
  app.use('/api/v1/warranty-amc', warrantyAmcRouter);
  app.use('/api/v1/partner-warranty/claims', warrantyClaimCustomerRouter);
  app.use('/api/v1/partner-warranty', warrantyCatalogPublicRouter);
  app.use('/api/v1/super-admin/warranty-catalog', warrantyCatalogAdminRouter);
  app.use('/api/v1/super-admin/warranty-claims', adminWarrantyClaimRouter);
  app.use('/api/v1/super-admin/warranty-webhooks', adminWarrantyWebhookRouter);
  app.use('/api/v1/super-admin/b2b2c-payouts', adminB2b2cPayoutRouter);
  app.use('/api/v1/super-admin/partner-payouts', adminPartnerPayoutRouter);
  app.use('/api/v1/cms', cmsRouter);
  app.use('/api/v1/cms/home-tiles', homeTileRouter);
  app.use('/api/v1/cms/home-layout', homeSectionRouter);
  app.use('/api/v1/chat', chatRouter);
  app.use('/api/v1/notifications', notificationRouter);
  app.use('/api/v1/reviews', reviewRouter);
  app.use('/api/v1/calls', callRouter);
  if (!isProd) app.use('/api/v1', devRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

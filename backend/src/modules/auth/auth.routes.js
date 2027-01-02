import { ServiceProvider } from '../service-provider/serviceProvider.model.js';
import { eligibilityFor } from '../provider-onboarding/eligibility.service.js';
import { Router } from 'express';
import { loadBrandAccess } from '../brand-crm/brandPermission.middleware.js';
import { ROLES } from '../../config/constants.js';
import rateLimit from 'express-rate-limit';
import { validate } from '../../middleware/validate.js';
import { requireAuth } from '../../middleware/auth.js';
import { otpResendRateLimit, forgotPasswordOtpRateLimit } from '../../middleware/otpRateLimit.js';
import { User } from './user.model.js';
import { ok } from '../../utils/respond.js';
import { isTest, isProd } from '../../config/env.js';
import * as authService from './auth.service.js';
import {
  loginSchema,
  otpSendSchema,
  otpVerifySchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  refreshSchema,
  logoutSchema,
  signupCheckSchema,
  signupVerifySchema,
  changePasswordSchema,
  firstLoginPasswordSchema,
  updateOwnProfileSchema,
} from './auth.validation.js';

export const authRouter = Router();

// Tighter than the app-wide default (app.js) — for the brute-force-sensitive
// endpoints only (password checks, OTP guesses, signup, password reset). It used
// to cover the whole /auth router, including GET /auth/me, which the app calls
// on every page load: a customer opening ~30 pages in 15 minutes (or several
// users behind one office / mobile-carrier IP) was locked out with "Too many
// login attempts". Only failed attempts count, so legitimate logins never
// consume the budget. Skipped in NODE_ENV=test.
const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: isProd ? 30 : 1000,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    data: null,
    error: { message: 'Too many login attempts. Please wait 15 minutes and try again.' },
    meta: {},
  },
});
if (!isTest) authRouter.use(['/login', '/signup', '/otp', '/forgot-password', '/reset-password'], authRateLimit);

// Separate, role+device-aware budgets for the two endpoints that actually
// send an OTP (see otpRateLimit.js) — narrower and more targeted than the
// generic per-IP authRateLimit above, which still also applies to these.
const otpSendMiddlewares = isTest ? [] : [otpResendRateLimit];
const forgotPasswordMiddlewares = isTest ? [] : [forgotPasswordOtpRateLimit];

authRouter.post('/signup/check', validate(signupCheckSchema), async (req, res, next) => {
  try {
    ok(res, await authService.signupCheck(req.body));
  } catch (err) {
    next(err);
  }
});

// Public — the "Verify" button next to the referral code field on signup,
// before any account (or auth token) exists yet.
authRouter.get('/referral-code/:code', async (req, res, next) => {
  try {
    ok(res, await authService.checkReferralCode(req.params.code));
  } catch (err) {
    next(err);
  }
});

authRouter.post('/signup/verify', validate(signupVerifySchema), async (req, res, next) => {
  try {
    ok(res, await authService.signupVerify(req.body));
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', validate(loginSchema), async (req, res, next) => {
  try {
    ok(res, await authService.login(req.body));
  } catch (err) {
    next(err);
  }
});

authRouter.post('/otp/send', ...otpSendMiddlewares, validate(otpSendSchema), async (req, res, next) => {
  try {
    ok(res, await authService.resendOtp(req.body));
  } catch (err) {
    next(err);
  }
});

authRouter.post('/otp/verify', validate(otpVerifySchema), async (req, res, next) => {
  try {
    ok(res, await authService.verifyLoginOtp(req.body));
  } catch (err) {
    next(err);
  }
});

authRouter.post('/forgot-password', ...forgotPasswordMiddlewares, validate(forgotPasswordSchema), async (req, res, next) => {
  try {
    ok(res, await authService.forgotPassword(req.body));
  } catch (err) {
    next(err);
  }
});

authRouter.post('/reset-password', validate(resetPasswordSchema), async (req, res, next) => {
  try {
    await authService.resetPassword(req.body);
    ok(res, { message: 'Password updated' });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', validate(refreshSchema), async (req, res, next) => {
  try {
    ok(res, await authService.refreshSession(req.body.refreshToken));
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', validate(logoutSchema), async (req, res, next) => {
  try {
    await authService.logout(req.body.refreshToken);
    ok(res, { message: 'Logged out' });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ error: { message: 'User not found' } });
    }
    const referralsCount = await User.countDocuments({ referredBy: req.user.id });
    const userObj = user.toJSON();
    delete userObj.passwordHash;
    userObj.referralsCount = referralsCount;
    if (user.role === ROLES.SERVICE_PROVIDER) {
      const provider = await ServiceProvider.findOne({ user: user._id });
      userObj.providerAccess = await eligibilityFor(provider);
    }
    // req.user.permissions comes straight from the access token (requireAuth
    // decodes it), so this stays free — no extra resolvePermissions() query.
    // Brand users are the exception: their permissions are enforced from the
    // database (docs/brand-crm Phase 2), so the panel must see the same set.
    if (user.role === ROLES.BRAND_ADMIN) {
      const access = await loadBrandAccess(user._id);
      return ok(res, {
        ...userObj,
        permissions: [...(access?.permissions || [])],
        brandRoles: access?.roles || [],
      });
    }
    if (user.role === ROLES.SUB_ADMIN) {
      return ok(res, {
        ...userObj,
        permissions: req.user.permissions || [],
        staffRoles: req.user.roles || [],
        department: req.user.department || '',
        designation: req.user.designation || '',
        scopeType: req.user.scopeType || 'all',
        states: req.user.states || [],
        zones: req.user.zones || [],
      });
    }
    ok(res, { ...userObj, permissions: req.user.permissions });
  } catch (err) {
    next(err);
  }
});

// ReferEarn.jsx's "who I've referred" tracker.
authRouter.get('/referrals', requireAuth, async (req, res, next) => {
  try {
    const { items, meta } = await authService.listMyReferrals(req.user.id, req.query);
    ok(res, items, meta);
  } catch (err) {
    next(err);
  }
});

// Address CRUD Routes
authRouter.get('/addresses', requireAuth, async (req, res, next) => {
  try {
    ok(res, await authService.getAddresses(req.user.id));
  } catch (err) {
    next(err);
  }
});

authRouter.post('/addresses', requireAuth, async (req, res, next) => {
  try {
    ok(res, await authService.addAddress(req.user.id, req.body));
  } catch (err) {
    next(err);
  }
});

authRouter.put('/addresses/:id', requireAuth, async (req, res, next) => {
  try {
    ok(res, await authService.updateAddress(req.user.id, req.params.id, req.body));
  } catch (err) {
    next(err);
  }
});

authRouter.delete('/addresses/:id', requireAuth, async (req, res, next) => {
  try {
    ok(res, await authService.deleteAddress(req.user.id, req.params.id));
  } catch (err) {
    next(err);
  }
});

authRouter.patch('/addresses/:id/default', requireAuth, async (req, res, next) => {
  try {
    ok(res, await authService.setDefaultAddress(req.user.id, req.params.id));
  } catch (err) {
    next(err);
  }
});

// Payment Methods Tokenization Routes (PCI-DSS Compliant)
authRouter.get('/payment-methods', requireAuth, async (req, res, next) => {
  try {
    ok(res, await authService.getPaymentMethods(req.user.id));
  } catch (err) {
    next(err);
  }
});

authRouter.post('/payment-methods/tokenize-card', requireAuth, async (req, res, next) => {
  try {
    ok(res, await authService.tokenizeAndSaveCard(req.user.id, req.body));
  } catch (err) {
    next(err);
  }
});

authRouter.post('/payment-methods/tokenize-upi', requireAuth, async (req, res, next) => {
  try {
    ok(res, await authService.tokenizeAndSaveUpi(req.user.id, req.body));
  } catch (err) {
    next(err);
  }
});

authRouter.delete('/payment-methods/:id', requireAuth, async (req, res, next) => {
  try {
    ok(res, await authService.deletePaymentMethod(req.user.id, req.params.id));
  } catch (err) {
    next(err);
  }
});

authRouter.patch('/payment-methods/:id/primary', requireAuth, async (req, res, next) => {
  try {
    ok(res, await authService.setPrimaryPaymentMethod(req.user.id, req.params.id));
  } catch (err) {
    next(err);
  }
});



// Authenticated self-service password change (any role).
authRouter.patch('/password', requireAuth, validate(changePasswordSchema), async (req, res, next) => {
  try {
    await authService.changePassword(req.user.id, req.body);
    ok(res, { changed: true });
  } catch (err) {
    next(err);
  }
});

authRouter.patch('/first-login-password', requireAuth, validate(firstLoginPasswordSchema), async (req, res, next) => {
  try {
    await authService.completeFirstLoginPassword(req.user.id, req.body.newPassword);
    ok(res, { changed: true });
  } catch (err) {
    next(err);
  }
});

authRouter.patch('/me', requireAuth, validate(updateOwnProfileSchema), async (req, res, next) => {
  try {
    ok(res, await authService.updateOwnProfile(req.user.id, req.body));
  } catch (err) {
    next(err);
  }
});

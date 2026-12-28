import { z } from 'zod';
import { addCustomerInvoiceRoutes } from './customerInvoice.routes.js';
import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { ok, created } from '../../utils/respond.js';
import { ROLES } from '../../config/constants.js';
import * as bookingService from './booking.service.js';
import { createBookingSchema, listBookingsQuerySchema, idParamSchema, verifyBookingPaymentSchema, rescheduleBookingSchema, respondPartRequestSchema } from './booking.validation.js';
export const bookingRouter = Router();
bookingRouter.use(requireAuth, requireRole(ROLES.CUSTOMER));
addCustomerInvoiceRoutes(bookingRouter);

bookingRouter.post('/', validate(createBookingSchema), async (req, res, next) => {
  try {
    const { booking, serviceRequest, serviceProvider, razorpay } = await bookingService.createBooking(req.user.id, req.body);
    created(res, {
      booking,
      serviceRequest,
      serviceProvider: serviceProvider ? { id: serviceProvider.id, name: serviceProvider.name, rating: serviceProvider.rating } : null,
      razorpay,
    });
  } catch (err) {
    next(err);
  }
});

bookingRouter.get('/', validate(listBookingsQuerySchema, 'query'), async (req, res, next) => {
  try {
    const { items, meta } = await bookingService.listBookings(req.user.id, req.query);
    ok(res, items, meta);
  } catch (err) {
    next(err);
  }
});

bookingRouter.get('/:id', validate(idParamSchema, 'params'), async (req, res, next) => {
  try {
    ok(res, await bookingService.getBooking(req.user.id, req.params.id));
  } catch (err) {
    next(err);
  }
});

bookingRouter.post('/:id/cancel', validate(idParamSchema, 'params'), async (req, res, next) => {
  try {
    ok(res, await bookingService.cancelBooking(req.user.id, req.params.id, req.body?.reason));
  } catch (err) {
    next(err);
  }
});

bookingRouter.post(
  '/:id/reschedule',
  validate(idParamSchema, 'params'),
  validate(rescheduleBookingSchema),
  async (req, res, next) => {
    try {
      ok(res, await bookingService.rescheduleBooking(req.user.id, req.params.id, req.body));
    } catch (err) {
      next(err);
    }
  },
);

bookingRouter.post(
  '/:id/respond-part-request',
  validate(idParamSchema, 'params'),
  validate(respondPartRequestSchema),
  async (req, res, next) => {
    try {
      ok(res, await bookingService.respondToPartRequest(req.user.id, req.params.id, req.body));
    } catch (err) {
      next(err);
    }
  },
);

// The customer approves or declines the price of a spare part for an extra
// appliance the partner is servicing on this visit.
bookingRouter.post(
  '/:id/extra-parts/:partId/respond',
  validate(z.object({ id: z.string().min(1), partId: z.string().regex(/^[a-f0-9]{24}$/i) }), 'params'),
  validate(z.object({ approve: z.boolean() }).strict()),
  async (req, res, next) => {
    try {
      ok(res, await bookingService.respondToExtraPart(req.user.id, req.params.id, req.params.partId, req.body));
    } catch (err) {
      next(err);
    }
  },
);

bookingRouter.post(
  '/:id/re-raise-part-request',
  validate(idParamSchema, 'params'),
  async (req, res, next) => {
    try {
      ok(res, await bookingService.reRaisePartRequest(req.user.id, req.params.id));
    } catch (err) {
      next(err);
    }
  },
);

bookingRouter.post(
  '/:id/retry-search',
  validate(idParamSchema, 'params'),
  async (req, res, next) => {
    try {
      ok(res, await bookingService.retrySearchBooking(req.user.id, req.params.id));
    } catch (err) {
      next(err);
    }
  },
);

// Confirms the advance a customer paid through Razorpay Checkout. Same
// server-side order-id lookup as the order and job verify endpoints.
bookingRouter.post(
  '/:id/verify-payment',
  validate(idParamSchema, 'params'),
  validate(verifyBookingPaymentSchema),
  async (req, res, next) => {
    try {
      ok(res, await bookingService.verifyBookingPayment(req.user.id, req.params.id, req.body));
    } catch (err) {
      next(err);
    }
  },
);

bookingRouter.post(
  '/:id/balance-payment/order',
  validate(idParamSchema, 'params'),
  async (req, res, next) => {
    try {
      ok(res, await bookingService.createBalancePaymentOrder(req.user.id, req.params.id));
    } catch (err) {
      next(err);
    }
  },
);

bookingRouter.post(
  '/:id/balance-payment/verify',
  validate(idParamSchema, 'params'),
  validate(verifyBookingPaymentSchema),
  async (req, res, next) => {
    try {
      ok(res, await bookingService.verifyBalancePayment(req.user.id, req.params.id, req.body));
    } catch (err) {
      next(err);
    }
  },
);

import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAuth, requireRole, requireAdminAccess } from '../../middleware/auth.js';
import { ok, created } from '../../utils/respond.js';
import { ROLES } from '../../config/constants.js';
import * as loyaltyConfigService from './loyaltyConfig.service.js';
import {
  createMilestoneSchema,
  updateMilestoneSchema,
  updateSpinWheelSchema,
  idParamSchema,
  createReferralCampaignSchema,
  updateReferralCampaignSchema,
  updateRewardsProgramSchema,
} from './loyaltyConfig.validation.js';
import * as rewardsService from '../rewards-loyalty/rewards.service.js';

export const loyaltyConfigRouter = Router();
loyaltyConfigRouter.use(requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.SUB_ADMIN), requireAdminAccess(['settings', 'mkt_rewards', 'mkt_referrals']));

loyaltyConfigRouter.get('/milestones', async (req, res, next) => {
  try {
    ok(res, await loyaltyConfigService.listMilestones());
  } catch (err) {
    next(err);
  }
});
loyaltyConfigRouter.post('/milestones', validate(createMilestoneSchema), async (req, res, next) => {
  try {
    created(res, await loyaltyConfigService.createMilestone(req.body));
  } catch (err) {
    next(err);
  }
});
loyaltyConfigRouter.put(
  '/milestones/:id',
  validate(idParamSchema, 'params'),
  validate(updateMilestoneSchema),
  async (req, res, next) => {
    try {
      ok(res, await loyaltyConfigService.updateMilestone(req.params.id, req.body));
    } catch (err) {
      next(err);
    }
  },
);
loyaltyConfigRouter.delete('/milestones/:id', validate(idParamSchema, 'params'), async (req, res, next) => {
  try {
    await loyaltyConfigService.deleteMilestone(req.params.id);
    ok(res, { deleted: true });
  } catch (err) {
    next(err);
  }
});

// The Rewards Program: earning, levels, tasks and the spin wheel in one.
loyaltyConfigRouter.get('/program', async (req, res, next) => {
  try {
    ok(res, await rewardsService.getProgramForAdmin());
  } catch (err) {
    next(err);
  }
});
loyaltyConfigRouter.put('/program', validate(updateRewardsProgramSchema), async (req, res, next) => {
  try {
    ok(res, await rewardsService.updateProgram(req.body));
  } catch (err) {
    next(err);
  }
});

loyaltyConfigRouter.get('/spin-wheel', async (req, res, next) => {
  try {
    ok(res, await loyaltyConfigService.getSpinWheelConfig());
  } catch (err) {
    next(err);
  }
});
loyaltyConfigRouter.put('/spin-wheel', validate(updateSpinWheelSchema), async (req, res, next) => {
  try {
    ok(res, await loyaltyConfigService.updateSpinWheelConfig(req.body));
  } catch (err) {
    next(err);
  }
});

loyaltyConfigRouter.get('/referral-stats', async (req, res, next) => {
  try {
    ok(res, await loyaltyConfigService.getReferralStats());
  } catch (err) {
    next(err);
  }
});

loyaltyConfigRouter.get('/referral-campaigns', async (req, res, next) => {
  try {
    ok(res, await loyaltyConfigService.listReferralCampaigns());
  } catch (err) {
    next(err);
  }
});

loyaltyConfigRouter.post('/referral-campaigns', validate(createReferralCampaignSchema), async (req, res, next) => {
  try {
    created(res, await loyaltyConfigService.createReferralCampaign(req.body));
  } catch (err) {
    next(err);
  }
});

loyaltyConfigRouter.put(
  '/referral-campaigns/:id',
  validate(idParamSchema, 'params'),
  validate(updateReferralCampaignSchema),
  async (req, res, next) => {
    try {
      ok(res, await loyaltyConfigService.updateReferralCampaign(req.params.id, req.body));
    } catch (err) {
      next(err);
    }
  },
);

loyaltyConfigRouter.delete('/referral-campaigns/:id', validate(idParamSchema, 'params'), async (req, res, next) => {
  try {
    await loyaltyConfigService.deleteReferralCampaign(req.params.id);
    ok(res, { deleted: true });
  } catch (err) {
    next(err);
  }
});

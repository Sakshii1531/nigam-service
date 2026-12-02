import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { AMCSubscription } from './amcSubscription.model.js';
import { ExtendedWarrantyOrder } from './extendedWarrantyOrder.model.js';
import { ProtectionCheckout } from './protectionCheckout.model.js';
import { OwnedAppliance } from '../service-requests/ownedAppliance.model.js';
import { checkFile, deleteFile, MAX_DOCUMENTS, missingForReview, storeFile, streamFile } from './protectionActivation.js';
import { emit as emitNotification, emitToAdmins } from '../notifications/notification.service.js';

// Customer side of NCC Shield / AMC activation: add the invoice, product and
// serial-label photos, then send the purchase to NCC for verification.

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
const receive = (req, res, next) => upload.single('file')(req, res, (error) => next(error?.code === 'LIMIT_FILE_SIZE' ? new ApiError(400, 'Files must be 10 MB or smaller') : error));
const params = validate(z.object({ kind: z.enum(['amc', 'extended-warranty']), id: z.string().regex(/^[a-f0-9]{24}$/i) }).passthrough(), 'params');
const handle = (fn) => async (req, res, next) => { try { const data = await fn(req, res); if (data !== undefined) res.json({ data }); } catch (e) { next(e); } };
const modelOf = (kind) => (kind === 'amc' ? AMCSubscription : ExtendedWarrantyOrder);
const EDITABLE = ['Awaiting Documents', 'More Info Needed'];

async function ownPurchase(req) {
  const purchase = await modelOf(req.params.kind).findOne({ _id: req.params.id, user: req.user.id });
  if (!purchase) throw new ApiError(404, 'Protection plan not found');
  if (!purchase.activation?.required) throw new ApiError(400, 'This plan does not need product verification');
  return purchase;
}
const view = (purchase) => purchase.toJSON().activation;

export const protectionActivationRouter = Router();
protectionActivationRouter.use(requireAuth, requireRole('customer'));

protectionActivationRouter.post('/:kind/:id/documents', params, receive, handle(async (req) => {
  const purchase = await ownPurchase(req);
  if (!EDITABLE.includes(purchase.activation.status)) throw new ApiError(409, 'Documents can no longer be changed for this plan');
  const kind = req.body.kind;
  await checkFile(req.file, kind);
  const fileId = await storeFile({ buffer: req.file.buffer, name: req.file.originalname, mimeType: req.file.mimetype, metadata: { user: purchase.user, purchase: purchase._id } });
  const doc = { kind, fileId, name: req.file.originalname.slice(0, 180), mimeType: req.file.mimetype, size: req.file.size, uploadedAt: new Date(), source: 'customer' };
  const saved = await modelOf(req.params.kind).findOneAndUpdate(
    { _id: purchase._id, 'activation.status': { $in: EDITABLE }, [`activation.documents.${MAX_DOCUMENTS - 1}`]: { $exists: false } },
    { $push: { 'activation.documents': doc } }, { new: true },
  );
  if (!saved) { await deleteFile(fileId); throw new ApiError(409, `A plan can hold up to ${MAX_DOCUMENTS} files, and only while verification is open`); }
  return view(saved);
}));

protectionActivationRouter.delete('/:kind/:id/documents/:fileId', params, handle(async (req) => {
  const purchase = await ownPurchase(req);
  if (!EDITABLE.includes(purchase.activation.status)) throw new ApiError(409, 'Documents can no longer be changed for this plan');
  const doc = purchase.activation.documents.find((d) => String(d.fileId) === req.params.fileId);
  if (!doc) throw new ApiError(404, 'Document not found');
  const saved = await modelOf(req.params.kind).findOneAndUpdate(
    { _id: purchase._id, 'activation.status': { $in: EDITABLE } },
    { $pull: { 'activation.documents': { fileId: doc.fileId } } }, { new: true },
  );
  if (!saved) throw new ApiError(409, 'Documents can no longer be changed for this plan');
  await deleteFile(doc.fileId);
  return view(saved);
}));

protectionActivationRouter.get('/:kind/:id/documents/:fileId', params, handle(async (req, res) => {
  const purchase = await ownPurchase(req);
  const doc = purchase.activation.documents.find((d) => String(d.fileId) === req.params.fileId);
  if (!doc) throw new ApiError(404, 'Document not found');
  await streamFile(res, doc);
}));

const submitSchema = z.object({
  serialNumber: z.string().trim().min(3, 'Enter the serial number or IMEI').max(60),
  brand: z.string().trim().max(80).optional(),
  model: z.string().trim().max(120).optional(),
  note: z.string().trim().max(1000).optional(),
}).strict();

protectionActivationRouter.post('/:kind/:id/submit', params, validate(submitSchema), handle(async (req) => {
  const purchase = await ownPurchase(req);
  if (!purchase.paid) throw new ApiError(400, 'Complete the payment first');
  if (!EDITABLE.includes(purchase.activation.status)) throw new ApiError(409, 'This plan is already with NCC or has been decided');
  const { kind } = req.params;
  const hasCheckoutInvoice = Boolean(purchase.checkoutKey && await ProtectionCheckout.exists({ key: purchase.checkoutKey, invoiceName: { $nin: [null, ''] } }));
  purchase.activation.serialNumber = req.body.serialNumber;
  const missing = missingForReview(kind, purchase, { hasCheckoutInvoice });
  if (missing.length) throw new ApiError(400, `Please add ${missing.join(', ')}.`);
  const set = { 'activation.status': 'Under Review', 'activation.submittedAt': new Date(), 'activation.serialNumber': req.body.serialNumber };
  if (kind !== 'amc') set.serialNumber = req.body.serialNumber;
  if (req.body.brand) set.brand = req.body.brand;
  if (req.body.model) set[kind === 'amc' ? 'model' : 'modelNumber'] = req.body.model;
  const resubmitted = purchase.activation.status === 'More Info Needed';
  const saved = await modelOf(kind).findOneAndUpdate(
    { _id: purchase._id, 'activation.status': purchase.activation.status },
    { $set: set, $push: { 'activation.history': { by: req.user.id, byRole: 'customer', action: resubmitted ? 'Sent more information' : 'Sent for verification', note: req.body.note || '' } } },
    { new: true },
  );
  if (!saved) throw new ApiError(409, 'This plan changed while you were sending it. Reload and try again.');
  // Fill the serial number on the saved appliance if the customer had not yet.
  if (saved.appliance) await OwnedAppliance.updateOne({ _id: saved.appliance, user: req.user.id, $or: [{ serialNumber: null }, { serialNumber: '' }] }, { $set: { serialNumber: req.body.serialNumber } });
  const label = kind === 'amc' ? 'AMC plan' : 'NCC Shield';
  const name = saved.planSnapshot?.name || saved.planName || label;
  await emitNotification('protection.update', { user: saved.user, kind, id: String(saved._id), title: 'Verification received', message: `NCC is checking the details for ${name}. We will tell you as soon as it is activated.` });
  await emitToAdmins('protection.review_admin', { kind, id: String(saved._id), number: saved.humanId, label, name });
  return view(saved);
}));


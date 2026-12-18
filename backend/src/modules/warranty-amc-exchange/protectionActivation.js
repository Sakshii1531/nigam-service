import mongoose from 'mongoose';
import sharp from 'sharp';
import { once } from 'node:events';
import { ApiError } from '../../middleware/errorHandler.js';

// NCC Shield and AMC activation (client "Buy Section" brief, Nov 2026):
// payment alone never activates a plan. A purchase sold through the checkout
// carries `activation.required = true` and stays "Pending Activation" until a
// super admin checks the customer's invoice, product photos and serial number
// and approves it. Purchases sold before this existed have no activation block
// and keep working exactly as before.

export const ACTIVATION_STATUSES = ['Awaiting Documents', 'Under Review', 'More Info Needed', 'Approved', 'Rejected'];
export const DOCUMENT_KINDS = { invoice: 'Purchase invoice', product: 'Product photo', serial: 'Serial number / IMEI label', other: 'Other document' };
export const REFUND_STATUSES = ['Not needed', 'To decide', 'Processing', 'Refunded', 'Not refunded'];
export const AGE_BANDS = { under2: 'Less than 2 years', from2to5: '2 to 5 years', over5: 'More than 5 years' };
export const CONDITIONS = ['Working well', 'Needs minor repair', 'Not working'];
export const MAX_DOCUMENTS = 12;

const documentSchema = new mongoose.Schema({
  kind: { type: String, enum: Object.keys(DOCUMENT_KINDS), required: true },
  fileId: { type: mongoose.Schema.Types.ObjectId, required: true },
  name: String,
  mimeType: String,
  size: Number,
  uploadedAt: Date,
  // 'appliance' = copied from the customer's saved appliance at checkout.
  source: { type: String, enum: ['customer', 'appliance'], default: 'customer' },
}, { _id: false });

const historySchema = new mongoose.Schema({
  at: { type: Date, default: Date.now },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  byRole: { type: String, enum: ['customer', 'admin', 'system'], default: 'system' },
  action: String,
  note: String,
}, { _id: false });

export const activationSchema = new mongoose.Schema({
  required: { type: Boolean, default: false },
  status: { type: String, enum: ACTIVATION_STATUSES, default: 'Awaiting Documents', index: true },
  serialNumber: { type: String, default: '' },
  documents: { type: [documentSchema], default: [] },
  submittedAt: Date,
  decidedAt: Date,
  decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  // What the admin told the customer (more information needed, or why rejected).
  customerNote: { type: String, default: '' },
  certificateNumber: { type: String, default: '' },
  refund: {
    status: { type: String, enum: REFUND_STATUSES, default: 'Not needed' },
    amount: Number,
    reference: String,
    note: String,
    decidedAt: Date,
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  history: { type: [historySchema], default: [] },
}, { _id: false });

/** Contact and service address confirmed at checkout. */
export const contactSchema = new mongoose.Schema({ name: String, phone: String, email: String }, { _id: false });
export const addressSchema = new mongoose.Schema({ line: String, city: String, state: String, pincode: String }, { _id: false });

// Private customer files live in GridFS, never in the public uploads folder.
const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'protectionDocuments' });
const applianceBucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'applianceDocuments' });
const SUPPORTED = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

const cleanName = (name) => [...String(name || '')].map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 || c === '/' || c === '\\' ? '_' : c)).join('').slice(0, 180) || 'Document';

/** Checks the bytes really are the PDF or image they claim to be. */
export async function checkFile(file, kind) {
  if (!file || !SUPPORTED.has(file.mimetype)) throw new ApiError(400, 'Choose a PDF, JPG, PNG or WebP file up to 10 MB');
  if (!DOCUMENT_KINDS[kind]) throw new ApiError(400, 'Choose what this file shows');
  if ((kind === 'product' || kind === 'serial') && file.mimetype === 'application/pdf') throw new ApiError(400, 'Product and serial number photos must be images');
  if (file.mimetype === 'application/pdf') {
    if (!file.buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new ApiError(400, 'Invalid PDF file');
    return;
  }
  try {
    const image = sharp(file.buffer, { limitInputPixels: 40000000 });
    const metadata = await image.metadata();
    const format = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' }[file.mimetype];
    if (metadata.format !== format) throw new Error('MIME mismatch');
    await image.stats();
  } catch { throw new ApiError(400, 'This image cannot be read. Choose a valid JPG, PNG or WebP.'); }
}

export async function storeFile({ buffer, name, mimeType, metadata }) {
  const stream = bucket().openUploadStream(cleanName(name), { metadata, contentType: mimeType });
  const finished = once(stream, 'finish');
  stream.end(buffer);
  await finished;
  return stream.id;
}

export async function deleteFile(fileId) {
  await bucket().delete(fileId).catch((e) => { if (!/File not found/i.test(e.message)) throw e; });
}

export async function streamFile(res, doc) {
  const store = bucket();
  if (!(await store.find({ _id: doc.fileId }).hasNext())) throw new ApiError(404, 'Document not found');
  res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'", 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(doc.name || 'document')}` });
  res.type(doc.mimeType);
  const download = store.openDownloadStream(doc.fileId);
  download.on('error', () => res.destroy());
  res.on('close', () => download.destroy());
  download.pipe(res);
}

/**
 * Copies the product and serial-label photos the customer already saved on the
 * appliance, so they are kept with the purchase even if the appliance changes.
 */
export async function copyApplianceDocuments(appliance, { purchaseId, user, kinds = ['photo', 'serial'] }) {
  const wanted = (appliance.documents || []).filter((d) => kinds.includes(d.kind)).slice(-6);
  const copied = [];
  for (const doc of wanted) {
    const chunks = [];
    let size = 0;
    try {
      for await (const chunk of applianceBucket().openDownloadStream(doc.fileId)) {
        size += chunk.length;
        if (size > 10 * 1024 * 1024) throw new Error('too large');
        chunks.push(chunk);
      }
    } catch { continue; }
    const fileId = await storeFile({ buffer: Buffer.concat(chunks), name: doc.name, mimeType: doc.mimeType, metadata: { user, purchase: purchaseId } });
    copied.push({ kind: doc.kind === 'photo' ? 'product' : doc.kind, fileId, name: doc.name, mimeType: doc.mimeType, size, uploadedAt: new Date(), source: 'appliance' });
  }
  return copied;
}

export const ageBandFor = (purchaseDate, now = new Date()) => {
  if (!purchaseDate) return null;
  const months = (now.getFullYear() - purchaseDate.getFullYear()) * 12 + now.getMonth() - purchaseDate.getMonth();
  return months < 24 ? 'under2' : months < 60 ? 'from2to5' : 'over5';
};

/** Price of one unit of an AMC plan for an appliance of this age. */
export function amcUnitPrice(plan, band) {
  const price = plan.agePrices?.[band];
  return price == null ? plan.price : price;
}

/**
 * What the customer still has to provide before NCC can check the purchase.
 * NCC Shield: invoice, product photo, serial/IMEI photo and the number.
 * AMC: product photo and serial number (label photo when the plan asks).
 */
export function missingForReview(kind, purchase, { hasCheckoutInvoice = false } = {}) {
  const docs = purchase.activation?.documents || [];
  const has = (k) => docs.some((d) => d.kind === k);
  const missing = [];
  if (kind !== 'amc' && !has('invoice') && !hasCheckoutInvoice) missing.push('the original purchase invoice');
  if (!has('product')) missing.push('a clear photo of the product');
  const needsSerialPhoto = kind !== 'amc' || purchase.planSnapshot?.requiresSerialPhoto;
  if (needsSerialPhoto && !has('serial')) missing.push(kind === 'amc' ? 'a photo of the serial number label' : 'a photo of the serial number label or IMEI');
  if (!String(purchase.activation?.serialNumber || '').trim()) missing.push(kind === 'amc' ? 'the serial number' : 'the serial number or IMEI');
  return missing;
}

/** The single customer-facing state of a purchase. */
export function protectionState(kind, purchase, now = new Date()) {
  const isAmc = kind === 'amc';
  if (!purchase.paid) return 'Payment pending';
  if (isAmc && !purchase.plan) return 'Plan unavailable';
  // AMC from the AMC journey (modules/amc): the cover starts at the first-visit check.
  if (isAmc && purchase.inspection?.required) {
    if (purchase.inspection.status === 'Failed' || purchase.status === 'Cancelled') return 'Not accepted';
    if (purchase.inspection.status !== 'Passed') return 'First visit pending';
  }
  const activation = purchase.activation;
  if (activation?.required) {
    if (activation.status === 'Rejected') return 'Verification rejected';
    if (activation.status === 'Awaiting Documents') return 'Verification needed';
    if (activation.status === 'More Info Needed') return 'More information needed';
    if (activation.status === 'Under Review') return 'Under review';
  } else if (!isAmc && purchase.verificationStatus === 'Rejected') return 'Verification rejected';
  const expiry = isAmc ? purchase.expiryDate : purchase.validTill;
  const remaining = isAmc ? purchase.visitsRemaining : purchase.claimsRemaining;
  if (!expiry || new Date(expiry) <= now || purchase.status === 'Expired') return 'Expired';
  if (remaining <= 0) return 'Allowance used';
  if (!isAmc && purchase.validFrom && new Date(purchase.validFrom) > now) return 'Starts after brand warranty';
  return 'Active';
}

export const PROTECTION_LABEL = { amc: 'AMC plan', 'extended-warranty': 'NCC Shield' };

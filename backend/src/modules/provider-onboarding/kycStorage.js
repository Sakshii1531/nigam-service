import { randomUUID, randomBytes, createHash, createCipheriv, createDecipheriv } from 'node:crypto';
import { mkdir, writeFile, readFile, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { v2 as cloudinary } from 'cloudinary';
import { env, isCloudinaryConfigured, isProd } from '../../config/env.js';
import { ApiError } from '../../middleware/errorHandler.js';
const directory = process.env.PROVIDER_KYC_DIR || fileURLToPath(new URL('../../../.private-kyc/', import.meta.url));
const key = () => createHash('sha256').update(process.env.PROVIDER_KYC_KEY || env.jwt.accessSecret).digest();
const decodeCloud = ref => JSON.parse(Buffer.from(ref.slice(10), 'base64url').toString());
// The browser's file type is only a claim; check the first bytes so a damaged or renamed file is refused politely.
const looksLike = {
  'application/pdf': b => b.subarray(0, 5).toString('latin1') === '%PDF-',
  'image/jpeg': b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': b => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': b => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};
export async function storePrivateKyc(file, { label = 'Aadhaar', folder = 'provider-kyc' } = {}) {
  if (!file || !looksLike[file.mimetype] || file.size > 5 * 1024 * 1024) throw new ApiError(400, `Upload ${label} as a JPG, PNG, WebP or PDF up to 5 MB`);
  if (!file.buffer || !looksLike[file.mimetype](file.buffer)) throw new ApiError(400, `This file is damaged or is not a real ${file.mimetype === 'application/pdf' ? 'PDF' : 'picture'}. Please upload ${label} again.`);
  if (isCloudinaryConfigured) {
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream({ resource_type: 'auto', type: 'authenticated', folder: `${env.cloudinary.uploadFolder}/${folder}`, public_id: randomUUID() }, (error, value) => error ? reject(error) : resolve(value));
      stream.end(file.buffer);
    }).catch(error => {
      // Cloudinary refusing the file (4xx) is the partner's file, not a server fault.
      if (error?.http_code >= 400 && error.http_code < 500) throw new ApiError(400, `This file could not be read. Please upload ${label} again as a JPG, PNG, WebP or PDF.`);
      throw error;
    });
    return `kyc-cloud:${Buffer.from(JSON.stringify({ publicId: result.public_id, format: result.format || '', resourceType: result.resource_type })).toString('base64url')}`;
  }
  if (isProd) throw new ApiError(503, 'Private document storage is not configured');
  await mkdir(directory, { recursive: true });
  const id = randomUUID(), iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify({ type: file.mimetype, data: file.buffer.toString('base64') })), cipher.final()]);
  await writeFile(path.join(directory, id), Buffer.concat([iv, cipher.getAuthTag(), encrypted]), { mode: 0o600 });
  return `kyc-local:${id}`;
}
export async function privateKycLink(ref) {
  if (ref?.startsWith('kyc-cloud:')) {
    const value = decodeCloud(ref);
    return { contentType: ({ pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' })[value.format], url: cloudinary.utils.private_download_url(value.publicId, value.format, { resource_type: value.resourceType, type: 'authenticated', expires_at: Math.floor(Date.now() / 1000) + 60, attachment: false }) };
  }
  if (ref?.startsWith('kyc-local:') && /^[a-f\d-]{36}$/.test(ref.slice(10))) {
    const file = await readFile(path.join(directory, ref.slice(10))), cipher = createDecipheriv('aes-256-gcm', key(), file.subarray(0, 12));
    cipher.setAuthTag(file.subarray(12, 28));
    const value = JSON.parse(Buffer.concat([cipher.update(file.subarray(28)), cipher.final()]).toString());
    return { contentType: value.type, url: `data:${value.type};base64,${value.data}` };
  }
  // Old applications used public URLs. They remain reviewable but new uploads
  // always use the private path above.
  if (ref?.startsWith('https://') || ref?.startsWith('/uploads/')) return { url: ref };
  throw new ApiError(404, 'Document not found');
}
export async function removePrivateKyc(ref) {
  if (ref?.startsWith('kyc-local:') && /^[a-f\d-]{36}$/.test(ref.slice(10))) await unlink(path.join(directory, ref.slice(10))).catch(() => {});
  if (ref?.startsWith('kyc-cloud:')) { const value = decodeCloud(ref); await cloudinary.uploader.destroy(value.publicId, { type: 'authenticated', resource_type: value.resourceType }); }
}

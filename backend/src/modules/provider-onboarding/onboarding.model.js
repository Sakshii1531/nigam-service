import mongoose from 'mongoose';
import { applyStandardPlugins } from '../shared/plugins.js';
const O = mongoose.Schema.Types.ObjectId;
const event = new mongoose.Schema({ action: String, actor: { type: O, ref: 'User' }, actorRole: String, actorName: String, at: { type: Date, default: Date.now }, message: String }, { _id: false });

// Every document has its own status. Uploading a file only ever makes it
// 'Submitted'; only an officer's recorded check makes it 'Verified'.
export const DOCUMENT_STATUSES = ['Not Submitted', 'Submitted', 'Under Review', 'Verified', 'Rejected', 'Re-upload Required', 'Not Applicable'];
const file = new mongoose.Schema({ side: String, ref: String, contentType: String, uploadedAt: { type: Date, default: Date.now } }, { _id: false });
const docEvent = new mongoose.Schema({ status: String, note: String, by: { type: O, ref: 'User' }, byName: String, byRole: String, at: { type: Date, default: Date.now } }, { _id: false });
const documentSchema = new mongoose.Schema({
  status: { type: String, enum: DOCUMENT_STATUSES, default: 'Not Submitted' },
  files: [file],
  // What the applicant typed, and what the officer read off the document.
  details: {
    number: String, // PAN / licence number. Aadhaar keeps only its last four digits.
    aadhaarLast4: String,
    holderName: String,
    dob: Date,
    vehicleClass: String,
    issueDate: Date,
    expiryDate: Date,
    issuingAuthority: String,
    proofType: String, // e.g. "Electricity bill", "Cancelled cheque"
  },
  nameMatch: { type: String, enum: ['Match', 'Mismatch', 'Not checked'], default: 'Not checked' },
  dobMatch: { type: String, enum: ['Match', 'Mismatch', 'Not checked'], default: 'Not checked' },
  authenticity: { type: String, enum: ['Genuine', 'Suspicious', 'Not checked'], default: 'Not checked' },
  source: String, // how it was verified, e.g. "UIDAI Secure QR (Aadhaar QR Scanner app)"
  verifiedAt: Date,
  verifiedBy: { type: O, ref: 'User' },
  verifiedByName: String,
  remarks: String, // internal, never shown to the applicant
  partnerMessage: String, // what the applicant is told to fix
  history: [docEvent],
}, { _id: false });

// `auto`: set by the system from verified documents (see syncAutoChecks), not by an officer.
const checkSchema = new mongoose.Schema({ status: { type: String, enum: ['Pending', 'Verified', 'Rejected'], default: 'Pending' }, note: String, by: { type: O, ref: 'User' }, byName: String, at: Date, auto: Boolean }, { _id: false });
const address = new mongoose.Schema({ house: String, street: String, village: String, district: String, city: String, state: String, pincode: String, landmark: String }, { _id: false });

const schema = new mongoose.Schema({
  serviceProvider: { type: O, ref: 'ServiceProvider', required: true, unique: true },
  // DRAFT: registration started but not submitted. ASM_REVIEW / INTERVIEW_SCHEDULED:
  // pending verification. CHANGES_REQUESTED: correction required.
  // SUPER_ADMIN_REVIEW: verified by the area manager, waiting for final approval.
  state: { type: String, enum: ['DRAFT', 'ASM_REVIEW', 'INTERVIEW_SCHEDULED', 'CHANGES_REQUESTED', 'ASM_REJECTED', 'SUPER_ADMIN_REVIEW', 'SUPER_ADMIN_REJECTED', 'APPROVED'], default: 'ASM_REVIEW', index: true },
  applicationId: { type: String, unique: true, sparse: true },
  step: { type: Number, default: 1 }, // furthest step the applicant has saved
  submittedAt: Date,
  revision: { type: Number, default: 0 },
  requestedCategories: [{ type: O, ref: 'Category' }],
  approvedCategories: [{ type: O, ref: 'Category' }],
  profile: {
    // When the partner first saved their own name and details (step 1).
    detailsGivenAt: Date,
    fatherName: String,
    dob: Date,
    gender: { type: String, enum: ['Male', 'Female', 'Other', 'Prefer not to say'] },
    mobileVerifiedAt: Date,
    emailVerifiedAt: Date,
    currentAddress: address,
    // Lives in a city NCC does not serve yet and asked to be told when it starts.
    waitingForCity: { city: String, state: String, at: Date },
    permanentAddress: address,
    sameAsCurrent: Boolean,
    experienceYears: Number,
    previousCompany: String,
    qualification: String,
    certifications: String,
    productSkills: [String],
    brands: [String],
    languages: [String],
    // Doorstep partners ride to customers, so a driving licence is checked.
    fieldRole: { type: Boolean, default: true },
    bank: {
      holderName: String,
      bankName: String,
      ifsc: String,
      accountLast4: String,
      accountEncrypted: { type: String, select: false },
      accountHash: { type: String, index: true },
    },
    emergencyContact: { name: String, relation: String, phone: String },
    references: [{ name: String, phone: String, relation: String, _id: false }],
    consents: { agreement: Date, terms: Date, privacy: Date, declaration: Date, version: String },
  },
  documents: {
    selfie: { type: documentSchema, default: () => ({}) },
    aadhaar: { type: documentSchema, default: () => ({}) },
    pan: { type: documentSchema, default: () => ({}) },
    drivingLicence: { type: documentSchema, default: () => ({}) },
    addressProof: { type: documentSchema, default: () => ({}) },
    bankProof: { type: documentSchema, default: () => ({}) },
    qualification: { type: documentSchema, default: () => ({}) },
  },
  checks: {
    personal: { type: checkSchema, default: () => ({}) },
    address: { type: checkSchema, default: () => ({}) },
  },
  // Getting registered partners through E-KYC: requests sent, who is helping
  // them, and every follow-up call.
  ekyc: {
    requestCount: { type: Number, default: 0 },
    lastRequestAt: Date,
    requests: [{ at: { type: Date, default: Date.now }, channel: { type: String, enum: ['auto', 'manual'] }, by: { type: O, ref: 'User' }, byName: String, message: String, _id: false }],
    assignedTo: { type: O, ref: 'User', index: true },
    assignedName: String,
    assignedAt: Date,
    followUps: [{ at: { type: Date, default: Date.now }, by: { type: O, ref: 'User' }, byName: String, outcome: String, note: String, nextAt: Date, _id: false }],
    nextFollowUpAt: { type: Date, index: true },
    needsCall: { type: Boolean, default: false },
  },
  panNumber: { type: String, index: true },
  licenceNumber: { type: String, index: true },
  interviewAt: Date,
  interviewNotes: String,
  interviewActor: { type: O, ref: 'User' },
  interviewExceptionReason: String,
  recommendedBy: { type: O, ref: 'User' },
  recommendedAt: Date,
  finalActor: { type: O, ref: 'User' },
  finalAt: Date,
  decisionReason: String,
  rejectedAt: Date,
  categoryDecisions: [{ category: { type: O, ref: 'Category' }, approved: Boolean, reason: String, _id: false }],
  skillsReviewedBy: { type: O, ref: 'User' },
  skillsReviewedAt: Date,
  documentReview: { aadhar: { type: String, enum: ['Pending', 'Verified', 'Rejected'], default: 'Pending' }, background: { type: String, enum: ['Pending', 'Verified', 'Rejected'], default: 'Pending' } },
  qualifyingOrder: { type: O, ref: 'ProviderKitOrder' },
  receiptVerifiedAt: Date,
  events: [event],
}, { timestamps: true, optimisticConcurrency: true });
applyStandardPlugins(schema);
export const ProviderOnboarding = mongoose.models.ProviderOnboarding || mongoose.model('ProviderOnboarding', schema);

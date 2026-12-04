// Steps 1–5 of the partner application for a signed-in applicant. Each step
// saves on its own, so the applicant can stop and continue later.
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, LoaderCircle, Plus, Save, Send, ShieldCheck, Trash2 } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import { Field, Section, Stepper, SelfieCapture, DocumentCard, TagInput, Toggle, DocStatus, input, primary, ghost, yellow, GENDERS, LANGUAGES, ADDRESS_PROOFS, VEHICLE_CLASSES, QUALIFICATIONS } from './parts';

const BASE = '/service-provider/application';
const day = v => (v ? new Date(v).toISOString().slice(0, 10) : '');
const emptyAddress = { house: '', street: '', village: '', district: '', city: '', state: '', pincode: '', landmark: '' };
const HINTS = {
  selfie: 'A live photo of your face. NCC compares it with your ID.',
  addressProof: 'A recent bill, rent agreement or other proof showing your current address.',
  aadhaar: 'Upload the masked Aadhaar (only the last 4 digits visible), front and back. Download it from the UIDAI website or mAadhaar app.',
  pan: 'A clear photo or PDF of your PAN card.',
  drivingLicence: 'Front and back of your driving licence.',
  bankProof: 'A cancelled cheque or the first page of your passbook showing your name, account number and IFSC.',
  qualification: 'Optional: your ITI, diploma or other certificate.',
};

function formFrom(data) {
  const a = data.application, p = a.profile || {}, dl = a.documents.drivingLicence.details || {};
  return {
    1: { name: data.provider.name || '', fatherName: p.fatherName || '', dob: day(p.dob), gender: p.gender || '' },
    2: { currentAddress: { ...emptyAddress, ...(p.currentAddress || {}) }, sameAsCurrent: p.sameAsCurrent ?? true, permanentAddress: { ...emptyAddress, ...(p.permanentAddress || {}) }, cityId: data.provider.cityId || '', addressProofType: a.documents.addressProof.details?.proofType || '' },
    3: { aadhaarLast4: a.documents.aadhaar.details?.aadhaarLast4 || '', panNumber: a.panNumber || '', fieldRole: p.fieldRole !== false, licence: { number: a.licenceNumber || '', vehicleClass: dl.vehicleClass || '', issueDate: day(dl.issueDate), expiryDate: day(dl.expiryDate), issuingAuthority: dl.issuingAuthority || '' } },
    4: {
      experienceYears: p.experienceYears ?? '', previousCompany: p.previousCompany || '', qualification: p.qualification || '', certifications: p.certifications || '',
      categories: a.requestedCategories.map(c => c.id), productSkills: p.productSkills || [], brands: p.brands || [], languages: p.languages || [],
      bank: { holderName: p.bank?.holderName || '', bankName: p.bank?.bankName || '', ifsc: p.bank?.ifsc || '', accountNumber: '', confirm: '' },
      emergencyContact: { name: p.emergencyContact?.name || '', relation: p.emergencyContact?.relation || '', phone: p.emergencyContact?.phone || '' },
      references: p.references?.length ? p.references.map(r => ({ name: r.name || '', phone: r.phone || '', relation: r.relation || '' })) : [{ name: '', phone: '', relation: '' }],
    },
    5: { consents: { agreement: Boolean(p.consents?.agreement), terms: Boolean(p.consents?.terms), privacy: Boolean(p.consents?.privacy), declaration: Boolean(p.consents?.declaration) } },
  };
}

function AddressFields({ value, onChange, prefix }) {
  const set = (k, v) => onChange({ ...value, [k]: v });
  const fields = [['house', 'House / flat number', true], ['street', 'Street / locality', true], ['village', 'Village / town', false], ['district', 'District', true], ['city', 'City', true], ['state', 'State', true], ['pincode', 'PIN code', true], ['landmark', 'Landmark', false]];
  return <div className="grid gap-3 sm:grid-cols-2">{fields.map(([k, label, req]) => <Field key={k} label={label} required={req}><input className={input} name={`${prefix}-${k}`} value={value[k]} inputMode={k === 'pincode' ? 'numeric' : undefined} maxLength={k === 'pincode' ? 6 : 150} onChange={e => set(k, k === 'pincode' ? e.target.value.replace(/\D/g, '') : e.target.value)} /></Field>)}</div>;
}

function ContactVerify({ channel, provider, verified, onVerified, base, optional }) {
  const [sent, setSent] = useState(false), [code, setCode] = useState(''), [email, setEmail] = useState(provider.email || ''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  if (channel === 'email' && optional && !provider.email && !verified) return <EmailLater provider={provider} base={base} onVerified={onVerified} />;
  if (verified) return <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700"><CheckCircle2 size={14} />{channel === 'mobile' ? provider.phone : provider.email} · verified by OTP</p>;
  async function send() { setBusy(true); setError(''); try { await apiRequest(`${base}/contact/send`, { method: 'POST', auth: true, body: { channel, ...(channel === 'email' ? { value: email } : {}) } }); setSent(true); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  async function check() { setBusy(true); setError(''); try { onVerified(await apiRequest(`${base}/contact/verify`, { method: 'POST', auth: true, body: { channel, code, ...(channel === 'email' ? { value: email } : {}) } })); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  return <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
    <p className="text-xs font-semibold text-amber-900">{channel === 'mobile' ? `Verify your mobile number ${provider.phone}` : 'Verify your email address'}</p>
    <div className="flex flex-wrap gap-2">
      {channel === 'email' && <input className={`${input} sm:max-w-xs`} type="email" aria-label="Email address" value={email} onChange={e => setEmail(e.target.value)} />}
      <button type="button" className={ghost} disabled={busy} onClick={send}>{sent ? 'Resend code' : 'Send code'}</button>
      {sent && <><input className={`${input} w-32`} inputMode="numeric" aria-label={`${channel} code`} placeholder="6-digit code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} /><button type="button" className={primary} disabled={busy || code.length < 4} onClick={check}>Verify</button></>}
    </div>
    {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
  </div>;
}

const CONSENTS = [
  ['agreement', 'Partner Agreement', 'I agree to work as an independent NCC service partner: to follow NCC service standards, pricing and safety rules, to treat customers and their homes with respect, and to accept that NCC may suspend my account for misconduct, fraud or repeated complaints.'],
  ['terms', 'Terms & Conditions', 'I accept the NCC Partner Terms & Conditions, including how jobs are offered, how payouts and deductions work, and that my account can be used only by me.'],
  ['privacy', 'Privacy & data consent', 'I allow NCC to collect, store and check my personal, identity, address, bank and skill details, including verifying my Aadhaar through UIDAI Secure QR, Offline e-KYC or DigiLocker, my PAN, driving licence and bank account, only to onboard and pay me as a partner. NCC will not store my full Aadhaar number.'],
  ['declaration', 'Applicant declaration', 'I declare that everything I have entered and uploaded is true and belongs to me. I understand that false information or forged documents will lead to rejection and may be reported.'],
];

/** Email is optional: a partner without one can add and verify it here, or skip it. */
function EmailLater(props) {
  const [open, setOpen] = useState(false);
  if (!open) return <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">No email added (optional). <button type="button" className="font-bold text-[#0D47A1]" onClick={() => setOpen(true)}>Add an email</button></div>;
  return <ContactVerify channel="email" provider={{ ...props.provider, email: '' }} verified={false} onVerified={props.onVerified} base={props.base} />;
}

export default function ApplicationWizard({ data, onChange, base = BASE, assisted = false }) {
  const a = data.application;
  const correction = a.state === 'CHANGES_REQUESTED';
  const firstProblem = useMemo(() => {
    const doc = Object.values(a.documents).find(d => ['Rejected', 'Re-upload Required'].includes(d.status));
    const steps = { selfie: 1, addressProof: 2, aadhaar: 3, pan: 3, drivingLicence: 3, bankProof: 4, qualification: 4 };
    return doc ? steps[doc.key] : correction ? 1 : Math.min(Math.max(a.step || 1, 1), 5);
  }, [a, correction]);
  const [step, setStep] = useState(firstProblem);
  const [form, setForm] = useState(() => formFrom(data));
  const [cities, setCities] = useState(null), [categories, setCategories] = useState([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [saved, setSaved] = useState(''), [aadhaarConsent, setAadhaarConsent] = useState(Boolean(a.documents.aadhaar.details?.aadhaarLast4));
  useEffect(() => {
    apiRequest('/super-admin/cities/public').then(list => setCities(Array.isArray(list) ? list : [])).catch(() => setCities([]));
    apiRequest('/catalog/categories').then(list => setCategories(Array.isArray(list) ? list : [])).catch(() => {});
  }, []);
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'smooth' }); setError(''); setSaved(''); }, [step]);
  const f = form[step];
  const set = (patch) => setForm(prev => ({ ...prev, [step]: { ...prev[step], ...patch } }));
  const docs = a.documents;
  const upload = async (key, body) => onChange(await apiRequest(`${base}/documents/${key}`, { method: 'POST', auth: true, body }));
  const missingFor = n => data.missing.filter(m => m.step === n);
  const done = [1, 2, 3, 4, 5].filter(n => n < (a.step || 1) && !missingFor(n).length);

  function payload() {
    if (step === 2) return { ...f, permanentAddress: f.sameAsCurrent ? undefined : f.permanentAddress };
    if (step === 3) return { aadhaarLast4: f.aadhaarLast4, panNumber: f.panNumber, fieldRole: f.fieldRole, ...(f.fieldRole ? { licence: { ...f.licence, issueDate: f.licence.issueDate || null, expiryDate: f.licence.expiryDate || null } } : {}) };
    if (step === 4) {
      if (f.bank.accountNumber !== f.bank.confirm) throw new Error('The two account numbers do not match');
      const { confirm: _confirm, ...bank } = f.bank;
      return { ...f, experienceYears: Number(f.experienceYears || 0), bank, references: f.references.filter(r => r.name || r.phone) };
    }
    return f;
  }
  async function save(next) {
    setBusy(true); setError(''); setSaved('');
    try {
      if (step === 3 && !aadhaarConsent) throw new Error('Give your consent for Aadhaar verification');
      const result = await apiRequest(`${base}/steps/${step}`, { method: 'PATCH', auth: true, body: payload() });
      onChange(result);
      if (step === 4) setForm(prev => ({ ...prev, 4: { ...prev[4], bank: { ...prev[4].bank, accountNumber: '', confirm: '' } } }));
      if (next) setStep(Math.min(step + 1, 5)); else setSaved('Saved. You can sign in any time to continue from here.');
      return true;
    } catch (e) { setError(e.message); return false; } finally { setBusy(false); }
  }
  async function submit() {
    setBusy(true); setError('');
    try { onChange(await apiRequest(`${base}/submit`, { method: 'POST', auth: true })); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  return <div className="space-y-5">
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#0D47A1]">{assisted ? `E-KYC for ${data.provider.name}` : 'E-KYC'}</p><p className="mt-1 text-xs text-slate-500">Application ID <strong className="text-slate-800">{a.applicationId}</strong></p></div><DocStatus status={a.stateLabel === 'Correction required' ? 'Re-upload Required' : 'Submitted'} /></div>
      <Stepper current={step} done={done} />
    </div>
    {correction && <div className="flex gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"><AlertTriangle className="mt-0.5 shrink-0" size={18} /><div><p className="font-bold">NCC asked you to correct your application</p>{a.decisionReason && <p className="mt-1 leading-6">{a.decisionReason}</p>}<p className="mt-1 text-xs">Make the changes, upload any document marked “Re-upload Required”, then submit again from step 5.</p></div></div>}

    {step === 1 && <>
      <Section title="Basic information" description="Use your name exactly as it appears on your Aadhaar and PAN.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name" required><input className={input} value={f.name} onChange={e => set({ name: e.target.value })} /></Field>
          <Field label="Father's name" required><input className={input} value={f.fatherName} onChange={e => set({ fatherName: e.target.value })} /></Field>
          <Field label="Date of birth" required><input className={input} type="date" max={day(Date.now())} value={f.dob} onChange={e => set({ dob: e.target.value })} /></Field>
          <Field label="Gender" required><select className={input} value={f.gender} onChange={e => set({ gender: e.target.value })}><option value="">Select</option>{GENDERS.map(g => <option key={g}>{g}</option>)}</select></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <ContactVerify channel="mobile" provider={data.provider} verified={Boolean(a.profile.mobileVerifiedAt)} onVerified={onChange} base={base} />
          <ContactVerify channel="email" provider={data.provider} verified={Boolean(a.profile.emailVerifiedAt)} onVerified={onChange} base={base} optional />
        </div>
      </Section>
      {['Not Submitted', 'Re-upload Required', 'Rejected'].includes(docs.selfie.status) && <Section title="Live selfie" description={docs.selfie.partnerMessage || 'Take a clear photo of your face with the front camera.'}><SelfieCapture value={null} onChange={async file => { const body = new FormData(); body.append('photo', file); try { await upload('selfie', body); } catch (e) { setError(e.message); } }} /></Section>}
      <DocumentCard doc={docs.selfie} hint={HINTS.selfie} onUpload={upload} base={`${base}/documents`} />
    </>}

    {step === 2 && <>
      <Section title="Current address" description="Where you live now."><AddressFields prefix="current" value={f.currentAddress} onChange={v => set({ currentAddress: v })} /></Section>
      <Section title="Permanent address">
        <Toggle checked={f.sameAsCurrent} onChange={v => set({ sameAsCurrent: v })}>My permanent address is the same as my current address</Toggle>
        {!f.sameAsCurrent && <AddressFields prefix="permanent" value={f.permanentAddress} onChange={v => set({ permanentAddress: v })} />}
      </Section>
      <Section title="Operating city and address proof" description="Jobs come from the city you choose. Your area manager there reviews your application.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Operating city / territory" required><select className={input} value={f.cityId} onChange={e => set({ cityId: e.target.value })}><option value="">Select a city</option>{(cities || []).map(c => <option key={c.id} value={c.id}>{c.name}{c.state ? `, ${c.state}` : ''}</option>)}</select></Field>
          <Field label="Address proof type" required><select className={input} value={f.addressProofType} onChange={e => set({ addressProofType: e.target.value })}><option value="">Select</option>{ADDRESS_PROOFS.map(t => <option key={t}>{t}</option>)}</select></Field>
        </div>
        {cities && !cities.length && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-900">No service cities have been configured yet, so applications cannot be routed. Please try again later or contact NCC.</p>}
      </Section>
      <DocumentCard doc={docs.addressProof} hint={HINTS.addressProof} onUpload={upload} base={`${base}/documents`} />
    </>}

    {step === 3 && <>
      <Section title="Aadhaar" description="NCC verifies Aadhaar only through official UIDAI methods (Secure QR, Offline e-KYC or DigiLocker). A photo alone does not count as verification, and NCC keeps only the last 4 digits of your number.">
        <Field label="Last 4 digits of your Aadhaar" required hint="Do not enter the full number."><input className={`${input} sm:max-w-[10rem]`} inputMode="numeric" maxLength={4} value={f.aadhaarLast4} onChange={e => set({ aadhaarLast4: e.target.value.replace(/\D/g, '').slice(0, 4) })} /></Field>
        <Toggle checked={aadhaarConsent} onChange={setAadhaarConsent}>I consent to NCC verifying my Aadhaar using UIDAI Secure QR, Aadhaar Paperless Offline e-KYC or DigiLocker. I may be asked to share the QR, the e-KYC file and its share code, or a DigiLocker document.</Toggle>
      </Section>
      <DocumentCard doc={docs.aadhaar} hint={HINTS.aadhaar} onUpload={upload} base={`${base}/documents`} />
      <Section title="PAN card">
        <Field label="PAN number" required><input className={`${input} uppercase sm:max-w-xs`} maxLength={10} value={f.panNumber} onChange={e => set({ panNumber: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} placeholder="ABCDE1234F" /></Field>
      </Section>
      <DocumentCard doc={docs.pan} hint={HINTS.pan} onUpload={upload} base={`${base}/documents`} />
      <Section title="Driving licence" description="Partners who ride to customers' homes need a valid licence.">
        <div className="grid gap-2 sm:grid-cols-2">
          {[[true, 'I will travel to customers on my own vehicle'], [false, 'I will not drive (for example, I work at a service centre)']].map(([v, label]) => <label key={label} className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-sm ${f.fieldRole === v ? 'border-[#0D47A1] bg-blue-50/60' : 'border-slate-200'}`}><input type="radio" name="fieldRole" className="mt-0.5 accent-[#0D47A1]" checked={f.fieldRole === v} onChange={() => set({ fieldRole: v })} />{label}</label>)}
        </div>
        {f.fieldRole ? <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Licence number" required><input className={`${input} uppercase`} value={f.licence.number} onChange={e => set({ licence: { ...f.licence, number: e.target.value.toUpperCase() } })} /></Field>
          <Field label="Vehicle class" required><select className={input} value={f.licence.vehicleClass} onChange={e => set({ licence: { ...f.licence, vehicleClass: e.target.value } })}><option value="">Select</option>{VEHICLE_CLASSES.map(v => <option key={v}>{v}</option>)}</select></Field>
          <Field label="Issue date"><input className={input} type="date" value={f.licence.issueDate} onChange={e => set({ licence: { ...f.licence, issueDate: e.target.value } })} /></Field>
          <Field label="Valid till (expiry date)" required><input className={input} type="date" value={f.licence.expiryDate} onChange={e => set({ licence: { ...f.licence, expiryDate: e.target.value } })} /></Field>
          <Field label="Issuing authority (RTO)" className="sm:col-span-2"><input className={input} value={f.licence.issuingAuthority} onChange={e => set({ licence: { ...f.licence, issuingAuthority: e.target.value } })} placeholder="e.g. RTO Indore" /></Field>
        </div> : <p className="rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-500">NCC will confirm that a licence is not needed for your work.</p>}
      </Section>
      {(f.fieldRole || docs.drivingLicence.uploaded.length > 0) && <DocumentCard doc={{ ...docs.drivingLicence, required: f.fieldRole }} hint={HINTS.drivingLicence} onUpload={upload} base={`${base}/documents`} />}
    </>}

    {step === 4 && <>
      <Section title="Professional details">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Total work experience (years)" required><input className={input} type="number" min="0" max="60" value={f.experienceYears} onChange={e => set({ experienceYears: e.target.value })} /></Field>
          <Field label="Previous company / service centre"><input className={input} value={f.previousCompany} onChange={e => set({ previousCompany: e.target.value })} /></Field>
          <Field label="Technical qualification" required><select className={input} value={f.qualification} onChange={e => set({ qualification: e.target.value })}><option value="">Select</option>{QUALIFICATIONS.map(q => <option key={q}>{q}</option>)}</select></Field>
          <Field label="ITI / diploma / other certifications"><input className={input} value={f.certifications} onChange={e => set({ certifications: e.target.value })} placeholder="e.g. ITI Refrigeration & AC, 2014" /></Field>
        </div>
        <fieldset><legend className="mb-2 text-xs font-semibold text-slate-700">Service categories <span className="text-red-500">*</span></legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{categories.map(c => { const on = f.categories.includes(c.id); return <label key={c.id} className={`flex cursor-pointer items-center gap-2 rounded-xl border p-2.5 text-sm ${on ? 'border-[#0D47A1] bg-blue-50/60 font-semibold text-[#0D47A1]' : 'border-slate-200 text-slate-700'}`}><input type="checkbox" className="accent-[#0D47A1]" checked={on} onChange={e => set({ categories: e.target.checked ? [...f.categories, c.id] : f.categories.filter(id => id !== c.id) })} />{c.name}</label>; })}</div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Product-wise skills" hint="e.g. Split AC, Inverter AC, Front-load washer"><TagInput value={f.productSkills} onChange={v => set({ productSkills: v })} placeholder="Type and press Enter" /></Field>
          <Field label="Brand experience" hint="Brands you have repaired"><TagInput value={f.brands} onChange={v => set({ brands: v })} suggestions={['LG', 'Samsung', 'Whirlpool', 'Voltas', 'Daikin', 'Godrej', 'IFB', 'Haier', 'Blue Star', 'Panasonic', 'Sony', 'Bosch']} placeholder="Type and press Enter" /></Field>
        </div>
        <fieldset><legend className="mb-2 text-xs font-semibold text-slate-700">Languages known <span className="text-red-500">*</span></legend>
          <div className="flex flex-wrap gap-2">{LANGUAGES.map(l => { const on = f.languages.includes(l); return <button type="button" key={l} aria-pressed={on} onClick={() => set({ languages: on ? f.languages.filter(x => x !== l) : [...f.languages, l] })} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${on ? 'border-[#0D47A1] bg-[#0D47A1] text-white' : 'border-slate-200 bg-white text-slate-600'}`}>{l}</button>; })}</div>
        </fieldset>
      </Section>
      <DocumentCard doc={docs.qualification} hint={HINTS.qualification} onUpload={upload} base={`${base}/documents`} />
      <Section title="Bank details" description="Your payouts go to this account. It must be in your own name.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Account holder name" required><input className={input} value={f.bank.holderName} onChange={e => set({ bank: { ...f.bank, holderName: e.target.value } })} /></Field>
          <Field label="Bank name" required><input className={input} value={f.bank.bankName} onChange={e => set({ bank: { ...f.bank, bankName: e.target.value } })} /></Field>
          <Field label="IFSC code" required><input className={`${input} uppercase`} maxLength={11} value={f.bank.ifsc} onChange={e => set({ bank: { ...f.bank, ifsc: e.target.value.toUpperCase() } })} placeholder="SBIN0001234" /></Field>
          <div />
          <Field label="Account number" required={!a.profile.bank?.accountMasked} hint={a.profile.bank?.accountMasked ? `Saved: ${a.profile.bank.accountMasked}. Leave blank to keep it.` : undefined}><input className={input} inputMode="numeric" autoComplete="off" value={f.bank.accountNumber} onChange={e => set({ bank: { ...f.bank, accountNumber: e.target.value.replace(/\D/g, '') } })} /></Field>
          <Field label="Confirm account number" required={!a.profile.bank?.accountMasked}><input className={input} inputMode="numeric" autoComplete="off" value={f.bank.confirm} onChange={e => set({ bank: { ...f.bank, confirm: e.target.value.replace(/\D/g, '') } })} onPaste={e => e.preventDefault()} /></Field>
        </div>
      </Section>
      <DocumentCard doc={docs.bankProof} hint={HINTS.bankProof} onUpload={upload} base={`${base}/documents`} />
      <Section title="Emergency contact and references">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Emergency contact name" required><input className={input} value={f.emergencyContact.name} onChange={e => set({ emergencyContact: { ...f.emergencyContact, name: e.target.value } })} /></Field>
          <Field label="Relation" required><input className={input} value={f.emergencyContact.relation} onChange={e => set({ emergencyContact: { ...f.emergencyContact, relation: e.target.value } })} /></Field>
          <Field label="Mobile number" required><input className={input} inputMode="numeric" maxLength={10} value={f.emergencyContact.phone} onChange={e => set({ emergencyContact: { ...f.emergencyContact, phone: e.target.value.replace(/\D/g, '') } })} /></Field>
        </div>
        <p className="text-xs font-semibold text-slate-700">References (people who know your work) <span className="text-red-500">*</span></p>
        {f.references.map((r, i) => <div key={i} className="grid items-end gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
          <Field label={`Reference ${i + 1} name`}><input className={input} value={r.name} onChange={e => set({ references: f.references.map((x, j) => j === i ? { ...x, name: e.target.value } : x) })} /></Field>
          <Field label="Mobile number"><input className={input} inputMode="numeric" maxLength={10} value={r.phone} onChange={e => set({ references: f.references.map((x, j) => j === i ? { ...x, phone: e.target.value.replace(/\D/g, '') } : x) })} /></Field>
          <Field label="How they know you"><input className={input} value={r.relation} onChange={e => set({ references: f.references.map((x, j) => j === i ? { ...x, relation: e.target.value } : x) })} placeholder="e.g. Former manager" /></Field>
          {f.references.length > 1 ? <button type="button" className={ghost} aria-label={`Remove reference ${i + 1}`} onClick={() => set({ references: f.references.filter((_, j) => j !== i) })}><Trash2 size={15} /></button> : <span />}
        </div>)}
        {f.references.length < 3 && <button type="button" className={ghost} onClick={() => set({ references: [...f.references, { name: '', phone: '', relation: '' }] })}><Plus size={15} />Add another reference</button>}
      </Section>
    </>}

    {step === 5 && <>
      <Section title="Check before you submit" description="Anything still missing is listed here with its step.">
        {data.missing.some(m => m.step < 5) ? <ul className="space-y-2">{data.missing.filter(m => m.step < 5).map(m => <li key={m.label} className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2 text-sm"><span className="text-amber-900">{m.label}</span><button type="button" className="shrink-0 text-xs font-bold text-[#0D47A1]" onClick={() => setStep(m.step)}>Go to step {m.step}</button></li>)}</ul>
          : <p className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800"><CheckCircle2 size={17} />All details and documents are in.</p>}
        <div className="grid gap-2 sm:grid-cols-2">{Object.values(docs).filter(d => d.required || d.uploaded.length).map(d => <div key={d.key} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs"><span className="font-semibold text-slate-700">{d.label}</span><DocStatus status={d.status} /></div>)}</div>
      </Section>
      <Section title="Agreement and consent" description="Read each one and tick to accept.">
        {CONSENTS.map(([key, title, text]) => <Toggle key={key} checked={f.consents[key]} onChange={v => set({ consents: { ...f.consents, [key]: v } })}><strong className="block text-slate-900">{title}</strong><span className="mt-1 block text-xs leading-5 text-slate-500">{text}</span></Toggle>)}
      </Section>
    </>}

    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
    {saved && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">{saved}</p>}
    <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:rounded-2xl sm:border sm:shadow-sm">
      <button type="button" className={ghost} disabled={step === 1 || busy} onClick={() => setStep(step - 1)}><ArrowLeft size={15} />Back</button>
      <div className="flex flex-wrap gap-2">
        {step < 5 && <button type="button" className={ghost} disabled={busy} onClick={() => save(false)}><Save size={15} />Save &amp; continue later</button>}
        {step < 5 ? <button type="button" className={primary} disabled={busy} onClick={() => save(true)}>{busy ? <LoaderCircle size={16} className="animate-spin" /> : null}Save &amp; next<ArrowRight size={15} /></button>
          : <>
            <button type="button" className={ghost} disabled={busy} onClick={() => save(false)}><ShieldCheck size={15} />Save consent</button>
            <button type="button" className={yellow} disabled={busy || !Object.values(f.consents).every(Boolean)} onClick={async () => { if (await save(false)) await submit(); }}>{busy ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={16} />}{correction ? 'Submit corrections' : assisted ? 'Submit E-KYC for the partner' : 'Submit E-KYC'}</button>
          </>}
      </div>
    </div>
  </div>;
}

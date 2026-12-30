// E-KYC for a signed-in partner, in five short screens:
// 1 Basic profile · 2 Address & location · 3 Identity documents ·
// 4 Professional & bank details · 5 Review & submit.
// Each screen saves on its own, so the partner can stop and continue later.
// NCC onboarding executives use the same screens (assisted E-KYC).
import { useEffect, useMemo, useState } from 'react';
import {
  AirVent, AlertTriangle, BellRing, Rocket, ArrowLeft, BriefcaseBusiness, CalendarDays, Camera, Check, CheckCircle2, ChevronDown, ChevronUp, Droplets, Fan, Flame, House, IdCard,
  Landmark, LoaderCircle, LocateFixed, Mail, MapPin, Microwave, Plus, Refrigerator, ShieldCheck, Trash2, Tv, UserRound, Users, WashingMachine, Wrench,
} from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import { currentCoordinates, reverseGeocodeCoordinates } from '../../lib/googleMaps';
import {
  Field, ProgressHeader, IconInput, DocTiles, SelfieCapture, TagInput, input, primary, ghost, yellow,
  GENDERS, LANGUAGES, ADDRESS_PROOFS, VEHICLE_CLASSES, QUALIFICATIONS, INDIAN_STATES, EXPERIENCE, DocStatus,
} from './parts';

const BASE = '/service-provider/application';
const day = v => (v ? new Date(v).toISOString().slice(0, 10) : '');
const emptyAddress = { house: '', street: '', village: '', district: '', city: '', state: '', pincode: '', landmark: '' };
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const NOT_LISTED = 'not-listed';
const addressReady = ad => Boolean(ad.city.trim() && ad.district.trim() && ad.state && ad.pincode.length === 6);

/** Shown when the partner lives where NCC does not work yet (auto-saved on Step 2 Save). */
function ComingSoon({ address }) {
  const town = address.city.trim();
  return <section role="status" className="space-y-2.5 rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-yellow-50 p-4 text-center shadow-sm">
    <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#FFD200] text-[#0D47A1]"><Rocket size={20} /></span>
    <h3 className="text-base font-extrabold text-slate-900">NCC is coming soon to {town || 'your city'}!</h3>
    <p className="text-xs leading-5 text-slate-600">
      When you tap <strong>Save &amp; Continue</strong>, we&apos;ll automatically save your city and notify you as soon as NCC launches there.
      You can complete your onboarding right now — jobs will unlock once your city goes live.
    </p>
    <p className="text-[11px] text-slate-500">Can you work in an active NCC city instead? Choose it in &ldquo;Working city&rdquo; above.</p>
  </section>;
}

const TITLES = {
  1: ['Basic Information', 'Tell us about yourself'],
  2: ['Address & Working Location', 'Where you live and where you want to work'],
  3: ['Identity Verification', 'Upload clear photos or PDFs'],
  4: ['Professional & Bank Details', 'Your work and where we pay you'],
  5: ['Review Your Details', 'Check everything, then submit'],
};

function formFrom(data) {
  const a = data.application, p = a.profile || {}, dl = a.documents.drivingLicence.details || {};
  // Until the partner saves step 1 their name is a placeholder ("New partner 3210").
  const named = Boolean(p.detailsGivenAt || p.dob);
  return {
    1: { name: named ? data.provider.name || '' : '', fatherName: p.fatherName || '', dob: day(p.dob), gender: p.gender || '' },
    2: {
      currentAddress: { ...emptyAddress, ...(p.currentAddress || {}) },
      sameAsCurrent: p.sameAsCurrent ?? true,
      permanentAddress: { ...emptyAddress, ...(p.permanentAddress || {}) },
      workingSameAsCurrent: false,
      workingAddress: { ...emptyAddress, ...(p.waitingForCity ? { city: p.waitingForCity.city || '', district: p.waitingForCity.district || '', state: p.waitingForCity.state || '', pincode: p.waitingForCity.pincode || '' } : {}) },
      cityId: data.provider.cityId || (p.waitingForCity?.city ? NOT_LISTED : ''),
      addressProofType: a.documents.addressProof.details?.proofType || '',
    },
    3: { aadhaarLast4: a.documents.aadhaar.details?.aadhaarLast4 || '', panNumber: a.panNumber || '', fieldRole: p.fieldRole ?? null, licence: { number: a.licenceNumber || '', vehicleClass: dl.vehicleClass || '', issueDate: day(dl.issueDate), expiryDate: day(dl.expiryDate), issuingAuthority: dl.issuingAuthority || '' } },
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

function Card({ title, hint, children, right }) {
  return <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
    {(title || right) && <div className="flex items-start justify-between gap-2"><div>{title && <h3 className="text-sm font-bold text-slate-900">{title}</h3>}{hint && <p className="mt-0.5 text-xs leading-5 text-slate-500">{hint}</p>}</div>{right}</div>}
    {children}
  </section>;
}

function AddressFields({ value, onChange, prefix }) {
  const set = (k, v) => onChange({ ...value, [k]: v });
  const states = value.state && !INDIAN_STATES.includes(value.state) ? [value.state, ...INDIAN_STATES] : INDIAN_STATES;
  return <div className="space-y-2.5">
    <Field label="House / Flat No. (optional)"><IconInput icon={House} name={`${prefix}-house`} value={value.house} maxLength={150} onChange={e => set('house', e.target.value)} /></Field>
    <Field label="Village / City" required><IconInput icon={MapPin} name={`${prefix}-city`} value={value.city} maxLength={150} onChange={e => set('city', e.target.value)} /></Field>
    <div className="grid grid-cols-2 gap-2.5">
      <Field label="District" required><input className={input} name={`${prefix}-district`} value={value.district} maxLength={100} onChange={e => set('district', e.target.value)} /></Field>
      <Field label="PIN Code" required><input className={input} name={`${prefix}-pincode`} inputMode="numeric" maxLength={6} value={value.pincode} onChange={e => set('pincode', e.target.value.replace(/\D/g, ''))} /></Field>
    </div>
    <Field label="State" required><select className={input} name={`${prefix}-state`} value={value.state} onChange={e => set('state', e.target.value)}><option value="">Select state</option>{states.map(s => <option key={s}>{s}</option>)}</select></Field>
  </div>;
}

/** Email is optional; one that is given is confirmed by OTP. */
function EmailBox({ provider, verified, base, onVerified }) {
  const [email, setEmail] = useState(provider.email || ''), [sent, setSent] = useState(false), [code, setCode] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  if (verified && provider.email) return <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700"><CheckCircle2 size={14} />{provider.email} · verified</p>;
  async function send() { setBusy(true); setError(''); try { await apiRequest(`${base}/contact/send`, { method: 'POST', auth: true, body: { channel: 'email', value: email.trim() }, silentError: true }); setSent(true); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  async function check() { setBusy(true); setError(''); try { onVerified(await apiRequest(`${base}/contact/verify`, { method: 'POST', auth: true, body: { channel: 'email', value: email.trim(), code }, silentError: true })); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  return <div className="space-y-2">
    <div className="flex gap-2">
      <div className="min-w-0 flex-1"><IconInput icon={Mail} type="email" aria-label="Email address (optional)" placeholder="Email Address (optional)" value={email} onChange={e => { setEmail(e.target.value); setSent(false); }} /></div>
      {/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && <button type="button" className={ghost} disabled={busy} onClick={send}>{sent ? 'Resend' : 'Verify'}</button>}
    </div>
    {sent && <div className="flex gap-2"><input className={`${input} w-36`} inputMode="numeric" aria-label="Email code" placeholder="6-digit code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} /><button type="button" className={primary} disabled={busy || code.length < 4} onClick={check}>Confirm</button></div>}
    {sent && !error && <p className="text-[11px] text-slate-500">We sent a code to {email.trim()}.</p>}
    {provider.email && !verified && !sent && <p className="text-[11px] font-semibold text-amber-700">Verify {provider.email} to keep it on your account.</p>}
    {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
  </div>;
}

function categoryIcon(c) {
  const n = `${c.key || ''} ${c.name || ''}`.toLowerCase();
  if (/\bac\b|air ?condition/.test(n)) return AirVent;
  if (/refrig|fridge|freezer/.test(n)) return Refrigerator;
  if (/wash/.test(n)) return WashingMachine;
  if (/\btv\b|televis|\bled\b/.test(n)) return Tv;
  if (/\bro\b|purifier|water/.test(n)) return Droplets;
  if (/geyser|heater/.test(n)) return Flame;
  if (/microwave|oven/.test(n)) return Microwave;
  if (/fan|cooler|chimney/.test(n)) return Fan;
  return Wrench;
}

const CONSENTS = [
  ['agreement', 'Partner Agreement', 'I agree to work as an independent NCC service partner: to follow NCC service standards, pricing and safety rules, to treat customers and their homes with respect, and to accept that NCC may suspend my account for misconduct, fraud or repeated complaints.'],
  ['terms', 'Terms & Conditions', 'I accept the NCC Partner Terms & Conditions, including how jobs are offered, how payouts and deductions work, and that my account can be used only by me.'],
  ['privacy', 'Privacy & Data Consent', 'I allow NCC to collect, store and check my personal, identity, address, bank and skill details, including verifying my Aadhaar through UIDAI Secure QR, Offline e-KYC or DigiLocker, my PAN, driving licence and bank account, only to onboard and pay me as a partner. NCC will not store my full Aadhaar number.'],
  ['declaration', 'Applicant Declaration', 'I declare that everything I have entered and uploaded is true and belongs to me. I understand that false information or forged documents will lead to rejection and may be reported.'],
];

function Consent({ checked, onChange, title, text }) {
  const [open, setOpen] = useState(false);
  return <div className="py-3">
    <div className="flex items-center gap-2.5">
      <input id={`consent-${title}`} type="checkbox" className="h-4 w-4 shrink-0 accent-[#0D47A1] cursor-pointer" checked={checked} onChange={e => onChange(e.target.checked)} />
      <label htmlFor={`consent-${title}`} className="flex-1 cursor-pointer text-sm font-semibold text-[#0D47A1]">{title}</label>
      <button
        type="button"
        className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-[#0D47A1] hover:bg-blue-100 transition-colors cursor-pointer"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Hide' : 'Read'}
        {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </button>
    </div>
    {open && <p className="mt-2 rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs leading-5 text-slate-600">{text}</p>}
  </div>;
}

/** Asks the phone for location, camera and microphone once, so jobs and video checks work later. */
function Permissions() {
  const [state, setState] = useState('');
  async function allow() {
    setState('asking');
    const results = await Promise.allSettled([
      currentCoordinates(),
      navigator.mediaDevices?.getUserMedia({ video: true, audio: true }).then(s => s.getTracks().forEach(t => t.stop())) ?? Promise.reject(new Error('no camera')),
    ]);
    setState(results.every(r => r.status === 'fulfilled') ? 'done' : 'partial');
  }
  return <div className="flex items-center gap-3 rounded-2xl border border-blue-100 bg-blue-50/70 p-3.5">
    <ShieldCheck size={22} className="shrink-0 text-[#0D47A1]" />
    <p className="flex-1 text-xs font-semibold leading-5 text-slate-700">Allow Location, Camera &amp; Microphone for better service{state === 'partial' && <span className="block font-normal text-amber-700">Some permissions were not given. You can allow them later in your phone settings.</span>}</p>
    {state === 'done' ? <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700"><Check size={14} />Allowed</span>
      : <button type="button" className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-[#0D47A1] ring-1 ring-blue-200" disabled={state === 'asking'} onClick={allow}>{state === 'asking' ? 'Asking…' : 'Allow'}</button>}
  </div>;
}

export default function ApplicationWizard({ data, onChange, onSubmitted, base = BASE, assisted = false }) {
  const a = data.application;
  const correction = a.state === 'CHANGES_REQUESTED';
  const firstProblem = useMemo(() => {
    const doc = Object.values(a.documents).find(d => ['Rejected', 'Re-upload Required'].includes(d.status));
    const steps = { selfie: 3, addressProof: 2, aadhaar: 3, pan: 3, drivingLicence: 3, bankProof: 4, qualification: 4 };
    return doc ? steps[doc.key] : correction ? 5 : Math.min(Math.max(a.step || 1, 1), 5);
  }, [a, correction]);
  const [step, setStep] = useState(firstProblem);
  const [form, setForm] = useState(() => formFrom(data));
  const [cities, setCities] = useState(null), [categories, setCategories] = useState([]);
  const [consentItems, setConsentItems] = useState(CONSENTS);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [saved, setSaved] = useState(''), [locating, setLocating] = useState(false), [allCategories, setAllCategories] = useState(false);
  const [aadhaarConsent, setAadhaarConsent] = useState(Boolean(a.documents.aadhaar.details?.aadhaarLast4));
  useEffect(() => {
    apiRequest('/super-admin/cities/public').then(list => setCities(Array.isArray(list) ? list : [])).catch(() => setCities([]));
    apiRequest('/catalog/categories').then(list => setCategories(Array.isArray(list) ? list : [])).catch(() => {});
    apiRequest('/cms/pages/partner-consents', { silentError: true })
      .then(page => {
        const sections = Array.isArray(page?.sections) ? page.sections : [];
        if (sections.length >= 4) {
          setConsentItems(CONSENTS.map(([key, fallbackTitle, fallbackText], idx) => [
            key,
            sections[idx]?.heading || fallbackTitle,
            sections[idx]?.text || fallbackText,
          ]));
        }
      })
      .catch(() => {});
  }, []);
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'smooth' }); setError(''); setSaved(''); }, [step]);
  const f = form[step];
  const set = patch => { setError(''); setForm(prev => ({ ...prev, [step]: { ...prev[step], ...patch } })); };
  const docs = a.documents;
  const docBase = `${base}/documents`;
  const upload = async (key, body) => onChange(await apiRequest(`${docBase}/${key}`, { method: 'POST', auth: true, body, silentError: true }));
  const missingFor = test => data.missing.filter(test);

  // The working city follows the address unless the partner picked one.
  const cityFor = address => (cities || []).find(c => (same(c.name, address.city) || same(c.name, address.district)) && (!address.state || !c.state || same(c.state, address.state)));
  function setCurrentAddress(address) {
    const match = cityFor(address);
    set({ currentAddress: address, ...(match && (!form[2].cityId || form[2].cityId === NOT_LISTED) ? { cityId: match.id } : {}) });
  }
  const [notifying, setNotifying] = useState(false);
  async function notifyMe() {
    const ad = f.currentAddress;
    if (!ad.city.trim() || !ad.district.trim() || !ad.state || ad.pincode.length !== 6) { setError('Fill in your village / city, district, PIN code and state above first'); return; }
    setNotifying(true); setError('');
    try { onChange(await apiRequest(`${base}/city-interest`, { method: 'POST', auth: true, body: { currentAddress: ad }, silentError: true })); } catch (e) { setError(e.message); } finally { setNotifying(false); }
  }
  async function detectLocation() {
    setLocating(true); setError('');
    try {
      const { latitude, longitude } = await currentCoordinates();
      const g = await reverseGeocodeCoordinates(latitude, longitude);
      const state = INDIAN_STATES.find(s => same(s, g.state)) || g.state;
      setCurrentAddress({ ...f.currentAddress, house: g.house || f.currentAddress.house, street: g.area || f.currentAddress.street, city: g.city || f.currentAddress.city, district: g.district || f.currentAddress.district, state: state || f.currentAddress.state, pincode: g.pincode || f.currentAddress.pincode });
    } catch (e) { setError(e.message || 'Could not detect your location. Please type your address.'); } finally { setLocating(false); }
  }

  function payload() {
    if (step === 1) return { ...f, fatherName: f.fatherName.trim() };
    if (step === 2) {
      const { workingSameAsCurrent, workingAddress, ...rest } = f;
      if (f.cityId === NOT_LISTED || !f.cityId) {
        const targetWorking = workingSameAsCurrent ? f.currentAddress : workingAddress;
        if (!addressReady(targetWorking)) throw new Error('Fill in your working village / city, district, state and 6-digit PIN code first.');
        return {
          ...rest,
          cityId: NOT_LISTED,
          workingAddress: targetWorking,
          permanentAddress: f.sameAsCurrent ? undefined : f.permanentAddress,
        };
      }
      return { ...rest, permanentAddress: f.sameAsCurrent ? undefined : f.permanentAddress };
    }
    if (step === 3) {
      if (f.fieldRole === null) throw new Error('Tell us whether you have a valid driving licence');
      return { aadhaarLast4: f.aadhaarLast4, panNumber: f.panNumber, fieldRole: f.fieldRole, ...(f.fieldRole ? { licence: { ...f.licence, issueDate: f.licence.issueDate || null, expiryDate: f.licence.expiryDate || null } } : {}) };
    }
    if (step === 4) {
      if (f.experienceYears === '') throw new Error('Choose your work experience');
      if (f.bank.accountNumber !== f.bank.confirm) throw new Error('The two account numbers do not match');
      const { confirm: _confirm, ...bank } = f.bank;
      return { ...f, experienceYears: Number(f.experienceYears), bank, references: f.references.filter(r => r.name || r.phone) };
    }
    return f;
  }
  async function save(next) {
    setBusy(true); setError(''); setSaved('');
    try {
      if (step === 3 && !aadhaarConsent) throw new Error('Tick the Aadhaar verification consent');
      const result = await apiRequest(`${base}/steps/${step}`, { method: 'PATCH', auth: true, body: payload(), silentError: true });
      onChange(result);
      if (step === 4) setForm(prev => ({ ...prev, 4: { ...prev[4], bank: { ...prev[4].bank, accountNumber: '', confirm: '' } } }));
      if (next) setStep(Math.min(step + 1, 5)); else setSaved('Saved. You can sign in any time to continue from here.');
      return true;
    } catch (e) { setError(e.message); return false; } finally { setBusy(false); }
  }
  async function submit() {
    if (!(await save(false))) return;
    setBusy(true); setError(''); setSaved('');
    try { const result = await apiRequest(`${base}/submit`, { method: 'POST', auth: true, silentError: true }); onChange(result); onSubmitted?.(result); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  const reviewRows = [
    [1, 'Basic Profile', UserRound, m => m.step === 1],
    [2, 'Address & Location', MapPin, m => m.step === 2],
    [3, 'Documents', IdCard, m => m.step === 3],
    [4, 'Professional Details', BriefcaseBusiness, m => m.step === 4 && !/bank/i.test(m.label)],
    [4, 'Bank Details', Landmark, m => m.step === 4 && /bank/i.test(m.label)],
  ];
  const [title, subtitle] = TITLES[step];

  return <div className="space-y-4">
    {assisted && <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#0D47A1]">E-KYC for {data.provider.name} · {a.applicationId}</p>}
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <ProgressHeader step={step} title={title} subtitle={subtitle} />
    </div>
    {correction && <div className="flex gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"><AlertTriangle className="mt-0.5 shrink-0" size={18} /><div><p className="font-bold">NCC asked you to correct your application</p>{a.decisionReason && <p className="mt-1 leading-6">{a.decisionReason}</p>}<p className="mt-1 text-xs">Make the changes, upload any document marked “Re-upload Required”, then submit again on the last screen.</p></div></div>}

    {step === 1 && <Card>
      <Field label="Full Name (as per official ID)" required><IconInput icon={UserRound} autoComplete="name" value={f.name} onChange={e => set({ name: e.target.value })} /></Field>
      <Field label="Father's Name (optional)"><IconInput icon={Users} value={f.fatherName} onChange={e => set({ fatherName: e.target.value })} /></Field>
      <Field label="Date of Birth" required><IconInput icon={CalendarDays} type="date" max={day(Date.now())} value={f.dob} onChange={e => set({ dob: e.target.value })} /></Field>
      <Field label="Gender" required><IconInput icon={Users} as="select" value={f.gender} onChange={e => set({ gender: e.target.value })}><option value="">Select gender</option>{GENDERS.map(g => <option key={g}>{g}</option>)}</IconInput></Field>
      <div className="space-y-1.5"><p className="text-xs font-semibold text-slate-700">Email Address (optional)</p><EmailBox provider={data.provider} verified={Boolean(a.profile.emailVerifiedAt)} base={base} onVerified={onChange} /></div>
      <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700"><CheckCircle2 size={14} />Mobile {data.provider.phone} verified</p>
    </Card>}

    {step === 2 && <>
      <Card>
        <button type="button" onClick={detectLocation} disabled={locating} className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-50 py-3 text-sm font-bold text-[#0D47A1] ring-1 ring-blue-100 transition hover:bg-blue-100 disabled:opacity-60">{locating ? <LoaderCircle size={16} className="animate-spin" /> : <LocateFixed size={16} />}Detect My Location</button>
        <p className="text-xs font-bold text-slate-900">Current Address</p>
        <AddressFields prefix="current" value={f.currentAddress} onChange={setCurrentAddress} />
        <label className="flex cursor-pointer items-start gap-2.5 pt-1 text-sm text-slate-700"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#0D47A1]" checked={f.sameAsCurrent} onChange={e => set({ sameAsCurrent: e.target.checked })} />My permanent address is same as current address</label>
        {!f.sameAsCurrent && <div className="space-y-2 border-t border-slate-100 pt-3"><p className="text-xs font-bold text-slate-900">Permanent Address</p><AddressFields prefix="permanent" value={f.permanentAddress} onChange={v => set({ permanentAddress: v })} /></div>}
      </Card>
      <Card title="Working city" hint="Jobs come from this city. It is filled from your address when NCC serves it.">
        <Field label="Working city" required><IconInput icon={MapPin} as="select" value={f.cityId} onChange={e => set({ cityId: e.target.value })}><option value="">Select a city</option>{(cities || []).map(c => <option key={c.id} value={c.id}>{c.name}{c.state ? `, ${c.state}` : ''}</option>)}<option value={NOT_LISTED}>My city is not in this list</option></IconInput></Field>
        {f.cityId === NOT_LISTED && (
          <div className="space-y-2.5 border-t border-slate-100 pt-3">
            <label className="flex cursor-pointer items-start gap-2.5 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[#0D47A1]"
                checked={Boolean(f.workingSameAsCurrent)}
                onChange={e => set({
                  workingSameAsCurrent: e.target.checked,
                  ...(e.target.checked ? { workingAddress: { ...f.currentAddress } } : {}),
                })}
              />
              My working address is same as current address
            </label>
            {!f.workingSameAsCurrent && (
              <>
                <p className="text-xs font-bold text-slate-900">Working Address</p>
                <AddressFields prefix="working" value={f.workingAddress} onChange={v => set({ workingAddress: v })} />
              </>
            )}
          </div>
        )}
      </Card>
      <Card title="Address proof" hint="A recent bill, rent agreement or other proof of your current address.">
        <Field label="Proof type" required><select className={input} value={f.addressProofType} onChange={e => set({ addressProofType: e.target.value })}><option value="">Select</option>{ADDRESS_PROOFS.map(t => <option key={t}>{t}</option>)}</select></Field>
        <DocTiles doc={docs.addressProof} onUpload={upload} base={docBase} labels={{ front: 'Upload proof' }} />
      </Card>
    </>}

    {step === 3 && <>
      <Card title="Aadhaar Card" hint="Upload the masked Aadhaar (only the last 4 digits visible). NCC keeps only the last 4 digits.">
        <DocTiles doc={docs.aadhaar} onUpload={upload} base={docBase} />
        <Field label="Last 4 digits of Aadhaar" required><input className={`${input} max-w-[9rem] tracking-[0.3em]`} inputMode="numeric" maxLength={4} value={f.aadhaarLast4} onChange={e => set({ aadhaarLast4: e.target.value.replace(/\D/g, '').slice(0, 4) })} /></Field>
        <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-5 text-slate-600"><input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#0D47A1]" checked={aadhaarConsent} onChange={e => { setAadhaarConsent(e.target.checked); setError(''); }} />I consent to NCC verifying my Aadhaar through UIDAI Secure QR, Offline e-KYC or DigiLocker.</label>
      </Card>
      <Card title="PAN Card">
        <DocTiles doc={docs.pan} onUpload={upload} base={docBase} labels={{ front: 'Upload PAN Front' }} />
        <Field label="PAN number" required><input className={`${input} uppercase tracking-wider`} maxLength={10} value={f.panNumber} onChange={e => set({ panNumber: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} placeholder="ABCDE1234F" /></Field>
      </Card>
      <Card title="Driving Licence" hint="Do you have a valid Driving Licence?">
        <div className="grid grid-cols-2 gap-2">{[[true, 'Yes'], [false, 'No']].map(([v, label]) => <button type="button" key={label} aria-pressed={f.fieldRole === v} onClick={() => set({ fieldRole: v })} className={`rounded-xl border py-2.5 text-sm font-bold transition ${f.fieldRole === v ? 'border-[#0D47A1] bg-[#0D47A1] text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-blue-200'}`}>{label}</button>)}</div>
        {f.fieldRole === true && <>
          <DocTiles doc={docs.drivingLicence} onUpload={upload} base={docBase} />
          <Field label="Licence number" required><input className={`${input} uppercase`} value={f.licence.number} onChange={e => set({ licence: { ...f.licence, number: e.target.value.toUpperCase() } })} /></Field>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Vehicle class" required><select className={input} value={f.licence.vehicleClass} onChange={e => set({ licence: { ...f.licence, vehicleClass: e.target.value } })}><option value="">Select</option>{VEHICLE_CLASSES.map(v => <option key={v}>{v}</option>)}</select></Field>
            <Field label="Valid till" required><input className={input} type="date" value={f.licence.expiryDate} onChange={e => set({ licence: { ...f.licence, expiryDate: e.target.value } })} /></Field>
          </div>
        </>}
        {f.fieldRole === false && <p className="rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-500">No problem. NCC will confirm that a licence is not needed for your work.</p>}
      </Card>
      <Card title="Live selfie" hint="Face the camera in good light, without a cap or sunglasses." right={docs.selfie.status !== 'Not Submitted' ? <DocStatus status={docs.selfie.status} /> : null}>
        {docs.selfie.partnerMessage && <p className="rounded-xl bg-amber-100/70 p-3 text-xs font-semibold leading-5 text-amber-900">NCC says: {docs.selfie.partnerMessage}</p>}
        {docs.selfie.uploaded.length > 0 && !['Re-upload Required', 'Rejected'].includes(docs.selfie.status)
          ? <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700"><Camera size={14} />Selfie uploaded{docs.selfie.status !== 'Verified' && <> · <SelfieRetake onFile={async file => { const body = new FormData(); body.append('photo', file); try { await upload('selfie', body); } catch (e) { setError(e.message); } }} /></>}</p>
          : <SelfieCapture value={null} onChange={async file => { const body = new FormData(); body.append('photo', file); try { await upload('selfie', body); } catch (e) { setError(e.message); } }} />}
      </Card>
    </>}

    {step === 4 && <>
      <Card title="Professional Details">
        <Field label="Work Experience" required><IconInput icon={BriefcaseBusiness} as="select" value={f.experienceYears} onChange={e => set({ experienceYears: e.target.value === '' ? '' : Number(e.target.value) })}>
          <option value="">Select experience</option>
          {f.experienceYears !== '' && !EXPERIENCE.some(([v]) => v === Number(f.experienceYears)) && <option value={f.experienceYears}>{f.experienceYears} years</option>}
          {EXPERIENCE.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </IconInput></Field>
        <Field label="Educational Qualification" required><select className={input} value={f.qualification} onChange={e => set({ qualification: e.target.value })}><option value="">Select qualification</option>{QUALIFICATIONS.map(q => <option key={q}>{q}</option>)}</select></Field>
        <fieldset><legend className="mb-2 text-xs font-semibold text-slate-700">Service Categories <span className="font-normal text-slate-400">(select multiple)</span> <span className="text-red-500">*</span></legend>
          <div className="grid grid-cols-3 gap-2">{(allCategories ? categories : categories.filter((c, i) => i < 9 || f.categories.includes(c.id))).map(c => {
            const on = f.categories.includes(c.id), Icon = categoryIcon(c);
            return <button type="button" key={c.id} aria-pressed={on} onClick={() => set({ categories: on ? f.categories.filter(id => id !== c.id) : [...f.categories, c.id] })} className={`relative flex flex-col items-center gap-1.5 rounded-2xl border p-2.5 text-center text-[11px] font-semibold leading-tight transition ${on ? 'border-[#0D47A1] bg-blue-50 text-[#0D47A1]' : 'border-slate-200 bg-white text-slate-600 hover:border-blue-200'}`}>
              {on && <Check size={12} className="absolute right-1.5 top-1.5" />}<Icon size={22} className="text-[#0D47A1]" />{c.name}
            </button>;
          })}</div>
          {categories.length > 9 && <button type="button" className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-[#0D47A1]" aria-expanded={allCategories} onClick={() => setAllCategories(!allCategories)}><ChevronDown size={14} className={allCategories ? 'rotate-180' : ''} />{allCategories ? 'Show fewer' : `Show all ${categories.length} services`}</button>}
        </fieldset>
        <fieldset><legend className="mb-2 text-xs font-semibold text-slate-700">Languages you speak <span className="text-red-500">*</span></legend>
          <div className="flex flex-wrap gap-1.5">{LANGUAGES.map(l => { const on = f.languages.includes(l); return <button type="button" key={l} aria-pressed={on} onClick={() => set({ languages: on ? f.languages.filter(x => x !== l) : [...f.languages, l] })} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${on ? 'border-[#0D47A1] bg-[#0D47A1] text-white' : 'border-slate-200 bg-white text-slate-600'}`}>{l}</button>; })}</div>
        </fieldset>
        <details className="group rounded-xl border border-slate-200 bg-slate-50/60 p-3">
          <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-bold text-[#0D47A1]">More about your work (optional)<ChevronDown size={15} className="transition group-open:rotate-180" /></summary>
          <div className="mt-3 space-y-2.5">
            <Field label="Previous company / service centre"><input className={input} value={f.previousCompany} onChange={e => set({ previousCompany: e.target.value })} /></Field>
            <Field label="ITI / diploma / other certificates"><input className={input} value={f.certifications} onChange={e => set({ certifications: e.target.value })} placeholder="e.g. ITI Refrigeration & AC, 2014" /></Field>
            <Field label="Product skills" hint="e.g. Split AC, Front-load washer"><TagInput value={f.productSkills} onChange={v => set({ productSkills: v })} placeholder="Type and press Enter" /></Field>
            <Field label="Brands you have repaired"><TagInput value={f.brands} onChange={v => set({ brands: v })} placeholder="Type and press Enter" /></Field>
            <div className="space-y-1.5"><p className="text-xs font-semibold text-slate-700">Qualification certificate</p><DocTiles doc={docs.qualification} onUpload={upload} base={docBase} labels={{ front: 'Upload certificate' }} /></div>
          </div>
        </details>
      </Card>
      <Card title="Bank Details" hint="Payouts go to this account. It must be in your own name.">
        <Field label="Account Holder Name" required><IconInput icon={UserRound} value={f.bank.holderName} onChange={e => set({ bank: { ...f.bank, holderName: e.target.value } })} /></Field>
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Bank name" required><input className={input} value={f.bank.bankName} onChange={e => set({ bank: { ...f.bank, bankName: e.target.value } })} /></Field>
          <Field label="IFSC" required><input className={`${input} uppercase`} maxLength={11} value={f.bank.ifsc} onChange={e => set({ bank: { ...f.bank, ifsc: e.target.value.toUpperCase() } })} placeholder="SBIN0001234" /></Field>
        </div>
        <Field label="Account number" required={!a.profile.bank?.accountMasked} hint={a.profile.bank?.accountMasked ? `Saved: ${a.profile.bank.accountMasked}. Leave blank to keep it.` : undefined}><input className={input} inputMode="numeric" autoComplete="off" value={f.bank.accountNumber} onChange={e => set({ bank: { ...f.bank, accountNumber: e.target.value.replace(/\D/g, '') } })} /></Field>
        <Field label="Confirm account number" required={!a.profile.bank?.accountMasked}><input className={input} inputMode="numeric" autoComplete="off" value={f.bank.confirm} onChange={e => set({ bank: { ...f.bank, confirm: e.target.value.replace(/\D/g, '') } })} onPaste={e => e.preventDefault()} /></Field>
        <div className="space-y-1.5"><p className="text-xs font-semibold text-slate-700">Cancelled cheque or passbook <span className="text-red-500">*</span></p><DocTiles doc={docs.bankProof} onUpload={upload} base={docBase} labels={{ front: 'Upload cheque / passbook' }} /></div>
      </Card>
      <Card title="Emergency contact & reference" hint="Someone we can call in an emergency, and someone who knows your work.">
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Contact name" required><input className={input} value={f.emergencyContact.name} onChange={e => set({ emergencyContact: { ...f.emergencyContact, name: e.target.value } })} /></Field>
          <Field label="Relation" required><input className={input} value={f.emergencyContact.relation} onChange={e => set({ emergencyContact: { ...f.emergencyContact, relation: e.target.value } })} placeholder="e.g. Brother" /></Field>
        </div>
        <Field label="Contact mobile" required><input className={input} inputMode="numeric" maxLength={10} value={f.emergencyContact.phone} onChange={e => set({ emergencyContact: { ...f.emergencyContact, phone: e.target.value.replace(/\D/g, '') } })} /></Field>
        {f.references.map((r, i) => <div key={i} className="space-y-2.5 rounded-xl bg-slate-50 p-3">
          <div className="flex items-center justify-between"><p className="text-xs font-bold text-slate-700">Reference {i + 1}{i === 0 && <span className="text-red-500"> *</span>}</p>{f.references.length > 1 && <button type="button" className="rounded-lg p-1 text-slate-400 hover:text-red-600" aria-label={`Remove reference ${i + 1}`} onClick={() => set({ references: f.references.filter((_, j) => j !== i) })}><Trash2 size={14} /></button>}</div>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Name"><input className={input} value={r.name} onChange={e => set({ references: f.references.map((x, j) => j === i ? { ...x, name: e.target.value } : x) })} /></Field>
            <Field label="Mobile"><input className={input} inputMode="numeric" maxLength={10} value={r.phone} onChange={e => set({ references: f.references.map((x, j) => j === i ? { ...x, phone: e.target.value.replace(/\D/g, '') } : x) })} /></Field>
          </div>
          <Field label="How they know you"><input className={input} value={r.relation} onChange={e => set({ references: f.references.map((x, j) => j === i ? { ...x, relation: e.target.value } : x) })} placeholder="e.g. Former manager" /></Field>
        </div>)}
        {f.references.length < 3 && <button type="button" className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0D47A1]" onClick={() => set({ references: [...f.references, { name: '', phone: '', relation: '' }] })}><Plus size={14} />Add another reference</button>}
      </Card>
    </>}

    {step === 5 && <>
      <Card>
        <ul className="divide-y divide-slate-100">{reviewRows.map(([n, label, Icon, test]) => {
          const missing = missingFor(test);
          return <li key={label} className="py-2.5">
            <div className="flex items-center gap-3">
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${missing.length ? 'bg-amber-50 text-amber-700' : 'bg-blue-50 text-[#0D47A1]'}`}><Icon size={16} /></span>
              <span className="flex-1 text-sm font-semibold text-slate-800">{label}</span>
              {missing.length ? <span className="text-[11px] font-semibold text-amber-700">{missing.length} missing</span> : <CheckCircle2 size={16} className="text-emerald-600" aria-label="Complete" />}
              <button type="button" className="text-xs font-bold text-[#0D47A1]" onClick={() => setStep(n)}>Edit</button>
            </div>
            {missing.length > 0 && <p className="ml-11 mt-1 text-[11px] leading-4 text-amber-800">{missing.map(m => m.label).join(' · ')}</p>}
          </li>;
        })}</ul>
      </Card>
      <Card title="Agreement & consent">
        <div className="mb-2 flex items-center gap-2.5 rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2.5">
          <input
            id="consent-agree-all"
            type="checkbox"
            className="h-4 w-4 shrink-0 accent-[#0D47A1] cursor-pointer"
            checked={Object.values(f.consents).every(Boolean)}
            onChange={e => {
              const all = e.target.checked;
              set({ consents: { agreement: all, terms: all, privacy: all, declaration: all } });
            }}
          />
          <label htmlFor="consent-agree-all" className="flex-1 cursor-pointer text-xs font-extrabold text-[#0D47A1]">
            Agree to all (select all 4 statements below)
          </label>
        </div>
        <div className="divide-y divide-slate-100">
          {consentItems.map(([key, t, text]) => (
            <Consent
              key={key}
              title={t}
              text={text}
              checked={f.consents[key]}
              onChange={v => set({ consents: { ...f.consents, [key]: v } })}
            />
          ))}
        </div>
      </Card>
      {!assisted && <Permissions />}
    </>}

    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
    {saved && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">{saved}</p>}

    <div className="sticky bottom-0 z-10 -mx-4 space-y-2 border-t border-slate-200 bg-white/95 px-4 pb-4 pt-3 backdrop-blur sm:static sm:mx-0 sm:rounded-2xl sm:border sm:shadow-sm">
      {step < 5
        ? <button type="button" className={`${yellow} w-full`} disabled={busy} onClick={() => save(true)}>{busy && <LoaderCircle size={16} className="animate-spin" />}Save &amp; Continue</button>
        : <button type="button" className={`${primary} w-full`} disabled={busy || !Object.values(f.consents).every(Boolean)} onClick={submit}>{busy ? <LoaderCircle size={16} className="animate-spin" /> : <ShieldCheck size={16} />}{correction ? 'Submit corrections' : 'Submit E-KYC'}</button>}
      <div className="flex items-center justify-between">
        <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 disabled:opacity-40" disabled={step === 1 || busy} onClick={() => setStep(step - 1)}><ArrowLeft size={14} />Back</button>
        {step < 5 && <button type="button" className="text-xs font-semibold text-[#0D47A1]" disabled={busy} onClick={() => save(false)}>Save &amp; finish later</button>}
      </div>
    </div>
  </div>;
}

function SelfieRetake({ onFile }) {
  return <label className="cursor-pointer text-[#0D47A1] underline">Retake<input type="file" accept="image/*" capture="user" className="sr-only" onChange={e => { if (e.target.files?.[0]) onFile(e.target.files[0]); e.target.value = ''; }} /></label>;
}

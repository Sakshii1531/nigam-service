// Small building blocks shared by the partner registration steps.
import { cloneElement, useEffect, useId, useRef, useState } from 'react';
import { Camera, Check, CheckCircle2, Eye, FileText, LoaderCircle, RefreshCw, Upload, X, AlertTriangle, Clock3 } from 'lucide-react';
import { apiRequest, resolveMediaUrl } from '../../lib/apiClient';

export const STEPS = ['Basic profile', 'Address & location', 'Identity documents', 'Professional & bank details', 'Review & submit'];
export const INDIAN_STATES = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry'];
// Work experience is stored in years; the form offers ranges, saved as their lower bound.
export const EXPERIENCE = [[0, 'Less than 1 year'], [1, '1–2 years'], [3, '3–5 years'], [6, '6–10 years'], [11, 'More than 10 years']];
export const GENDERS = ['Male', 'Female', 'Other', 'Prefer not to say'];
export const LANGUAGES = ['Hindi', 'English', 'Marathi', 'Gujarati', 'Bengali', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Punjabi', 'Odia', 'Urdu'];
export const ADDRESS_PROOFS = ['Electricity bill', 'Water bill', 'Gas bill', 'Rent agreement', 'Bank passbook / statement', 'Voter ID', 'Passport', 'Ration card'];
export const VEHICLE_CLASSES = ['MCWG (motorcycle with gear)', 'MCWOG (scooter without gear)', 'LMV (car)', 'LMV-TR (light transport)', 'Other'];
export const QUALIFICATIONS = ['ITI', 'Diploma', 'Graduate (B.Tech / B.E.)', 'Graduate (other)', '12th pass', '10th pass', 'Company training certificate', 'No formal qualification'];

export const input = 'w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-[#0D47A1] focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50 disabled:text-slate-500';
export const primary = 'inline-flex items-center justify-center gap-2 rounded-xl bg-[#0D47A1] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#09377E] disabled:cursor-not-allowed disabled:opacity-50';
export const yellow = 'inline-flex items-center justify-center gap-2 rounded-xl bg-[#FFD100] px-5 py-3 text-sm font-bold text-[#0D47A1] shadow-sm transition hover:bg-[#F5C400] disabled:cursor-not-allowed disabled:opacity-50';
export const ghost = 'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50';

export function Field({ label, hint, error, required, children, className = '' }) {
  const id = useId();
  return <div className={`min-w-0 space-y-1.5 ${className}`}>
    <label htmlFor={id} className="block text-xs font-semibold text-slate-700">{label}{required && <span className="text-red-500"> *</span>}</label>
    {cloneElement(children, { id, 'aria-invalid': error ? true : undefined })}
    {hint && !error && <p className="text-[11px] leading-4 text-slate-400">{hint}</p>}
    {error && <p className="text-[11px] font-semibold text-red-600">{error}</p>}
  </div>;
}

export function Section({ title, description, children }) {
  return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
    <div><h3 className="text-sm font-bold text-slate-900">{title}</h3>{description && <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>}</div>
    {children}
  </section>;
}

export function Stepper({ current, done = [] }) {
  return <ol aria-label="Registration steps" className="grid grid-cols-5 gap-1.5">
    {STEPS.map((label, i) => {
      const n = i + 1, active = n === current, complete = done.includes(n);
      return <li key={label} aria-current={active ? 'step' : undefined} className="min-w-0">
        <div className={`h-1.5 rounded-full ${complete ? 'bg-emerald-500' : active ? 'bg-[#0D47A1]' : 'bg-slate-200'}`} />
        <p className={`mt-2 hidden text-[10px] font-bold uppercase tracking-wide sm:block ${active ? 'text-[#0D47A1]' : complete ? 'text-emerald-700' : 'text-slate-400'}`}>{n}. {label}</p>
      </li>;
    })}
    <li className="col-span-5 text-xs font-bold text-[#0D47A1] sm:hidden">Step {current} of 5 · {STEPS[current - 1]}</li>
  </ol>;
}

const tones = {
  'Not Submitted': 'bg-slate-100 text-slate-500 ring-slate-200', Submitted: 'bg-blue-50 text-blue-800 ring-blue-100', 'Under Review': 'bg-violet-50 text-violet-700 ring-violet-100',
  Verified: 'bg-emerald-50 text-emerald-700 ring-emerald-100', Rejected: 'bg-red-50 text-red-700 ring-red-100', 'Re-upload Required': 'bg-amber-50 text-amber-800 ring-amber-100', 'Not Applicable': 'bg-slate-100 text-slate-500 ring-slate-200',
  Pending: 'bg-amber-50 text-amber-800 ring-amber-100', Expired: 'bg-red-50 text-red-700 ring-red-100', Accepted: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
  Received: 'bg-emerald-50 text-emerald-700 ring-emerald-100', 'Not ordered': 'bg-slate-100 text-slate-500 ring-slate-200',
};
export function DocStatus({ status }) {
  const Icon = ['Verified', 'Accepted', 'Received'].includes(status) ? CheckCircle2 : ['Rejected', 'Re-upload Required', 'Expired'].includes(status) ? AlertTriangle : Clock3;
  return <span className={`inline-flex w-fit shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${tones[status] || tones.Submitted}`}><Icon size={12} />{status}</span>;
}

/** Live selfie: opens the front camera; falls back to the phone's camera picker. */
export function SelfieCapture({ value, onChange, error }) {
  const video = useRef(null), stream = useRef(null);
  const [live, setLive] = useState(false), [problem, setProblem] = useState(''), [preview, setPreview] = useState('');
  useEffect(() => () => { stream.current?.getTracks().forEach(t => t.stop()); }, []);
  useEffect(() => { if (!value) { setPreview(''); return undefined; } const url = URL.createObjectURL(value); setPreview(url); return () => URL.revokeObjectURL(url); }, [value]);
  async function open() {
    setProblem('');
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 } }, audio: false });
      setLive(true);
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = stream.current; video.current.play().catch(() => {}); } });
    } catch { setProblem('The camera could not be opened. Allow camera access, or use "Take photo" below.'); }
  }
  function close() { stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; setLive(false); }
  function snap() {
    const v = video.current; if (!v?.videoWidth) return;
    const canvas = document.createElement('canvas'); canvas.width = v.videoWidth; canvas.height = v.videoHeight;
    const ctx = canvas.getContext('2d'); ctx.translate(canvas.width, 0); ctx.scale(-1, 1); ctx.drawImage(v, 0, 0);
    canvas.toBlob(blob => { if (blob) onChange(new File([blob], `selfie-${Date.now()}.jpg`, { type: 'image/jpeg' })); close(); }, 'image/jpeg', 0.9);
  }
  return <div className="space-y-3">
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 sm:flex-row sm:items-start">
      <div className="relative flex h-40 w-32 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
        {live ? <video ref={video} playsInline muted className="h-full w-full -scale-x-100 object-cover" aria-label="Camera preview" />
          : preview ? <img src={preview} alt="Your selfie" className="h-full w-full object-cover" /> : <Camera className="text-slate-300" size={34} />}
      </div>
      <div className="min-w-0 flex-1 space-y-2 text-center sm:text-left">
        <p className="text-sm font-semibold text-slate-800">Live profile selfie</p>
        <p className="text-xs leading-5 text-slate-500">Face the camera in good light, without a cap or sunglasses. NCC compares it with your ID photo.</p>
        <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
          {live ? <><button type="button" onClick={snap} className={primary}><Camera size={16} />Capture</button><button type="button" onClick={close} className={ghost}><X size={15} />Cancel</button></>
            : <button type="button" onClick={open} className={value ? ghost : primary}>{value ? <><RefreshCw size={15} />Retake selfie</> : <><Camera size={16} />Open camera</>}</button>}
          <label className={`${ghost} cursor-pointer`}><Upload size={15} />Take photo<input type="file" accept="image/*" capture="user" className="sr-only" onChange={e => { if (e.target.files?.[0]) onChange(e.target.files[0]); e.target.value = ''; }} /></label>
        </div>
        {value && !live && <p className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"><Check size={13} />Selfie ready</p>}
        {(problem || error) && <p className="text-xs font-semibold text-red-600">{problem || error}</p>}
      </div>
    </div>
  </div>;
}

const sideLabel = { front: 'Front', back: 'Back', photo: 'Photo' };
/**
 * One document with its own status. Files upload as soon as they are chosen.
 * `base` is where the applicant's own copies are read back from.
 */
export function DocumentCard({ doc, hint, onUpload, base, locked }) {
  const [busy, setBusy] = useState(''), [error, setError] = useState(''), [viewing, setViewing] = useState(null);
  const canChange = !locked && doc.status !== 'Verified';
  async function choose(side, file) {
    if (!file) return;
    setBusy(side); setError('');
    try { const body = new FormData(); body.append(side, file); await onUpload(doc.key, body); } catch (e) { setError(e.message); } finally { setBusy(''); }
  }
  async function view(side) {
    setError('');
    try {
      const res = await apiRequest(`${base}/${doc.key}/${side}`, { auth: true });
      let url = res.url;
      if (url?.startsWith('data:')) url = URL.createObjectURL(await (await fetch(url)).blob()); else url = resolveMediaUrl(url);
      setViewing({ url, type: res.contentType || '' });
    } catch (e) { setError(e.message); }
  }
  const uploaded = side => doc.uploaded?.some(u => u.side === side);
  return <div className={`rounded-2xl border p-4 ${['Rejected', 'Re-upload Required'].includes(doc.status) ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200 bg-white'}`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><p className="text-sm font-bold text-slate-900">{doc.label}{doc.required && <span className="text-red-500"> *</span>}</p>{hint && <p className="mt-0.5 text-xs leading-5 text-slate-500">{hint}</p>}</div>
      <DocStatus status={doc.expired && doc.status === 'Verified' ? 'Expired' : doc.status} />
    </div>
    {doc.partnerMessage && <p className="mt-3 rounded-xl bg-amber-100/70 p-3 text-xs font-semibold leading-5 text-amber-900">NCC says: {doc.partnerMessage}</p>}
    <div className={`mt-3 grid gap-2 ${doc.sides.length > 1 ? 'sm:grid-cols-2' : ''}`}>
      {doc.sides.map(side => <div key={side} className="flex min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${uploaded(side) ? 'bg-emerald-100 text-emerald-700' : 'bg-white text-slate-400 ring-1 ring-slate-200'}`}>{uploaded(side) ? <Check size={16} /> : <FileText size={16} />}</span>
        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-700">{sideLabel[side]}{uploaded(side) ? ' · uploaded' : ''}</span>
        {uploaded(side) && <button type="button" onClick={() => view(side)} className="rounded-lg p-2 text-[#0D47A1] hover:bg-white" aria-label={`View ${doc.label} ${side}`}><Eye size={15} /></button>}
        {canChange && <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#0D47A1] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#09377E]">
          {busy === side ? <LoaderCircle size={13} className="animate-spin" /> : <Upload size={13} />}{uploaded(side) ? 'Replace' : 'Upload'}
          <input type="file" className="sr-only" aria-label={`Upload ${doc.label} ${side}`} accept={doc.key === 'selfie' ? 'image/*' : 'image/jpeg,image/png,image/webp,application/pdf'} disabled={Boolean(busy)} onChange={e => { choose(side, e.target.files?.[0]); e.target.value = ''; }} />
        </label>}
      </div>)}
    </div>
    {error && <p role="alert" className="mt-2 text-xs font-semibold text-red-600">{error}</p>}
    {viewing && <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
      <div className="flex justify-end p-1"><button type="button" className="rounded-lg p-1.5 text-slate-500 hover:bg-white" onClick={() => { if (viewing.url.startsWith('blob:')) URL.revokeObjectURL(viewing.url); setViewing(null); }} aria-label="Close preview"><X size={15} /></button></div>
      {viewing.type === 'application/pdf' ? <iframe title={`${doc.label} preview`} src={viewing.url} className="h-80 w-full bg-white" /> : <img src={viewing.url} alt={`${doc.label} preview`} className="mx-auto max-h-80 object-contain" />}
    </div>}
  </div>;
}

/** Comma-separated tags with suggestions, e.g. product skills or brands. */
export function TagInput({ value = [], onChange, suggestions = [], placeholder, id }) {
  const [text, setText] = useState('');
  const add = raw => { const v = raw.trim(); if (v && !value.includes(v)) onChange([...value, v]); setText(''); };
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-1.5">{value.map(v => <span key={v} className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-[#0D47A1]">{v}<button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter(x => x !== v))}><X size={12} /></button></span>)}</div>
    <input id={id} className={input} value={text} placeholder={placeholder} list={id ? `${id}-list` : undefined} onChange={e => { if (e.target.value.endsWith(',')) add(e.target.value.slice(0, -1)); else setText(e.target.value); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(text); } }} onBlur={() => text && add(text)} />
    {id && <datalist id={`${id}-list`}>{suggestions.filter(s => !value.includes(s)).map(s => <option key={s} value={s} />)}</datalist>}
  </div>;
}

export function Toggle({ checked, onChange, children }) {
  return <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-sm leading-5 text-slate-700 hover:border-blue-200">
    <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#0D47A1]" checked={checked} onChange={e => onChange(e.target.checked)} />
    <span>{children}</span>
  </label>;
}

/** "2 of 5" with a yellow progress bar and the step's title, as in the partner app design. */
export function ProgressHeader({ step, title, subtitle }) {
  return <div>
    <p className="text-center text-xs font-bold text-slate-500">{step} of {STEPS.length}</p>
    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step} aria-label={`Step ${step} of ${STEPS.length}`}>
      <div className="h-full rounded-full bg-[#FFD100] transition-all" style={{ width: `${(step / STEPS.length) * 100}%` }} />
    </div>
    <h2 className="mt-4 text-lg font-extrabold text-slate-900">{title}</h2>
    {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
  </div>;
}

/** A text input or select with an icon on the left. Field passes the id through. */
export function IconInput({ icon: Icon, as = 'input', children, className = '', ...props }) {
  const Tag = as;
  return <div className="relative">
    <Icon aria-hidden="true" size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#0D47A1]/70" />
    <Tag {...props} className={`${input} pl-10 ${className}`}>{children}</Tag>
  </div>;
}

/** One document as big upload tiles (Front / Back), uploaded as soon as a file is chosen. */
export function DocTiles({ doc, onUpload, base, labels = {} }) {
  const [busy, setBusy] = useState(''), [error, setError] = useState(''), [viewing, setViewing] = useState(null);
  const canChange = doc.status !== 'Verified';
  const uploaded = side => doc.uploaded?.some(u => u.side === side);
  async function choose(side, file) {
    if (!file) return;
    setBusy(side); setError('');
    try { const body = new FormData(); body.append(side, file); await onUpload(doc.key, body); } catch (e) { setError(e.message); } finally { setBusy(''); }
  }
  async function view(side) {
    setError('');
    try {
      const res = await apiRequest(`${base}/${doc.key}/${side}`, { auth: true });
      let url = res.url;
      if (url?.startsWith('data:')) url = URL.createObjectURL(await (await fetch(url)).blob()); else url = resolveMediaUrl(url);
      setViewing({ url, type: res.contentType || '' });
    } catch (e) { setError(e.message); }
  }
  const flagged = ['Rejected', 'Re-upload Required'].includes(doc.status);
  return <div className="space-y-2">
    {doc.partnerMessage && <p className="rounded-xl bg-amber-100/70 p-3 text-xs font-semibold leading-5 text-amber-900">NCC says: {doc.partnerMessage}</p>}
    {doc.status !== 'Not Submitted' && <DocStatus status={doc.expired && doc.status === 'Verified' ? 'Expired' : doc.status} />}
    <div className={`grid gap-2.5 ${doc.sides.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
      {doc.sides.map(side => {
        const has = uploaded(side), name = labels[side] || sideLabel[side];
        return <div key={side} className={`relative flex min-h-[5.5rem] flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed p-3 text-center transition ${has ? 'border-emerald-300 bg-emerald-50/60' : flagged ? 'border-amber-300 bg-amber-50/50' : 'border-blue-200 bg-blue-50/40 hover:border-[#0D47A1]'}`}>
          <span className={`flex h-8 w-8 items-center justify-center rounded-full ${has ? 'bg-emerald-500 text-white' : 'bg-white text-[#0D47A1] ring-1 ring-blue-200'}`}>{busy === side ? <LoaderCircle size={16} className="animate-spin" /> : has ? <Check size={16} /> : <Upload size={15} />}</span>
          <span className="text-xs font-bold text-[#0D47A1]">{name}</span>
          <span className="text-[10px] font-semibold text-slate-500">{has ? 'Uploaded' : 'Tap to upload'}</span>
          {canChange && <input type="file" className="absolute inset-0 cursor-pointer opacity-0" aria-label={`Upload ${doc.label} ${side}`} accept="image/jpeg,image/png,image/webp,application/pdf" disabled={Boolean(busy)} onChange={e => { choose(side, e.target.files?.[0]); e.target.value = ''; }} />}
          {has && <button type="button" onClick={() => view(side)} className="relative z-10 text-[10px] font-bold text-[#0D47A1] underline" aria-label={`View ${doc.label} ${side}`}>View</button>}
        </div>;
      })}
    </div>
    {error && <p role="alert" className="text-xs font-semibold text-red-600">{error}</p>}
    {viewing && <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
      <div className="flex justify-end p-1"><button type="button" className="rounded-lg p-1.5 text-slate-500 hover:bg-white" onClick={() => { if (viewing.url.startsWith('blob:')) URL.revokeObjectURL(viewing.url); setViewing(null); }} aria-label="Close preview"><X size={15} /></button></div>
      {viewing.type === 'application/pdf' ? <iframe title={`${doc.label} preview`} src={viewing.url} className="h-72 w-full bg-white" /> : <img src={viewing.url} alt={`${doc.label} preview`} className="mx-auto max-h-72 object-contain" />}
    </div>}
  </div>;
}

/** What happens after E-KYC is submitted, in the order NCC actually runs it. */
export const NEXT_STEPS = [
  ['ekyc', 'E-KYC check', 'NCC checks your documents'],
  ['kit', 'Partner kit', 'order your tools and ID card, then confirm delivery'],
  ['verification', 'Verification', 'skill test, NCC certificate and final checks'],
  ['active', 'Final approval & activation', 'jobs near you start coming'],
];

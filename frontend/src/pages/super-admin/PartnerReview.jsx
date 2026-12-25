// Review an application one document at a time: the document large on the
// left, what the partner entered beside it, and Verified / Ask to re-upload /
// Reject. Personal details and Address are verified automatically from the
// documents that prove them. Ends with skills and the decision.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, ClipboardCheck, Copy, LoaderCircle, RotateCcw, ShieldCheck, Wrench, XCircle } from 'lucide-react';
import AdminFrame from '../../components/provider-onboarding/AdminFrame';
import { apiRequest, resolveMediaUrl } from '../../lib/apiClient';
import { useAuth } from '../../context/AuthContext';
import { inputClass, buttonClass, secondaryButtonClass, StatusBadge, Field } from '../../components/provider-onboarding/shared';
import { DocStatus } from '../../components/partner-application/parts';
import { SkillsReview, Decision, KitCard } from './PartnerProfile';

const ORDER = ['selfie', 'aadhaar', 'pan', 'addressProof', 'drivingLicence', 'bankProof', 'qualification'];
const NEEDS_NAME = ['pan', 'aadhaar', 'drivingLicence', 'bankProof'], NEEDS_DOB = ['pan', 'aadhaar', 'drivingLicence'];
const REASONS = ['The photo is blurred. Please upload a clear photo.', 'Part of the document is cut off. Upload the full document.', 'This is not the right document.', 'The document has expired. Upload a valid one.', 'The name does not match your application.'];
const DONE = ['Verified', 'Not Applicable'];
const day = v => (v ? new Date(v).toISOString().slice(0, 10) : '');
const show = v => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const words = s => String(s || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
// The same rule the server uses: every word of the shorter name appears in the longer one.
function nameMatches(a, b) { const x = words(a), y = words(b); if (!x.length || !y.length) return null; const [s, l] = x.length <= y.length ? [x, y] : [y, x]; return s.every(w => l.includes(w)); }

/** Every uploaded side of a document, loaded straight away. */
function Preview({ id, doc }) {
  const [files, setFiles] = useState([]), [error, setError] = useState('');
  const sides = doc.uploaded.map(u => u.side).join(',');
  useEffect(() => {
    let alive = true; const made = [];
    Promise.all(doc.uploaded.map(async ({ side }) => {
      const res = await apiRequest(`/super-admin/service-partners/${id}/documents/${doc.key}/${side}`, { auth: true, silentError: true });
      let url = res.url;
      if (url?.startsWith('data:')) { url = URL.createObjectURL(await (await fetch(url)).blob()); made.push(url); } else url = resolveMediaUrl(url);
      return { side, url, pdf: (res.contentType || '').includes('pdf') || /\.pdf(\?|$)/i.test(url) };
    })).then(list => alive && setFiles(list)).catch(e => alive && setError(e.message));
    return () => { alive = false; made.forEach(u => URL.revokeObjectURL(u)); };
  }, [id, doc.key, sides]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!doc.uploaded.length) return <p className="flex h-64 items-center justify-center rounded-2xl bg-slate-100 text-sm text-slate-500">Not uploaded</p>;
  if (error) return <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>;
  if (!files.length) return <p className="flex h-64 items-center justify-center gap-2 rounded-2xl bg-slate-100 text-sm text-slate-500"><LoaderCircle size={16} className="animate-spin" />Loading…</p>;
  return <div className="space-y-3">{files.map(f => <figure key={f.side} className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-900/95">
    {f.pdf ? <iframe title={`${doc.label} ${f.side}`} src={f.url} className="h-[30rem] w-full bg-white" /> : <a href={f.url} target="_blank" rel="noreferrer"><img src={f.url} alt={`${doc.label} ${f.side}`} className="mx-auto max-h-[30rem] object-contain" /></a>}
    <figcaption className="bg-slate-800 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-300">{f.side === 'photo' ? 'Photo' : f.side}</figcaption>
  </figure>)}</div>;
}

function DocStep({ id, data, doc, editable, onSaved, onNext }) {
  const app = data.application, p = app.profile || {}, acc = data.account;
  const holderExpected = doc.key === 'bankProof' ? p.bank?.holderName || acc.name : acc.name;
  const d = doc.details || {};
  const [f, setF] = useState({ holderName: d.holderName || '', dob: day(d.dob), vehicleClass: d.vehicleClass || '', expiryDate: day(d.expiryDate), issueDate: day(d.issueDate), issuingAuthority: d.issuingAuthority || '', authenticity: doc.authenticity === 'Not checked' ? '' : doc.authenticity || '', source: doc.source || '', remarks: '' });
  const [asking, setAsking] = useState(null), [message, setMessage] = useState(''), [busy, setBusy] = useState(''), [error, setError] = useState('');
  const set = patch => { setF({ ...f, ...patch }); setError(''); };
  const needsName = NEEDS_NAME.includes(doc.key), needsDob = NEEDS_DOB.includes(doc.key);
  const nameOk = needsName ? nameMatches(f.holderName, holderExpected) : null;
  const dobOk = needsDob && f.dob && p.dob ? day(f.dob) === day(p.dob) : null;
  const mismatch = nameOk === false || dobOk === false;
  const copy = () => set({ ...(needsName ? { holderName: holderExpected || '' } : {}), ...(needsDob ? { dob: day(p.dob) } : {}), ...(doc.key === 'drivingLicence' ? { vehicleClass: f.vehicleClass || d.vehicleClass || '', expiryDate: f.expiryDate || day(d.expiryDate) } : {}) });
  const entered = [
    needsName && ['Name', holderExpected],
    needsDob && ['Date of birth', show(p.dob)],
    d.aadhaarLast4 && ['Aadhaar', `XXXX XXXX ${d.aadhaarLast4}`],
    d.number && [doc.key === 'pan' ? 'PAN' : 'Number', d.number],
    doc.key === 'drivingLicence' && app.licenceNumber && ['Licence number', app.licenceNumber],
    doc.key === 'drivingLicence' && d.vehicleClass && ['Vehicle class', d.vehicleClass],
    doc.key === 'drivingLicence' && d.expiryDate && ['Valid till', show(d.expiryDate)],
    d.proofType && ['Proof type', d.proofType],
    doc.key === 'addressProof' && p.currentAddress && ['Address', [p.currentAddress.house, p.currentAddress.street, p.currentAddress.city, p.currentAddress.district, p.currentAddress.state, p.currentAddress.pincode].filter(Boolean).join(', ')],
    doc.key === 'bankProof' && p.bank && ['Bank', `${p.bank.bankName || ''} · ${p.bank.accountMasked || ''} · ${p.bank.ifsc || ''}`],
    doc.key === 'selfie' && ['Compare with', 'the photo on the Aadhaar / PAN'],
  ].filter(Boolean);

  async function act(action, extra = {}) {
    setBusy(action); setError('');
    try {
      const details = action === 'verify' ? { ...(needsName ? { holderName: f.holderName } : {}), ...(needsDob ? { dob: f.dob || null } : {}), ...(doc.key === 'drivingLicence' ? { vehicleClass: f.vehicleClass, expiryDate: f.expiryDate || null, issueDate: f.issueDate || null, issuingAuthority: f.issuingAuthority } : {}) } : undefined;
      const next = await apiRequest(`/super-admin/service-partners/${id}/documents/${doc.key}`, { method: 'POST', auth: true, silentError: true, body: { revision: app.revision, action, ...(details ? { details } : {}), ...(action === 'verify' ? { authenticity: f.authenticity || 'Not checked', source: f.source } : {}), ...(f.remarks ? { remarks: f.remarks } : {}), ...extra } });
      onSaved(next);
      if (action === 'verify' || action === 'not_applicable') onNext(); else { setAsking(null); setMessage(''); }
    } catch (e) { setError(e.message); } finally { setBusy(''); }
  }

  const done = DONE.includes(doc.status);
  return <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
    <Preview id={id} doc={doc} />
    <div className="min-w-0 space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-extrabold text-slate-900">{doc.label}</h2><DocStatus status={doc.status} /></div>
        <p className="mt-0.5 text-xs text-slate-500">{doc.required ? 'Mandatory' : 'Optional'}</p>
        {entered.length > 0 && <dl className="mt-3 grid gap-x-4 gap-y-2 rounded-xl bg-slate-50 p-3 text-sm sm:grid-cols-2"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-400 sm:col-span-2">The partner entered</p>{entered.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-[11px] text-slate-400">{k}</dt><dd className="break-words font-semibold text-slate-800">{v || '—'}</dd></div>)}</dl>}
        {done && <p className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-emerald-700"><CheckCircle2 size={16} />{doc.status}{doc.verifiedByName ? ` by ${doc.verifiedByName}` : ''}{doc.source ? ` · ${doc.source}` : ''}</p>}
        {doc.partnerMessage && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Asked the partner: {doc.partnerMessage}</p>}
      </div>

      {editable && !done && doc.uploaded.length > 0 && <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        {(needsName || needsDob || doc.key === 'drivingLicence') && <>
          <div className="flex items-center justify-between gap-2"><p className="text-xs font-bold text-slate-700">What is printed on the document</p><button type="button" onClick={copy} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[#0D47A1] ring-1 ring-blue-200 hover:bg-blue-50"><Copy size={12} />Copy what the partner entered</button></div>
          <div className="grid gap-3 sm:grid-cols-2">
            {needsName && <Field title={`Name on ${doc.key === 'bankProof' ? 'the account' : 'the document'}`}><input className={inputClass} value={f.holderName} onChange={e => set({ holderName: e.target.value })} /></Field>}
            {needsDob && <Field title="Date of birth on the document"><input type="date" className={inputClass} value={f.dob} onChange={e => set({ dob: e.target.value })} /></Field>}
            {doc.key === 'drivingLicence' && <><Field title="Vehicle class"><input className={inputClass} value={f.vehicleClass} onChange={e => set({ vehicleClass: e.target.value })} /></Field><Field title="Valid till"><input type="date" className={inputClass} value={f.expiryDate} onChange={e => set({ expiryDate: e.target.value })} /></Field></>}
          </div>
          {(nameOk !== null || dobOk !== null) && <div className="flex flex-wrap gap-1.5 text-[11px]">{nameOk !== null && <StatusBadge tone={nameOk ? 'green' : 'red'}>Name {nameOk ? 'matches' : 'does not match'}</StatusBadge>}{dobOk !== null && <StatusBadge tone={dobOk ? 'green' : 'red'}>Date of birth {dobOk ? 'matches' : 'does not match'}</StatusBadge>}</div>}
        </>}
        <div><p className="mb-1.5 text-xs font-bold text-slate-700">Does it look genuine?</p><div className="flex gap-2">{['Genuine', 'Suspicious'].map(v => <button key={v} type="button" aria-pressed={f.authenticity === v} onClick={() => set({ authenticity: v })} className={`rounded-lg px-3 py-1.5 text-xs font-bold ring-1 ${f.authenticity === v ? (v === 'Genuine' ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-red-600 text-white ring-red-600') : 'bg-white text-slate-600 ring-slate-200'}`}>{v}</button>)}</div></div>
        <div><p className="mb-1.5 text-xs font-bold text-slate-700">How did you check it?</p><div className="flex flex-wrap gap-1.5">{doc.sources.map(s => <button key={s} type="button" aria-pressed={f.source === s} onClick={() => set({ source: s })} className={`rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold ring-1 ${f.source === s ? 'bg-[#0D47A1] text-white ring-[#0D47A1]' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50'}`}>{s}</button>)}</div>
          {doc.key === 'aadhaar' && <p className="mt-2 rounded-lg bg-blue-50 p-2 text-[11px] leading-5 text-blue-900">A photo of the card is not enough: scan the Secure QR with UIDAI's Aadhaar QR Scanner app, check the Offline e-KYC file, or use DigiLocker.</p>}</div>
        {(mismatch || f.authenticity === 'Suspicious' || f.remarks) && <Field title={mismatch ? 'Why is it still acceptable? (required for a mismatch)' : 'Internal remark (optional)'}><textarea className={inputClass} rows={2} value={f.remarks} onChange={e => set({ remarks: e.target.value })} /></Field>}
        {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-xs font-semibold text-red-700">{error}</p>}

        {asking ? <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
          <p className="text-xs font-bold text-amber-900">{asking === 'reject' ? 'Reject this document: tell the partner why' : asking === 'not_applicable' ? 'Why does this partner not need it?' : 'Ask the partner to upload it again'}</p>
          {asking !== 'not_applicable' && <div className="flex flex-wrap gap-1.5">{REASONS.map(r => <button key={r} type="button" onClick={() => setMessage(r)} className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ${message === r ? 'bg-amber-600 text-white ring-amber-600' : 'bg-white text-amber-900 ring-amber-200'}`}>{r.split('.')[0]}</button>)}</div>}
          <textarea aria-label={asking === 'not_applicable' ? 'Reason' : 'Message to the partner'} className={inputClass} rows={2} value={message} onChange={e => setMessage(e.target.value)} placeholder={asking === 'not_applicable' ? 'e.g. Works in the workshop, does not ride to customers' : 'Message to the partner'} />
          <div className="flex gap-2"><button type="button" className={asking === 'reject' ? `${buttonClass} !bg-red-600` : buttonClass} disabled={Boolean(busy) || !message.trim()} onClick={() => act(asking, asking === 'not_applicable' ? { remarks: message } : { partnerMessage: message })}>{busy ? <LoaderCircle size={14} className="animate-spin" /> : null}Send</button><button type="button" className={secondaryButtonClass} onClick={() => { setAsking(null); setMessage(''); }}>Cancel</button></div>
        </div> : <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" className={`${buttonClass} !bg-emerald-600 hover:!bg-emerald-700`} disabled={Boolean(busy)} onClick={() => act('verify')}>{busy === 'verify' ? <LoaderCircle size={15} className="animate-spin" /> : <Check size={15} />}Verified, next</button>
          <button type="button" className={secondaryButtonClass} disabled={Boolean(busy)} onClick={() => setAsking('reupload')}><RotateCcw size={14} />Ask to re-upload</button>
          <button type="button" className={`${secondaryButtonClass} !text-red-700`} disabled={Boolean(busy)} onClick={() => setAsking('reject')}><XCircle size={14} />Reject</button>
          {['drivingLicence', 'qualification'].includes(doc.key) && <button type="button" className={secondaryButtonClass} disabled={Boolean(busy)} onClick={() => setAsking('not_applicable')}>Not applicable</button>}
        </div>}
      </div>}
      {editable && !doc.uploaded.length && !done && ['drivingLicence', 'qualification'].includes(doc.key) && <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4"><p className="text-sm text-slate-600">Nothing uploaded. If the partner does not need it, mark it not applicable.</p><Field title="Why it is not needed"><input className={inputClass} value={message} onChange={e => setMessage(e.target.value)} placeholder="e.g. Works in the workshop, does not ride" /></Field>{error && <p role="alert" className="text-xs font-semibold text-red-600">{error}</p>}<button type="button" className={buttonClass} disabled={Boolean(busy) || !message.trim()} onClick={() => act('not_applicable', { remarks: message })}>Not applicable, next</button></div>}
      <button type="button" onClick={onNext} className="inline-flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-800">{done ? 'Next' : 'Skip for now'}<ArrowRight size={14} /></button>
    </div>
  </div>;
}

export default function PartnerReview() {
  const { id } = useParams();
  const { user } = useAuth();
  const isSuper = user?.role === 'super_admin';
  const canManage = isSuper || Boolean(user?.permissions?.includes('techs:manage'));
  const [data, setData] = useState(null), [error, setError] = useState(''), [at, setAt] = useState(null);
  const load = useCallback(async () => { try { setData(await apiRequest(`/super-admin/service-partners/${id}`, { auth: true })); } catch (e) { setError(e.message); } }, [id]);
  useEffect(() => { load(); }, [load]);

  const steps = useMemo(() => {
    const docs = data?.application?.documents || {};
    const list = ORDER.filter(k => docs[k] && (docs[k].required || docs[k].uploaded.length || docs[k].status !== 'Not Submitted')).map(k => ({ key: k, label: docs[k].label, done: DONE.includes(docs[k].status), status: docs[k].status }));
    const skills = data?.checks?.find(c => c.key === 'skills');
    const kit = data?.checks?.find(c => c.key === 'kit');
    const kitPaid = Boolean(kit?.done) || (data?.kitOrders || []).some(o => o.paymentStatus === 'Paid' && o.items?.some(i => i.qualifiesForOnboarding));
    return [...list, { key: 'kit', label: 'Partner kit', done: kitPaid, status: kit?.status }, { key: 'skills', label: 'Skills', done: Boolean(skills?.done), status: skills?.status }, { key: 'decision', label: 'Decision', done: data?.application?.state === 'APPROVED' }];
  }, [data]);
  // Start at the first thing that still needs a decision.
  useEffect(() => { if (data && at === null) setAt(Math.max(0, steps.findIndex(s => !s.done))); }, [data, steps, at]);

  if (!data || at === null) return <AdminFrame title="Review application">{error ? <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p> : <p className="flex items-center gap-2 text-sm text-slate-500"><LoaderCircle size={16} className="animate-spin" />Loading…</p>}</AdminFrame>;
  const app = data.application, acc = data.account;
  if (!app) return <AdminFrame title="Review application"><p className="text-sm text-slate-600">This partner has no application to review.</p></AdminFrame>;
  const step = steps[Math.min(at, steps.length - 1)];
  const next = () => setAt(i => Math.min(i + 1, steps.length - 1));
  const open = ['ASM_REVIEW', 'INTERVIEW_SCHEDULED', 'SUPER_ADMIN_REVIEW'].includes(app.state);
  const doneCount = data.checks.filter(c => c.done).length;

  return <AdminFrame title="Review application" subtitle={`${acc.name} · ${app.applicationId || ''}`}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Link to={`/super-admin/service-partners/${id}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D47A1]"><ArrowLeft size={15} />Full profile</Link>
      <StatusBadge tone={doneCount === data.checks.length ? 'green' : 'amber'}>{doneCount} of {data.checks.length} checks done</StatusBadge>
    </div>
    {!open && app.state !== 'APPROVED' && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{app.state === 'DRAFT' ? 'The partner has not submitted E-KYC yet. You can look, but not verify.' : `This application is ${app.stateLabel.toLowerCase()}.`}</p>}
    <nav aria-label="Review steps" className="flex gap-1.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
      {steps.map((s, i) => <button key={s.key} type="button" aria-current={i === at ? 'step' : undefined} onClick={() => setAt(i)} className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${i === at ? 'bg-[#0D47A1] text-white' : s.done ? 'text-emerald-700 hover:bg-emerald-50' : ['Rejected', 'Re-upload Required'].includes(s.status) ? 'text-red-700 hover:bg-red-50' : 'text-slate-600 hover:bg-slate-50'}`}>
        {s.done ? <CheckCircle2 size={14} /> : <span className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] ${i === at ? 'bg-white/20' : 'bg-slate-100'}`}>{i + 1}</span>}{s.label}
      </button>)}
    </nav>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

    {step.key === 'kit' ? <div className="max-w-3xl space-y-4">
      <KitCard data={data} isSuper={isSuper} />
      <button type="button" onClick={next} className="inline-flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-800">Next<ArrowRight size={14} /></button>
    </div> : step.key === 'skills' ? <section className="max-w-3xl space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="flex items-center gap-2 text-lg font-extrabold"><Wrench size={18} className="text-[#0D47A1]" />Skills and service categories</h2>
      <p className="text-sm text-slate-600">Experience: <strong>{app.profile?.experienceYears != null ? `${app.profile.experienceYears}+ years` : '—'}</strong> · Qualification: <strong>{app.profile?.qualification || '—'}</strong>{acc.certifications?.some(c => c.certificateId) ? <> · NCC certificate: <strong>{acc.certifications.filter(c => c.certificateId).map(c => c.name).join(', ')}</strong></> : null}</p>
      {(() => { const cert = data?.checks?.find(c => c.key === 'certification'); return <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 text-sm ${cert?.done ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950' : 'border-blue-100 bg-blue-50/60 text-blue-950'}`}><div className="flex items-center gap-2">{cert?.done ? <CheckCircle2 size={16} className="shrink-0 text-emerald-600" /> : <XCircle size={16} className="shrink-0 text-amber-500" />}<span><strong>NCC Skill Certification:</strong> {cert?.done ? 'Verified' : 'Pending test result approval'}</span></div>{isSuper && <Link to="/super-admin/service-provider-app-customization?tab=skills" className="inline-flex items-center gap-1 text-xs font-bold text-[#0D47A1] hover:underline">View &amp; approve test results<ArrowRight size={13} /></Link>}</div>; })()}
      <SkillsReview key={app.revision} id={id} app={app} canManage={canManage} onSaved={d => { setData(d); next(); }} />
      <button type="button" onClick={next} className="inline-flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-800">Next<ArrowRight size={14} /></button>
    </section>
      : step.key === 'decision' ? <section className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-lg font-extrabold"><ShieldCheck size={18} className="text-[#0D47A1]" />Checks</h2>
          <ul className="grid gap-1.5">{data.checks.map(c => <li key={c.key} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-sm"><span className="flex items-center gap-2">{c.done ? <CheckCircle2 size={15} className="text-emerald-600" /> : <XCircle size={15} className="text-slate-300" />}{c.label}</span><DocStatus status={c.status} /></li>)}</ul>
          {['personal', 'address'].some(k => app.checks?.[k]?.auto) && <p className="text-[11px] text-slate-500">Personal details and Address are verified automatically from the selfie, Aadhaar / PAN and address proof.</p>}
        </div>
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="flex items-center gap-2 text-lg font-extrabold"><ClipboardCheck size={18} className="text-[#0D47A1]" />Decision</h2><Decision key={app.revision} id={id} data={data} isSuper={isSuper} canManage={canManage} onSaved={setData} /></div>
      </section>
        : <DocStep key={`${step.key}-${app.revision}`} id={id} data={data} doc={app.documents[step.key]} editable={canManage && open} onSaved={d => setData(d)} onNext={next} />}
  </AdminFrame>;
}

// The Partner Verification Profile: everything an applicant submitted, each
// document's own check, the approval decision, and (once approved) the
// partner's account, kit and activity — one page per partner.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Headphones, AlertTriangle, ArrowLeft, Ban, CalendarClock, Check, CheckCircle2, ClipboardCheck, Eye, FileText, History, LoaderCircle, MapPin, Package, Send, ShieldCheck, Star, Trash2, UserCheck, Wrench, X, XCircle } from 'lucide-react';
import AdminFrame from '../../components/provider-onboarding/AdminFrame';
import ChangeServiceCityModal from '../../components/super-admin/ChangeServiceCityModal';
import { apiRequest, resolveMediaUrl } from '../../lib/apiClient';
import { useAuth } from '../../context/AuthContext';
import { inputClass, buttonClass, secondaryButtonClass, StatusBadge, Field, Timeline, label as nice } from '../../components/provider-onboarding/shared';
import { DocStatus } from '../../components/partner-application/parts';
import CategoriesCard from '../../components/provider-onboarding/CategoriesCard';
import BrandWorkForm from '../../components/super-admin/partner-warranty/BrandWorkForm';
import PoliceCard from '../../components/provider-onboarding/PoliceCard';

const TABS = [['overview', 'Overview & approval'], ['police', 'Police verification'], ['personal', '01 Personal'], ['address', '02 Address'], ['identity', '03 Identity & KYC'], ['licence', '04 Driving licence'], ['professional', '05 Professional'], ['banking', '06 Banking'], ['additional', '07 Additional'], ['kit', 'Kit & activation'], ['account', 'Account & activity']];
const REVIEW = ['ASM_REVIEW', 'INTERVIEW_SCHEDULED', 'SUPER_ADMIN_REVIEW'];
const date = v => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const dateTime = v => (v ? new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const day = v => (v ? new Date(v).toISOString().slice(0, 10) : '');
const matchTone = v => (v === 'Match' || v === 'Genuine' ? 'green' : v === 'Mismatch' || v === 'Suspicious' ? 'red' : 'slate');

function Info({ items }) {
  return <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">{items.filter(Boolean).map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{k}</dt><dd className="mt-0.5 break-words text-sm text-slate-800">{v || v === 0 ? v : <span className="text-slate-400">Not provided</span>}</dd></div>)}</dl>;
}
function Card({ title, description, icon: Icon, action, children }) {
  return <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4"><div className="flex min-w-0 items-start gap-2.5">{Icon && <Icon size={18} className="mt-0.5 shrink-0 text-[#0D47A1]" />}<div className="min-w-0"><h3 className="text-sm font-bold text-slate-900">{title}</h3>{description && <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>}</div></div>{action}</div><div className="p-5">{children}</div></section>;
}
const fmtAddress = a => (a ? [a.house, a.street, a.village, a.landmark && `near ${a.landmark}`, a.city, a.district, a.state, a.pincode].filter(Boolean).join(', ') : '');

function Viewer({ id, docKey, sides }) {
  const [view, setView] = useState(null), [busy, setBusy] = useState(''), [error, setError] = useState('');
  useEffect(() => () => { if (view?.url?.startsWith('blob:')) URL.revokeObjectURL(view.url); }, [view]);
  async function open(side) {
    setBusy(side); setError('');
    try {
      const res = await apiRequest(`/super-admin/service-partners/${id}/documents/${docKey}/${side}`, { auth: true });
      let url = res.url;
      if (url?.startsWith('data:')) url = URL.createObjectURL(await (await fetch(url)).blob()); else url = resolveMediaUrl(url);
      setView({ url, side, type: res.contentType || (/\.pdf(\?|$)/i.test(url) ? 'application/pdf' : 'image') });
    } catch (e) { setError(e.message); } finally { setBusy(''); }
  }
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">{sides.map(side => <button key={side} type="button" onClick={() => open(side)} disabled={Boolean(busy)} className={secondaryButtonClass} aria-label={`View ${docKey} ${side}`}>{busy === side ? <LoaderCircle size={14} className="animate-spin" /> : <Eye size={14} />}View {side === 'photo' ? 'photo' : side}</button>)}</div>
    {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
    {view && <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100"><div className="flex items-center justify-between px-3 py-1.5 text-xs text-slate-500"><span className="capitalize">{view.side}</span><span className="flex gap-1"><a href={view.url} target="_blank" rel="noreferrer" className="rounded px-2 py-1 font-semibold text-[#0D47A1] hover:bg-white">Open</a><button type="button" onClick={() => setView(null)} className="rounded p-1 hover:bg-white" aria-label="Close preview"><X size={14} /></button></span></div>{view.type === 'application/pdf' ? <iframe title="Document preview" src={view.url} className="h-96 w-full bg-white" /> : <img src={view.url} alt={`${docKey} ${view.side}`} className="mx-auto max-h-96 object-contain" />}</div>}
  </div>;
}

/** One document: preview, what the applicant entered, the officer's check and its history. */
function DocReview({ id, doc, revision, canManage, onSaved, applicant }) {
  const needsHolder = ['pan', 'aadhaar', 'drivingLicence', 'bankProof'].includes(doc.key);
  const needsDob = ['pan', 'aadhaar', 'drivingLicence'].includes(doc.key);
  const [f, setF] = useState({ holderName: doc.details.holderName || '', dob: day(doc.details.dob), vehicleClass: doc.details.vehicleClass || '', issueDate: day(doc.details.issueDate), expiryDate: day(doc.details.expiryDate), issuingAuthority: doc.details.issuingAuthority || '', authenticity: doc.authenticity || 'Not checked', source: doc.source || '', remarks: '', partnerMessage: '' });
  const [busy, setBusy] = useState(''), [error, setError] = useState('');
  const hasFiles = doc.sides.every(s => doc.uploaded.some(u => u.side === s));
  async function act(action) {
    setBusy(action); setError('');
    try {
      const details = { ...(needsHolder ? { holderName: f.holderName } : {}), ...(needsDob ? { dob: f.dob || null } : {}), ...(doc.key === 'drivingLicence' ? { vehicleClass: f.vehicleClass, issueDate: f.issueDate || null, expiryDate: f.expiryDate || null, issuingAuthority: f.issuingAuthority } : {}) };
      onSaved(await apiRequest(`/super-admin/service-partners/${id}/documents/${doc.key}`, { method: 'POST', auth: true, body: { revision, action, details, authenticity: f.authenticity, source: f.source, ...(f.remarks ? { remarks: f.remarks } : {}), ...(f.partnerMessage ? { partnerMessage: f.partnerMessage } : {}) } }));
    } catch (e) { setError(e.message); } finally { setBusy(''); }
  }
  const d = doc.details;
  const entered = [
    d.aadhaarLast4 && ['Aadhaar (last 4 digits)', `XXXX XXXX ${d.aadhaarLast4}`],
    d.number && [doc.key === 'pan' ? 'PAN number' : 'Number', d.number],
    d.proofType && ['Proof type', d.proofType],
    doc.key === 'drivingLicence' && d.vehicleClass && ['Vehicle class (applicant)', d.vehicleClass],
    doc.key === 'drivingLicence' && d.expiryDate && ['Valid till', date(d.expiryDate)],
    doc.key === 'drivingLicence' && d.issuingAuthority && ['Issuing authority', d.issuingAuthority],
  ].filter(Boolean);
  return <Card title={doc.label} icon={FileText} description={doc.required ? 'Mandatory' : 'Optional / only if applicable'} action={<DocStatus status={doc.expired && doc.status === 'Verified' ? 'Expired' : doc.status} />}>
    <div className="grid gap-5 xl:grid-cols-2">
      <div className="min-w-0 space-y-4">
        {hasFiles || doc.uploaded.length ? <Viewer id={id} docKey={doc.key} sides={doc.uploaded.map(u => u.side)} /> : <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Not uploaded yet.</p>}
        {entered.length > 0 && <div className="rounded-xl bg-slate-50 p-3"><p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">Entered by the applicant</p><Info items={entered} /></div>}
        <div className="flex flex-wrap gap-2 text-[11px]"><StatusBadge tone={matchTone(doc.nameMatch)}>Name: {doc.nameMatch}</StatusBadge><StatusBadge tone={matchTone(doc.dobMatch)}>DOB: {doc.dobMatch}</StatusBadge><StatusBadge tone={matchTone(doc.authenticity)}>Authenticity: {doc.authenticity}</StatusBadge></div>
        {doc.status === 'Verified' && <p className="text-xs leading-5 text-emerald-800"><CheckCircle2 size={13} className="mr-1 inline" />Verified by {doc.verifiedByName || 'NCC'} on {dateTime(doc.verifiedAt)} · {doc.source}</p>}
        {doc.partnerMessage && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Told the applicant: {doc.partnerMessage}</p>}
        {doc.remarks && <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600"><strong>Internal remarks:</strong> {doc.remarks}</p>}
        {doc.history.length > 0 && <details className="text-xs"><summary className="cursor-pointer font-semibold text-[#0D47A1]">History ({doc.history.length})</summary><ol className="mt-2 space-y-2">{[...doc.history].reverse().map((h, i) => <li key={i} className="rounded-lg border border-slate-100 p-2"><span className="font-semibold">{h.status}</span> · {dateTime(h.at)}{h.byName ? ` · ${h.byName}` : ''}{h.note && <p className="mt-0.5 text-slate-500">{h.note}</p>}</li>)}</ol></details>}
      </div>
      {canManage && <div className="min-w-0 space-y-3 rounded-xl border border-slate-200 p-4">
        <p className="text-xs font-bold text-slate-700">Verification check</p>
        {needsHolder && <div className="grid gap-3 sm:grid-cols-2"><Field title={`Name on ${doc.key === 'bankProof' ? 'the account' : 'the document'}`}><input className={inputClass} value={f.holderName} onChange={e => setF({ ...f, holderName: e.target.value })} placeholder={doc.key === 'bankProof' ? applicant.bankHolder : applicant.name} /></Field>{needsDob && <Field title="Date of birth on the document"><input type="date" className={inputClass} value={f.dob} onChange={e => setF({ ...f, dob: e.target.value })} /></Field>}</div>}
        {doc.key === 'drivingLicence' && <div className="grid gap-3 sm:grid-cols-2"><Field title="Vehicle class on licence"><input className={inputClass} value={f.vehicleClass} onChange={e => setF({ ...f, vehicleClass: e.target.value })} /></Field><Field title="Issuing authority"><input className={inputClass} value={f.issuingAuthority} onChange={e => setF({ ...f, issuingAuthority: e.target.value })} /></Field><Field title="Issue date"><input type="date" className={inputClass} value={f.issueDate} onChange={e => setF({ ...f, issueDate: e.target.value })} /></Field><Field title="Expiry date"><input type="date" className={inputClass} value={f.expiryDate} onChange={e => setF({ ...f, expiryDate: e.target.value })} /></Field></div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field title="Document authenticity"><select className={inputClass} value={f.authenticity} onChange={e => setF({ ...f, authenticity: e.target.value })}><option>Not checked</option><option>Genuine</option><option>Suspicious</option></select></Field>
          <Field title="How it was verified"><select className={inputClass} value={f.source} onChange={e => setF({ ...f, source: e.target.value })}><option value="">Choose a method</option>{doc.sources.map(s => <option key={s}>{s}</option>)}</select></Field>
        </div>
        {doc.key === 'aadhaar' && <p className="rounded-lg bg-blue-50 p-2.5 text-[11px] leading-5 text-blue-900">Uploaded images alone are not verification. Scan the Secure QR with UIDAI's Aadhaar QR Scanner app, check the Offline e-KYC file with its share code, or use DigiLocker.</p>}
        <p className="text-[11px] leading-5 text-slate-400">Any automatic reading or AI check of a document is only a warning sign, never proof it is genuine.</p>
        <Field title="Internal remarks (not shown to the applicant)"><textarea className={inputClass} rows={2} value={f.remarks} onChange={e => setF({ ...f, remarks: e.target.value })} /></Field>
        <Field title="Message to the applicant (for re-upload or rejection)"><textarea className={inputClass} rows={2} value={f.partnerMessage} onChange={e => setF({ ...f, partnerMessage: e.target.value })} placeholder="e.g. The photo is blurred. Upload a clear copy." /></Field>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-xs font-semibold text-red-700">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass} disabled={Boolean(busy) || !hasFiles} onClick={() => act('verify')}>{busy === 'verify' ? <LoaderCircle size={14} className="animate-spin" /> : <Check size={14} />}Verify</button>
          <button type="button" className={secondaryButtonClass} disabled={Boolean(busy)} onClick={() => act('reupload')}>Request re-upload</button>
          <button type="button" className={`${secondaryButtonClass} !text-red-700`} disabled={Boolean(busy)} onClick={() => act('reject')}>Reject</button>
          {hasFiles && doc.status !== 'Under Review' && <button type="button" className={secondaryButtonClass} disabled={Boolean(busy)} onClick={() => act('under_review')}>Mark under review</button>}
          {['drivingLicence', 'qualification'].includes(doc.key) && <button type="button" className={secondaryButtonClass} disabled={Boolean(busy)} onClick={() => act('not_applicable')}>Not applicable</button>}
          <button type="button" className={secondaryButtonClass} disabled={Boolean(busy) || !f.remarks} onClick={() => act('remark')}>Add remark only</button>
        </div>
      </div>}
    </div>
  </Card>;
}

function CheckReview({ id, check, keyName, title, revision, canManage, onSaved }) {
  const [note, setNote] = useState(''), [busy, setBusy] = useState(''), [error, setError] = useState('');
  async function act(action) { setBusy(action); setError(''); try { onSaved(await apiRequest(`/super-admin/service-partners/${id}/checks/${keyName}`, { method: 'POST', auth: true, body: { revision, action, ...(note ? { note } : {}) } })); setNote(''); } catch (e) { setError(e.message); } finally { setBusy(''); } }
  return <div className="space-y-3 rounded-xl border border-slate-200 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-bold">{title} check</p><DocStatus status={check.status} /></div>
    {check.status !== 'Pending' && <p className="text-xs text-slate-500">{check.status} by {check.byName || 'NCC'} · {dateTime(check.at)}{check.note ? ` · ${check.note}` : ''}</p>}
    {canManage && <><textarea className={inputClass} rows={2} aria-label={`${title} note`} placeholder="Note (required if not accepted)" value={note} onChange={e => setNote(e.target.value)} />
      <div className="flex flex-wrap gap-2"><button type="button" className={buttonClass} disabled={Boolean(busy)} onClick={() => act('verify')}><Check size={14} />{title} verified</button><button type="button" className={`${secondaryButtonClass} !text-red-700`} disabled={Boolean(busy)} onClick={() => act('reject')}>Not accepted</button></div></>}
    {error && <p role="alert" className="text-xs font-semibold text-red-600">{error}</p>}
  </div>;
}

export function SkillsReview({ id, app, canManage, onSaved }) {
  const [rows, setRows] = useState([
    ...app.requestedCategories.map(c => { const d = app.categoryDecisions.find(x => x.category === c.id); return { category: c.id, name: c.name, approved: d?.approved ?? false, reason: d?.reason || '' }; }),
    ...app.categoryDecisions.filter(d => d.added).map(d => ({ category: d.category, name: d.name, approved: d.approved, reason: d.reason, added: true })),
  ]);
  const [listed, setListed] = useState([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function save() { setBusy(true); setError(''); try { onSaved(await apiRequest(`/super-admin/service-partners/${id}/skills`, { method: 'POST', auth: true, body: { revision: app.revision, categoryDecisions: rows.map(({ category, approved, reason }) => ({ category, approved, reason })) } })); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  const open = canManage && REVIEW.includes(app.state);
  useEffect(() => { if (open) apiRequest('/catalog/categories').then(list => setListed(Array.isArray(list) ? list : [])).catch(() => {}); }, [open]);
  const more = listed.filter(c => !rows.some(r => r.category === c.id));
  return <div className="space-y-3">
    {rows.map((r, i) => <div key={r.category} className="grid items-center gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-[10rem_9rem_1fr]">
      <span className="flex items-center gap-2 text-sm font-semibold"><Wrench size={14} className="shrink-0 text-slate-400" /><span>{r.name}{r.added && <span className="block text-[11px] font-semibold text-[#0D47A1]">Added by NCC</span>}</span></span>
      {r.added && open ? <button type="button" className={secondaryButtonClass} aria-label={`Remove ${r.name}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}><X size={14} />Remove</button> : <select className={inputClass} aria-label={`${r.name} decision`} disabled={!open} value={r.approved ? 'yes' : 'no'} onChange={e => setRows(rows.map((x, j) => j === i ? { ...x, approved: e.target.value === 'yes' } : x))}><option value="no">Not approved</option><option value="yes">Approved</option></select>}
      <input className={inputClass} aria-label={`${r.name} reason`} disabled={!open} placeholder="Evidence, e.g. practical test passed" value={r.reason} onChange={e => setRows(rows.map((x, j) => j === i ? { ...x, reason: e.target.value } : x))} />
    </div>)}
    {open && more.length > 0 && <Field title="Add another category for this partner"><select className={`${inputClass} sm:!w-80`} value="" onChange={e => { const c = more.find(x => x.id === e.target.value); if (c) setRows([...rows, { category: c.id, name: c.name, approved: true, reason: 'Added by NCC', added: true }]); }}><option value="">Choose a listed category</option>{more.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
    {app.skillsReviewedAt && <p className="text-xs text-slate-500">Last reviewed {dateTime(app.skillsReviewedAt)}</p>}
    {error && <p role="alert" className="text-xs font-semibold text-red-600">{error}</p>}
    {open && <button type="button" className={buttonClass} disabled={busy} onClick={save}>{busy && <LoaderCircle size={14} className="animate-spin" />}Save skill review</button>}
  </div>;
}

export function Decision({ id, data, isSuper, canManage, onSaved }) {
  const app = data.application;
  const [action, setAction] = useState(''), [reason, setReason] = useState(''), [cats, setCats] = useState(app.approvedCategories.map(c => c.id)), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const paidKit = data.kitOrders.find(o => o.paymentStatus === 'Paid' && o.items?.some(i => i.qualifiesForOnboarding));
  const kitReady = Boolean(paidKit);
  const allDone = data.checks.every(c => c.done || (c.key === 'kit' && kitReady));
  if (!canManage) return <p className="text-sm text-slate-500">You have view-only access.</p>;
  if (app.state === 'DRAFT') return <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">The applicant has not submitted yet. Nothing to decide.</p>;
  if (app.state === 'APPROVED') return <p className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">Approved on {date(app.finalAt)}. {data.account.partnerId ? `Partner ID ${data.account.partnerId}.` : ''}</p>;
  if (['ASM_REJECTED', 'SUPER_ADMIN_REJECTED'].includes(app.state)) return <p className="rounded-xl bg-red-50 p-4 text-sm text-red-800">Rejected on {date(app.rejectedAt)}: {app.decisionReason}</p>;
  const options = [
    REVIEW.includes(app.state) && ['request_correction', 'Request correction', 'The applicant can edit and must resubmit.'],
    !isSuper && ['ASM_REVIEW', 'INTERVIEW_SCHEDULED'].includes(app.state) && ['recommend', 'Recommend for final approval', allDone ? 'All checks are complete.' : 'Finish every check first.'],
    isSuper && REVIEW.includes(app.state) && ['approve', 'Approve application', allDone ? (data.checks.find(c => c.key === 'kit')?.done ? 'Activates the partner, assigns the Partner ID and opens jobs.' : 'Approves the partner now — jobs unlock once NCC marks the kit as delivered.') : 'Blocked until every check is complete.'],
    ['reject', 'Reject application', 'Ends the application. It stays on record under Rejected Applications.'],
  ].filter(Boolean);
  async function go(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { onSaved(await apiRequest(`/super-admin/service-partners/${id}/decision`, { method: 'POST', auth: true, body: { revision: app.revision, action, reason, ...(action === 'approve' ? { approvedCategories: cats } : {}) } })); setAction(''); setReason(''); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return <form onSubmit={go} className="space-y-3">
    {app.state === 'CHANGES_REQUESTED' && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Waiting for the applicant to correct and resubmit.</p>}
    <div className="grid gap-2 sm:grid-cols-2">{options.map(([key, title, hint]) => { const blocked = ['approve', 'recommend'].includes(key) && !allDone; return <label key={key} className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-sm ${action === key ? 'border-[#0D47A1] bg-blue-50/60' : 'border-slate-200'} ${blocked ? 'cursor-not-allowed opacity-50' : ''}`}><input type="radio" name="decision" disabled={blocked} className="mt-0.5 accent-[#0D47A1]" checked={action === key} onChange={() => setAction(key)} /><span><strong className="block">{title}</strong><span className="text-xs text-slate-500">{hint}</span></span></label>; })}</div>
    {action === 'approve' && <fieldset className="rounded-xl bg-slate-50 p-3"><legend className="px-1 text-xs font-bold text-slate-600">Confirm the service categories to activate</legend><div className="mt-1 flex flex-wrap gap-2">{app.approvedCategories.map(c => <label key={c.id} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"><input type="checkbox" className="accent-[#0D47A1]" checked={cats.includes(c.id)} onChange={e => setCats(e.target.checked ? [...cats, c.id] : cats.filter(x => x !== c.id))} />{c.name}</label>)}</div><p className="mt-2 px-1 text-xs text-slate-500">To give another category, add it in the skill review first.</p></fieldset>}
    {action === 'reject' && paidKit && <p className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">This partner has paid ₹{paidKit.total.toLocaleString('en-IN')} for a kit ({paidKit.humanId}). Rejecting does not refund it. Refund it from Kit Payments &amp; Delivery if needed.</p>}
    {action && <Field title={action === 'approve' ? 'Approval note (sent to the partner)' : 'Reason (sent to the applicant and kept in history)'}><textarea className={inputClass} rows={3} required minLength={3} value={reason} onChange={e => setReason(e.target.value)} /></Field>}
    {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {action && <button className={action === 'reject' ? `${buttonClass} !bg-red-600 hover:!bg-red-700` : buttonClass} disabled={busy}>{busy ? <LoaderCircle size={15} className="animate-spin" /> : <Send size={15} />}Confirm: {options.find(o => o[0] === action)?.[1]}</button>}
  </form>;
}

/** Step 3: the partner's kit. Shared by the profile and the one-by-one review. */
export function KitCard({ data, isSuper }) {
  return <Card title="Partner kit" icon={Package} description="Ordered after E-KYC is verified. Once paid, onboarding and final approval can continue — jobs unlock automatically once NCC marks the kit as delivered.">
    <div className="mb-4 flex flex-wrap gap-2">{data.application && data.application.state !== 'APPROVED' ? <DocStatus status={data.checks.find(c => c.key === 'kit')?.status} /> : data.eligibility.eligible ? <StatusBadge tone="green">Eligible for jobs</StatusBadge> : data.eligibility.reasons.map(r => <StatusBadge key={r} tone="slate">{nice(r)}</StatusBadge>)}</div>
    {data.kitOrders.length ? <ul className="space-y-3">{data.kitOrders.map(o => <li key={o.id} className="rounded-xl border border-slate-200 p-3 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{o.humanId}</strong><span className="flex gap-1.5"><StatusBadge tone={o.paymentStatus === 'Paid' ? 'green' : 'amber'}>{nice(o.paymentStatus)}</StatusBadge><StatusBadge>{nice(o.status)}</StatusBadge></span></div><p className="mt-1 text-xs text-slate-500">{o.items.map(i => `${i.name} × ${i.quantity}`).join(', ')} · {date(o.createdAt)}{o.receiptVerifiedAt ? ` · delivery confirmed ${date(o.receiptVerifiedAt)}` : ''}</p></li>)}</ul> : <p className="text-sm text-slate-500">{['Verified', 'Not required'].includes(data.ekyc?.status || 'Not required') ? 'No kit ordered yet. The partner can order it from their app.' : 'The partner can order the kit once their E-KYC is verified.'}</p>}
    {isSuper && <Link to="/super-admin/provider-kit-orders" className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-[#0D47A1]">Open Kit Payments &amp; Delivery →</Link>}
  </Card>;
}

function Interview({ id, app, canManage, onSaved }) {
  const [at, setAt] = useState(''), [notes, setNotes] = useState(app.interviewNotes || ''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  if (!REVIEW.includes(app.state) || !canManage) return app.interviewAt || app.interviewNotes ? <Info items={[['Interview', dateTime(app.interviewAt)], ['Notes', app.interviewNotes]]} /> : <p className="text-sm text-slate-500">No interview recorded.</p>;
  async function save() { setBusy(true); setError(''); try { onSaved(await apiRequest(`/super-admin/service-partners/${id}/interview`, { method: 'POST', auth: true, body: { revision: app.revision, ...(at ? { interviewAt: new Date(at).toISOString() } : {}), ...(notes ? { notes } : {}) } })); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  return <div className="space-y-3">
    {app.interviewAt && <p className="text-xs text-slate-500">Scheduled: {dateTime(app.interviewAt)}</p>}
    <div className="grid gap-3 sm:grid-cols-2"><Field title="Interview date and time"><input type="datetime-local" className={inputClass} value={at} onChange={e => setAt(e.target.value)} /></Field><Field title="Interview notes (internal)"><textarea className={inputClass} rows={2} value={notes} onChange={e => setNotes(e.target.value)} /></Field></div>
    {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
    <button type="button" className={secondaryButtonClass} disabled={busy || (!at && !notes)} onClick={save}><CalendarClock size={14} />Save interview</button>
  </div>;
}

function AccountTab({ data, isSuper, canManage, reload, onSaved }) {
  const acc = data.account;
  const navigate = useNavigate();
  const [activity, setActivity] = useState([]), [reviews, setReviews] = useState([]), [city, setCity] = useState(false), [busy, setBusy] = useState(''), [msg, setMsg] = useState('');
  useEffect(() => {
    apiRequest(`/service-requests?serviceProvider=${acc.id}&limit=5&sort=-createdAt`, { auth: true }).then(r => setActivity(Array.isArray(r) ? r : [])).catch(() => {});
    apiRequest(`/reviews/service-providers/${acc.id}?limit=5&sort=-createdAt`).then(r => setReviews(Array.isArray(r) ? r : [])).catch(() => {});
  }, [acc.id]);
  async function status(next) { setBusy(next); setMsg(''); try { await apiRequest(`/super-admin/service-providers/${acc.id}/status`, { method: 'PATCH', auth: true, body: { status: next } }); await reload(); setMsg(next === 'Inactive' ? 'Partner suspended. They are offline and get no new jobs.' : 'Partner reactivated.'); } catch (e) { setMsg(e.message); } finally { setBusy(''); } }
  async function cash() {
    const answer = window.prompt(`${acc.name} is holding ₹${acc.cashInHand.toLocaleString('en-IN')} of customer cash. How much did they hand over (₹)?`, String(acc.cashInHand));
    if (answer === null) return;
    const amount = Number(answer); if (!(amount > 0)) { setMsg('Enter an amount greater than zero'); return; }
    try { const saved = await apiRequest(`/super-admin/service-providers/${acc.id}/cash-remittance`, { method: 'POST', auth: true, body: { amount } }); await reload(); setMsg(`Recorded ₹${amount.toLocaleString('en-IN')}. ₹${saved.cashInHand.toLocaleString('en-IN')} still with the partner.`); } catch (e) { setMsg(e.message); }
  }
  async function remove() { if (!window.confirm(`Delete ${acc.name} permanently? This cannot be undone.`)) return; try { await apiRequest(`/super-admin/service-providers/${acc.id}`, { method: 'DELETE', auth: true }); navigate('/super-admin/service-partners'); } catch (e) { setMsg(e.message); } }
  const approved = ['Active', 'Inactive'].includes(acc.partnerStatus);
  return <div className="space-y-5">
    {city && <ChangeServiceCityModal provider={{ id: acc.id, name: acc.name, city: acc.city, cityId: acc.cityId }} onClose={() => setCity(false)} onChanged={async updated => { setCity(false); await reload(); setMsg(`${acc.name} now serves ${updated?.city?.name || updated?.serviceCityName || 'the new city'}.`); }} />}
    <Card title="Account" icon={UserCheck} action={canManage && approved && <div className="flex gap-2">{acc.status === 'Active' ? <button className={`${secondaryButtonClass} !text-red-700`} disabled={Boolean(busy)} onClick={() => status('Inactive')}><Ban size={14} />Suspend</button> : <button className={buttonClass} disabled={Boolean(busy)} onClick={() => status('Active')}><Check size={14} />Reactivate</button>}</div>}>
      <Info items={[['Account status', acc.status], ['Availability', acc.availability], ['Operating city', <span key="c">{acc.city || '—'}{isSuper && <button className="ml-2 text-xs font-bold text-[#0D47A1]" onClick={() => setCity(true)}>Change</button>}</span>], ['Joined', date(acc.joinedAt)], ['Login', acc.userStatus]]} />
      {!approved && <p className="mt-4 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">Suspend and reactivate become available after approval.</p>}
      {msg && <p role="status" className="mt-4 rounded-xl bg-blue-50 p-3 text-sm text-blue-900">{msg}</p>}
    </Card>
    {approved && <CategoriesCard id={acc.id} data={data} isSuper={isSuper} onSaved={onSaved} />}
    {approved && isSuper && <Card title="Brand work (B2B)" icon={ShieldCheck} description="Brand jobs go only to partners assigned to that brand and category, nearest first: within 10 km, then 15, then 20."><BrandWorkForm id={acc.id} refreshKey={(acc.categories || []).map(c => c.id).join()} /></Card>}
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[['Completed jobs', acc.completedJobs || 0], ['Active jobs', acc.activeJobs || 0], ['Rating', `${acc.rating || 0} / 5`], ['Trust score', `${acc.trustScore || 0}%`]].map(([k, v]) => <div key={k} className="rounded-2xl border border-slate-200 bg-white p-4 text-center shadow-sm"><p className="text-xs text-slate-500">{k}</p><p className="mt-1 text-xl font-extrabold">{v}</p></div>)}</div>
    {isSuper && <div className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${acc.cashInHand > 0 ? 'border-amber-200 bg-amber-50' : 'border-slate-200 bg-white'}`}><div><p className="text-xs text-slate-500">Customer cash held by this partner</p><p className="mt-1 text-2xl font-bold">₹{(acc.cashInHand || 0).toLocaleString('en-IN')}</p></div>{acc.cashInHand > 0 && <button className={buttonClass} onClick={cash}>Record hand-over</button>}</div>}
    <div className="grid gap-5 xl:grid-cols-2">
      <Card title="Recent service activity" icon={ClipboardCheck}>{activity.length ? <ul className="divide-y divide-slate-100">{activity.map(r => <li key={r.id} className="flex items-center justify-between gap-3 py-2.5 text-sm"><span><strong className="block text-slate-800">{r.category || 'Service request'}</strong><span className="text-xs text-slate-400">{r.humanId} · {date(r.createdAt)}</span></span><StatusBadge tone={r.status === 'Closed' ? 'green' : r.status === 'Cancelled' ? 'red' : 'amber'}>{r.status}</StatusBadge></li>)}</ul> : <p className="text-sm text-slate-400">No service activity yet.</p>}</Card>
      <Card title="Latest customer reviews" icon={Star}>{reviews.length ? <ul className="space-y-3">{reviews.map(r => <li key={r.id} className="text-sm"><span className="font-semibold">{r.user?.name || 'A customer'}</span> · {'★'.repeat(r.technicianRating ?? r.rating ?? 0)}{r.comment && <p className="text-xs italic text-slate-500">“{r.comment}”</p>}</li>)}</ul> : <p className="text-sm text-slate-400">No reviews yet.</p>}</Card>
    </div>
    {isSuper && !data.application && <button className={`${secondaryButtonClass} !text-red-700`} onClick={remove}><Trash2 size={14} />Delete this partner</button>}
  </div>;
}

const OUTCOMES = ['Called – will complete E-KYC', 'Called – no answer', 'Call back later', 'Helped complete E-KYC', 'Documents not available yet', 'Not interested', 'Wrong number', 'Other'];
const ekycTone = { Verified: 'green', 'Correction needed': 'red', Rejected: 'red', Submitted: 'blue', 'Under verification': 'blue', 'In progress': 'amber', 'Not started': 'slate' };

/** E-KYC follow-up: requests, the helping executive, and every call. */
function EkycCard({ id, data, canHelp, onSaved }) {
  const e = data.ekyc, app = data.application, open = ['DRAFT', 'CHANGES_REQUESTED'].includes(app.state);
  const [assignees, setAssignees] = useState([]), [assignee, setAssignee] = useState(e.assignedTo || ''), [f, setF] = useState({ outcome: '', note: '', nextAt: '' }), [busy, setBusy] = useState(''), [error, setError] = useState(''), [msg, setMsg] = useState('');
  useEffect(() => { if (canHelp) apiRequest('/super-admin/service-partners/ekyc/assignees', { auth: true }).then(setAssignees).catch(() => {}); }, [canHelp]);
  async function run(kind, path, body, done) { setBusy(kind); setError(''); setMsg(''); try { onSaved(await apiRequest(`/super-admin/service-partners/${id}/ekyc/${path}`, { method: 'POST', auth: true, body })); if (done) setMsg(done); } catch (err) { setError(err.message); } finally { setBusy(''); } }
  return <Card title="E-KYC and follow-up" icon={Headphones} description="Registered partners complete E-KYC themselves or with an onboarding executive's help." action={<StatusBadge tone={ekycTone[e.status] || 'slate'}>{e.status}</StatusBadge>}>
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600">
        <span><strong>{e.requestCount}</strong> request{e.requestCount === 1 ? '' : 's'} sent{e.lastRequestAt ? `, last ${dateTime(e.lastRequestAt)}` : ''}</span>
        <span>Helper: <strong>{e.assignedName || 'not assigned'}</strong></span>
        {e.nextFollowUpAt && <span>Next follow-up: <strong className={new Date(e.nextFollowUpAt) < new Date() ? 'text-red-700' : ''}>{dateTime(e.nextFollowUpAt)}</strong></span>}
        {e.needsCall && <StatusBadge tone="red">Call needed: no E-KYC after 3 reminders</StatusBadge>}
      </div>
      {canHelp && open && <div className="flex flex-wrap gap-2">
        <button type="button" className={secondaryButtonClass} disabled={Boolean(busy)} onClick={() => run('request', 'request', {}, 'E-KYC request sent to the partner (app notification and SMS).')}>{busy === 'request' ? <LoaderCircle size={14} className="animate-spin" /> : <Send size={14} />}Send E-KYC request</button>
        <Link to={`/super-admin/service-partners/${id}/ekyc`} className={buttonClass}><Headphones size={14} />Fill E-KYC for the partner</Link>
      </div>}
      {canHelp && <div className="flex flex-wrap items-end gap-2">
        <Field title="Onboarding executive helping this partner"><select className={`${inputClass} sm:!w-80`} value={assignee} onChange={ev => setAssignee(ev.target.value)}><option value="">Not assigned</option>{assignees.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}</select></Field>
        <button type="button" className={secondaryButtonClass} disabled={Boolean(busy) || assignee === (e.assignedTo || '')} onClick={() => run('assign', 'assign', { userId: assignee || null }, assignee ? 'Assigned. They have been notified.' : 'Helper removed.')}>Save</button>
      </div>}
      {canHelp && open && <form className="space-y-3 rounded-xl border border-slate-200 p-3" onSubmit={ev => { ev.preventDefault(); run('follow', 'follow-ups', { outcome: f.outcome, ...(f.note ? { note: f.note } : {}), ...(f.nextAt ? { nextAt: new Date(f.nextAt).toISOString() } : {}) }, 'Follow-up saved.'); setF({ outcome: '', note: '', nextAt: '' }); }}>
        <p className="text-xs font-bold text-slate-700">Log a follow-up</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field title="What happened"><select className={inputClass} required value={f.outcome} onChange={ev => setF({ ...f, outcome: ev.target.value })}><option value="">Choose</option>{OUTCOMES.map(o => <option key={o}>{o}</option>)}</select></Field>
          <Field title="Note"><input className={inputClass} value={f.note} onChange={ev => setF({ ...f, note: ev.target.value })} placeholder="e.g. Will send PAN photo tonight" /></Field>
          <Field title="Next follow-up"><input type="datetime-local" className={inputClass} value={f.nextAt} onChange={ev => setF({ ...f, nextAt: ev.target.value })} /></Field>
        </div>
        <button className={buttonClass} disabled={Boolean(busy) || !f.outcome}>Save follow-up</button>
      </form>}
      {msg && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">{msg}</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-700">{error}</p>}
      {(e.followUps.length > 0 || e.requests.length > 0) && <details className="text-xs" open={e.followUps.length > 0}><summary className="cursor-pointer font-semibold text-[#0D47A1]">Follow-up log ({e.followUps.length} call{e.followUps.length === 1 ? '' : 's'}, {e.requests.length} request{e.requests.length === 1 ? '' : 's'})</summary>
        <ol className="mt-2 space-y-2">{[...e.followUps.map(x => ({ ...x, kind: 'call' })), ...e.requests.map(x => ({ ...x, kind: 'request' }))].sort((a, b) => new Date(b.at) - new Date(a.at)).map((x, i) => <li key={i} className="rounded-lg border border-slate-100 p-2"><strong>{x.kind === 'call' ? x.outcome : x.channel === 'auto' ? 'Automatic E-KYC request' : 'E-KYC request sent'}</strong> · {dateTime(x.at)}{x.byName ? ` · ${x.byName}` : ''}{x.note && <p className="mt-0.5 text-slate-500">{x.note}</p>}{x.nextAt && <p className="mt-0.5 text-slate-500">Next follow-up {dateTime(x.nextAt)}</p>}</li>)}</ol>
      </details>}
    </div>
  </Card>;
}

export default function PartnerProfile() {
  const { id } = useParams(), [query] = useSearchParams();
  const { user } = useAuth();
  const isSuper = user?.role === 'super_admin';
  const isExec = user?.role === 'onboarding_executive';
  const canManage = !isExec && (isSuper || Boolean(user?.permissions?.includes('techs:manage')));
  const canHelp = isExec || canManage;
  const [data, setData] = useState(null), [error, setError] = useState(''), [tab, setTab] = useState(() => (TABS.some(([k]) => k === query.get('tab')) ? query.get('tab') : 'overview')), [selfie, setSelfie] = useState('');
  const load = useCallback(async () => { try { setData(await apiRequest(`/super-admin/service-partners/${id}`, { auth: true })); setError(''); } catch (e) { setError(e.message); } }, [id]);
  useEffect(() => { load(); }, [load]);
  const hasSelfie = Boolean(data?.application?.documents?.selfie?.uploaded?.length);
  useEffect(() => {
    if (!hasSelfie) return undefined;
    let url = '';
    apiRequest(`/super-admin/service-partners/${id}/documents/selfie/photo`, { auth: true }).then(async res => { url = res.url?.startsWith('data:') ? URL.createObjectURL(await (await fetch(res.url)).blob()) : resolveMediaUrl(res.url); setSelfie(url); }).catch(() => {});
    return () => { if (url.startsWith('blob:')) URL.revokeObjectURL(url); };
  }, [id, hasSelfie]);
  const saved = next => { setData(next); setError(''); };

  if (!data) return <AdminFrame title="Partner Verification Profile">{error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p> : <p className="flex items-center gap-2 text-sm text-slate-500"><LoaderCircle size={16} className="animate-spin" />Loading…</p>}</AdminFrame>;
  const acc = data.account, app = data.application, p = app?.profile || {};
  const docs = app?.documents || {};
  const docProps = { id, revision: app?.revision, canManage: canManage && Boolean(app) && !['DRAFT', 'ASM_REJECTED', 'SUPER_ADMIN_REJECTED'].includes(app?.state), onSaved: saved, applicant: { name: acc.name, bankHolder: p.bank?.holderName } };
  const visibleTabs = TABS.filter(([k]) => (app || ['overview', 'kit', 'police', 'account'].includes(k)) && (k !== 'police' || data.police));

  return <AdminFrame title="Partner Verification Profile" subtitle={app?.applicationId || acc.humanId}>
    <Link to={isExec ? '/super-admin/service-partners?tab=incomplete&assignee=me' : '/super-admin/service-partners'} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D47A1]"><ArrowLeft size={15} />Service Partner Management</Link>
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-4 bg-gradient-to-r from-[#0D47A1] to-[#1565C0] p-5 text-white">
        <div className="flex h-20 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/15 text-xl font-extrabold ring-1 ring-white/30">{selfie ? <img src={selfie} alt={`${acc.name} selfie`} className="h-full w-full object-cover" /> : acc.name?.split(' ').map(n => n[0]).slice(0, 2).join('')}</div>
        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h1 className="text-2xl font-extrabold tracking-tight">{acc.name}</h1><span className="rounded-md bg-[#FFD100] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#0D47A1]">{acc.partnerStatus === 'Incomplete' ? 'E-KYC pending' : acc.partnerStatus}</span></div>
          <p className="mt-1 text-xs text-blue-100">{acc.partnerId ? <>Partner ID <strong className="text-white">{acc.partnerId}</strong> · </> : null}{app?.applicationId ? <>Application <strong className="text-white">{app.applicationId}</strong> · </> : null}{app?.stateLabel || (acc.legacyExemption ? 'Joined before applications' : '')}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-blue-100"><span><MapPin size={12} className="mr-1 inline" />{acc.city || 'No city'}</span><span>Assigned to: <strong className="text-white">{data.asm ? `${data.asm.name} (ASM)` : 'Super Admin queue'}</strong></span><span>Applied {date(app?.submittedAt || acc.createdAt)}</span></p></div>
        {canManage && app && REVIEW.includes(app.state) && <Link to={`/super-admin/service-partners/${id}/review`} className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#FFD100] px-4 py-2.5 text-sm font-extrabold text-[#0D47A1] shadow hover:bg-yellow-300"><ClipboardCheck size={16} />Review application</Link>}
      </div>
      {data.duplicates?.length > 0 && <div className="flex gap-2 border-t border-red-100 bg-red-50 px-5 py-3 text-sm text-red-800"><AlertTriangle size={17} className="shrink-0" /><span>Possible duplicate: {data.duplicates.map((d, i) => <span key={i}>{i > 0 && '; '}{d.label} as <Link className="font-bold underline" to={`/super-admin/service-partners/${d.id}`}>{d.name} ({d.applicationId || 'partner'})</Link></span>)}</span></div>}
      <nav className="flex gap-1 overflow-x-auto border-t border-slate-100 px-3" role="tablist">{visibleTabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`shrink-0 border-b-2 px-3 py-3 text-xs font-bold ${tab === k ? 'border-[#0D47A1] text-[#0D47A1]' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{l}</button>)}</nav>
    </section>
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>}

    {tab === 'overview' && (app ? <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-5">
        {data.ekyc && <EkycCard key={app.revision} id={id} data={data} canHelp={canHelp} onSaved={saved} />}
        <Card title="Mandatory checks" description="Final approval stays blocked until every check is complete." icon={ShieldCheck} action={<StatusBadge tone={data.checks.every(c => c.done) ? 'green' : 'amber'}>{data.checks.filter(c => c.done).length} of {data.checks.length} done</StatusBadge>}>
          <ul className="grid gap-2 sm:grid-cols-2">{data.checks.map(c => { const go = { personal: 'personal', mobile: 'personal', email: 'personal', selfie: 'identity', aadhaar: 'identity', pan: 'identity', address: 'address', drivingLicence: 'licence', bank: 'banking', skills: 'professional', certification: 'professional', agreement: 'additional', kit: 'kit' }[c.key]; return <li key={c.key}><button type="button" onClick={() => setTab(go)} className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-left text-sm hover:border-blue-200"><span className="flex items-center gap-2">{c.done ? <CheckCircle2 size={16} className="text-emerald-600" /> : <XCircle size={16} className="text-slate-300" />}{c.label}</span><DocStatus status={c.status} /></button></li>; })}</ul>
          {data.missing.length > 0 && <div className="mt-4 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900"><strong>Not yet filled by the applicant:</strong> {data.missing.map(m => m.label).join(', ')}. {REVIEW.includes(app.state) ? 'Use “Request correction” so they can complete it.' : ''}</div>}
        </Card>
        <Card title="Decision" icon={ClipboardCheck} description={isSuper ? 'Only a Super Admin can give final approval.' : 'Area managers verify and recommend. A Super Admin gives the final approval.'}><Decision key={app.revision} id={id} data={data} isSuper={isSuper} canManage={canManage} onSaved={saved} /></Card>
        <Card title="Interview (optional)" icon={CalendarClock} description="An extra check by the area manager. It does not change the application stage."><Interview key={app.revision} id={id} app={app} canManage={canManage} onSaved={saved} /></Card>
      </div>
      <aside className="min-w-0 space-y-5">
        <Card title="Application" icon={FileText}><Info items={[['Stage', app.stateLabel], ['Registered', date(app.createdAt)], ['Submitted', date(app.submittedAt)], ['Recommended', app.recommendedAt && date(app.recommendedAt)], ['Approved', app.finalAt && date(app.finalAt)], ['Assigned ASM', data.asm?.name || 'Super Admin queue']]} /></Card>
        <Card title="Application history" icon={History}><Timeline events={app.events} /></Card>
      </aside>
    </div> : <Card title="No application on record" icon={FileText}><p className="text-sm text-slate-600">{acc.name} joined before the partner application existed{acc.legacyExemption?.reason ? ` (${acc.legacyExemption.reason})` : ''}. Their account is managed under “Account & activity”.</p></Card>)}

    {tab === 'personal' && app && <div className="space-y-5">
      <Card title="01 · Personal information" icon={UserCheck}><Info items={[['Full name', acc.name], ["Father's name", p.fatherName], ['Date of birth', date(p.dob)], ['Gender', p.gender], ['Mobile', <span key="m">{acc.phone} {p.mobileVerifiedAt ? <StatusBadge tone="green">OTP verified</StatusBadge> : <StatusBadge tone="amber">Not verified</StatusBadge>}</span>], ['Email', <span key="e">{acc.email || '—'} {p.emailVerifiedAt ? <StatusBadge tone="green">OTP verified</StatusBadge> : <StatusBadge tone="amber">Not verified</StatusBadge>}</span>]]} /><div className="mt-5"><CheckReview {...docProps} keyName="personal" title="Personal details" check={app.checks.personal} /></div></Card>
      <DocReview {...docProps} doc={docs.selfie} />
    </div>}
    {tab === 'address' && app && <div className="space-y-5">
      <Card title="02 · Address information" icon={MapPin}><Info items={[['Current address', fmtAddress(p.currentAddress)], ['Permanent address', p.sameAsCurrent ? 'Same as current address' : fmtAddress(p.permanentAddress)], ['Operating city / territory', [acc.city, acc.state].filter(Boolean).join(', ')], ['PIN code', p.currentAddress?.pincode], ['District', p.currentAddress?.district]]} /><div className="mt-5"><CheckReview {...docProps} keyName="address" title="Address" check={app.checks.address} /></div></Card>
      <DocReview {...docProps} doc={docs.addressProof} />
    </div>}
    {tab === 'identity' && app && <div className="space-y-5"><DocReview {...docProps} doc={docs.aadhaar} /><DocReview {...docProps} doc={docs.pan} /><DocReview {...docProps} doc={docs.selfie} /></div>}
    {tab === 'licence' && app && <div className="space-y-5"><Card title="04 · Driving licence" icon={FileText}><Info items={[['Rides to customers', p.fieldRole === false ? 'No (works without a vehicle)' : 'Yes'], ['Licence number', app.licenceNumber], ['Vehicle class', docs.drivingLicence.details.vehicleClass], ['Issue date', date(docs.drivingLicence.details.issueDate)], ['Expiry date', date(docs.drivingLicence.details.expiryDate)], ['Issuing authority', docs.drivingLicence.details.issuingAuthority]]} /></Card><DocReview {...docProps} doc={docs.drivingLicence} /></div>}
    {tab === 'professional' && app && <div className="space-y-5">
      <Card title="05 · Professional details" icon={Wrench}><Info items={[['Total experience', p.experienceYears != null ? `${p.experienceYears} years` : ''], ['Previous company / service centre', p.previousCompany], ['Technical qualification', p.qualification], ['Certifications', p.certifications], ['Service categories requested', app.requestedCategories.map(c => c.name).join(', ')], ['Product-wise skills', p.productSkills?.join(', ')], ['Brand experience', p.brands?.join(', ')], ['Languages', p.languages?.join(', ')], ['NCC Academy certification', acc.certifications?.filter(c => c.certificateId).map(c => `${c.name} (${c.certificateId})`).join(', ') || 'None yet']]} /></Card>
      {app.state === 'APPROVED' ? <CategoriesCard id={id} data={data} isSuper={isSuper} onSaved={saved} /> : <Card title="Skill verification" icon={ShieldCheck} description="Decide each category the partner asked for, and add others if needed. Only approved ones become available for jobs. Identity approval is separate from skill certification in the NCC Academy."><SkillsReview key={app.revision} id={id} app={app} canManage={canManage} onSaved={saved} /></Card>}
      <DocReview {...docProps} doc={docs.qualification} />
    </div>}
    {tab === 'banking' && app && <div className="space-y-5"><Card title="06 · Banking information" icon={FileText}><Info items={[['Account holder', p.bank?.holderName], ['Bank', p.bank?.bankName], ['Account number', p.bank?.accountMasked], ['IFSC', p.bank?.ifsc]]} /></Card><DocReview {...docProps} doc={docs.bankProof} /></div>}
    {tab === 'additional' && app && <div className="space-y-5">
      <Card title="07 · Additional information" icon={FileText}><Info items={[['Emergency contact', p.emergencyContact?.name && `${p.emergencyContact.name} (${p.emergencyContact.relation}) · ${p.emergencyContact.phone}`], ['References', p.references?.map(r => `${r.name} · ${r.phone}${r.relation ? ` (${r.relation})` : ''}`).join('; ')], ['Partner agreement', p.consents?.agreement && `Accepted ${dateTime(p.consents.agreement)}`], ['Terms & conditions', p.consents?.terms && `Accepted ${dateTime(p.consents.terms)}`], ['Privacy / data consent', p.consents?.privacy && `Accepted ${dateTime(p.consents.privacy)}`], ['Declaration', p.consents?.declaration && `Accepted ${dateTime(p.consents.declaration)}`], ['Consent version', p.consents?.version], ['Registration date', date(app.createdAt)], ['Assigned area manager', data.asm ? `${data.asm.name}${data.asm.phone ? ` · ${data.asm.phone}` : ''}` : 'None (Super Admin queue)']]} /></Card>
      <Card title="Application history" icon={History}><Timeline events={app.events} /></Card>
    </div>}
    {tab === 'kit' && <KitCard data={data} isSuper={isSuper} />}
    {tab === 'police' && data.police && <PoliceCard id={id} data={data} canManage={canManage} onSaved={saved} reload={load} />}
    {tab === 'account' && <AccountTab data={data} isSuper={isSuper} canManage={canManage} reload={load} onSaved={saved} />}
  </AdminFrame>;
}

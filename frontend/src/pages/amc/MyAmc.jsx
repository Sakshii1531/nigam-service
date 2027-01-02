// My AMC: the customer's AMCs (separate from NCC Shield in "My protection plans").
//   /amc/my       list
//   /amc/my/:id   one AMC: where it is, book a visit, the first-visit check, history
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarCheck, ClipboardList, Download, History, Plus, RefreshCw, ShieldCheck, Wrench } from 'lucide-react';
import { apiRequest, resolveMediaUrl } from '../../lib/apiClient';
import { useAuth } from '../../context/AuthContext';
import CustomerBottomNav from '../../components/CustomerBottomNav';
import { AGE, Inclusion, Progress, StageChip, blueBtn, bookFirstVisit, card, dateOf, inclusions, money, yellowBtn } from './amcShared';

const NEXT = {
  'Payment pending': 'Finish the payment to confirm your AMC.',
  'Book first visit': 'Book your first visit. The technician checks the appliance and your AMC starts that day.',
  'First visit booked': 'Your first visit is booked. Your AMC starts on that visit.',
  Active: 'Book a service whenever it is due or something goes wrong.',
  'Expiring Soon': 'Your AMC is expiring soon. Renew early — your new validity starts after your current expiry date.',
  'Not accepted': 'Our technician could not accept the appliance for AMC.',
  'Visits used': 'All visits in this AMC are used. Renew to continue covered maintenance.',
  Expired: 'This AMC has ended. Renew anytime to reactivate protection.',
};

function Frame({ title, back, children }) {
  const navigate = useNavigate();
  return <main className="min-h-screen bg-[#f4f7fc] pb-28"><div className="mx-auto max-w-3xl px-4 py-5 sm:px-6">
    <button onClick={() => navigate(back)} className="mb-3 flex min-h-10 items-center gap-2 text-sm font-bold text-slate-500"><ArrowLeft size={18} />Back</button>
    <h1 className="text-2xl font-extrabold text-slate-900">{title}</h1>
    {children}
  </div><CustomerBottomNav activePage="buy" /></main>;
}

function List() {
  const navigate = useNavigate(), { user } = useAuth();
  const [rows, setRows] = useState(null), [error, setError] = useState('');
  useEffect(() => { if (user) apiRequest('/amc/mine', { auth: true }).then(setRows).catch((e) => { setRows([]); setError(e.message); }); }, [user]);
  if (!user) return <Frame title="My AMC" back="/buy"><section className={`${card} mt-5 text-center`}><p className="font-bold">Sign in to see your AMCs</p><button onClick={() => navigate('/login', { state: { from: '/amc/my' } })} className={`${blueBtn} mt-4`}>Sign in</button></section></Frame>;
  return <Frame title="My AMC" back="/buy">
    <p className="mt-1 text-sm text-slate-500">Annual maintenance for your appliances. NCC Shield plans are under <button onClick={() => navigate('/protection-plans')} className="font-bold text-[#1b5197] underline">My protection plans</button>.</p>
    {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {!rows ? <p className={`${card} mt-5`}>Loading…</p> : !rows.length ? <section className={`${card} mt-5 text-center`}><Wrench size={36} className="mx-auto text-[#1b5197]" /><p className="mt-3 font-extrabold">No AMC yet</p><p className="mt-1 text-sm text-slate-500">Keep your AC, RO and other appliances serviced all year.</p><button onClick={() => navigate('/amc')} className={`${yellowBtn} mt-4`}>Buy an AMC</button></section>
      : <div className="mt-5 space-y-3">{rows.map((r) => <button key={r.id} onClick={() => navigate(`/amc/my/${r.id}`)} className={`${card} block w-full text-left transition hover:border-blue-300`}>
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-extrabold text-slate-900">{r.plan?.name || 'AMC'}{r.isRenewal && <span className="ml-2 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">Renewed</span>}</p><p className="mt-1 text-xs text-slate-500">{[r.brand, r.applianceCategory].filter(Boolean).join(' ') || 'Appliance'} · {r.units} {r.units === 1 ? 'appliance' : 'appliances'} · {r.number}</p></div><StageChip stage={r.stage} /></div>
        <p className="mt-3 text-sm text-slate-600">{['Active', 'Expiring Soon'].includes(r.stage) ? `${r.visitsRemaining} of ${r.visitsTotal} visits left · until ${dateOf(r.expiryDate)}${r.daysToExpiry != null && r.stage === 'Expiring Soon' ? ` (${Math.max(1, r.daysToExpiry)}d left)` : ''}` : NEXT[r.stage] || r.stage}</p>
        {r.canRenew && <span className="mt-2 inline-flex items-center gap-1 text-xs font-extrabold text-[#1b5197]"><RefreshCw size={12} />Eligible for renewal</span>}
      </button>)}
        <button onClick={() => navigate('/amc')} className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 p-4 text-sm font-bold text-[#1b5197]"><Plus size={16} />Buy another AMC</button>
      </div>}
  </Frame>;
}

function Detail() {
  const { id } = useParams(), navigate = useNavigate();
  const [a, setA] = useState(null), [error, setError] = useState('');
  const [renewBusy, setRenewBusy] = useState(false), [renewErr, setRenewErr] = useState(''), [discontinued, setDiscontinued] = useState(false);
  useEffect(() => { apiRequest(`/amc/mine/${id}`, { auth: true }).then(setA).catch((e) => setError(e.message)); }, [id]);
  async function handleRenew() {
    setRenewBusy(true); setRenewErr(''); setDiscontinued(false);
    try {
      const next = await apiRequest(`/amc/mine/${id}/renew`, { method: 'POST', auth: true, silentError: true, body: {} });
      navigate(next.paid ? `/amc/my/${next.id}` : `/amc/order/${next.id}`);
    } catch (e) {
      setRenewErr(e.message || 'Could not start renewal.');
      if (e.status === 409) setDiscontinued(true);
    } finally { setRenewBusy(false); }
  }
  if (!a) return <Frame title="My AMC" back="/amc/my">{error ? <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p> : <p className={`${card} mt-5`}>Loading…</p>}</Frame>;
  const plan = a.plan || {};
  return <Frame title={plan.name || 'AMC'} back="/amc/my">
    <div className="mt-2 flex flex-wrap items-center gap-2"><StageChip stage={a.stage} />{a.isRenewal && <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700">Renewed AMC</span>}<span className="text-xs text-slate-500">{a.number}</span></div>
    {a.canRenew && (
      <section className={`${card} mt-4 border-amber-200 bg-amber-50/70`}>
        <p className="text-sm font-extrabold text-amber-900">
          {a.stage === 'Expiring Soon' ? `Expiring in ${Math.max(1, a.daysToExpiry || 0)} day(s)` : a.stage === 'Expired' ? 'Your AMC has expired' : 'All visits used — ready to renew'}
        </p>
        <p className="mt-1 text-xs text-amber-800">
          {a.daysToExpiry > 0 ? `Renew early today — your new validity starts after ${dateOf(a.expiryDate)}, so you lose 0 days.` : 'Keep your appliance protected with one-tap renewal using your saved details.'}
        </p>
        {renewErr && <p role="alert" className="mt-2 rounded-xl bg-red-50 p-2.5 text-xs font-semibold text-red-700">{renewErr}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <button disabled={renewBusy} onClick={handleRenew} className={`${yellowBtn} flex items-center justify-center gap-2`}>
            <RefreshCw size={15} className={renewBusy ? 'animate-spin' : ''} /> {renewBusy ? 'Preparing renewal…' : 'Renew AMC'}
          </button>
          {discontinued && a.applianceCategory && (
            <button onClick={() => navigate(`/amc/${encodeURIComponent(a.applianceCategory)}`)} className={blueBtn}>Browse replacement plans</button>
          )}
        </div>
      </section>
    )}
    {a.simple && <section className={`${card} mt-4`}><Progress stage={a.stage} /><p className="mt-3 text-sm text-slate-700">{NEXT[a.stage] || a.stage}</p>
      {a.stage === 'Payment pending' && <button onClick={() => navigate(`/amc/order/${a.id}`)} className={`${yellowBtn} mt-4`}>Complete payment</button>}
      {['Book first visit', 'Active', 'Expiring Soon'].includes(a.stage) && <button disabled={!a.canBook} onClick={() => bookFirstVisit(navigate, a)} className={`${yellowBtn} mt-4`}>{a.stage === 'Book first visit' ? 'Book first visit' : 'Book AMC service'}</button>}
      {['Active', 'Expiring Soon'].includes(a.stage) && !a.canBook && <p className="mt-2 text-xs text-slate-500">A visit is already booked. You can book the next one after it.</p>}
      {a.stage === 'Not accepted' && <div className="mt-3 rounded-2xl bg-red-50 p-3 text-sm text-red-800"><p><strong>Technician's note:</strong> {a.inspection?.note}</p><p className="mt-1">{a.refund?.status === 'Refunded' ? `Refund of ${money(a.refund.amount)} started on ${dateOf(a.refund.at)}.` : a.refund?.status === 'Not refunded' ? `NCC: ${a.refund.note}` : 'NCC will contact you about the refund.'}</p></div>}
    </section>}
    {!a.simple && a.legacyActivation && a.stage !== 'Active' && <p className="mt-4 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">This AMC was bought before the new AMC process. Its verification status: {a.legacyActivation}.</p>}
    <section className={`${card} mt-4`}>
      <h2 className="flex items-center gap-2 font-extrabold"><ClipboardList size={18} className="text-[#1b5197]" />Your AMC</h2>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">{[['Appliance', [a.brand, a.applianceCategory].filter(Boolean).join(' ') || 'Appliance'], ['Model', a.model || 'Noted on the first visit'], ['Serial number', a.serialNumber || 'Noted on the first visit'], ['Appliances', a.units], ['Age when bought', AGE.find(([k]) => k === a.ageBand)?.[1] || '—'], ['Paid', a.paid ? `${money(a.amount)} on ${dateOf(a.paidAt)}` : 'Not yet'], ['Starts', a.startDate ? dateOf(a.startDate) : (a.activationMode === 'instant' ? 'On payment' : 'On the first visit')], ['Valid until', a.expiryDate ? dateOf(a.expiryDate) : '—'], ['Total services', a.visitsTotal], ['Completed / Left', `${a.completedVisits ?? Math.max(0, (a.visitsTotal || 0) - (a.visitsRemaining || 0))} done · ${a.visitsRemaining} left`], ['Next service', a.nextServiceDate ? dateOf(a.nextServiceDate) : '—'], ['Address', [a.address?.line, a.address?.city, a.address?.pincode].filter(Boolean).join(', ')]].map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{k}</dt><dd className="mt-0.5 break-words font-semibold text-slate-800">{v}</dd></div>)}</dl>
      {Array.isArray(a.appliances) && a.appliances.length > 1 && (
        <div className="mt-4 border-t border-slate-100 pt-3">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Registered combo appliances</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {a.appliances.map((ap) => (
              <span key={ap.itemKey} className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800">
                {ap.label || ap.categoryKey}: {ap.visitsRemaining}/{ap.visitsTotal} left
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
    {Array.isArray(a.visits) && a.visits.length > 0 && (
      <section className={`${card} mt-4`}>
        <h2 className="flex items-center gap-2 font-extrabold"><CalendarCheck size={18} className="text-[#1b5197]" />Service schedule</h2>
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {a.visits.map((v) => (
            <li key={v.id || `${v.itemKey}-${v.visitNumber}`} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="font-bold text-slate-800">
                  {v.itemKey && v.itemKey !== 'main' ? `${v.itemKey} · ` : ''}Visit #{v.visitNumber}
                </p>
                <p className="text-xs text-slate-500">
                  {v.scheduledDate ? dateOf(v.scheduledDate) : 'Date pending'}
                  {v.serviceRequestNumber ? ` · Ticket ${v.serviceRequestNumber}` : ''}
                </p>
              </div>
              <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                v.status === 'Completed' ? 'bg-emerald-50 text-emerald-700' :
                v.status === 'Assigned' || v.status === 'Ticket Pending' ? 'bg-blue-50 text-blue-700' :
                v.status === 'Pending Approval' ? 'bg-amber-50 text-amber-800' :
                'bg-slate-100 text-slate-600'
              }`}>
                {v.status}
              </span>
            </li>
          ))}
        </ul>
      </section>
    )}
    <section className={`${card} mt-4`}><h2 className="font-extrabold">What's included</h2><ul className="mt-3 grid gap-1.5 sm:grid-cols-2">{inclusions(plan).map(([yes, label]) => <Inclusion key={label} yes={yes}>{label}</Inclusion>)}</ul></section>
    {a.inspection?.status === 'Passed' && <section className={`${card} mt-4`}><div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-extrabold"><CalendarCheck size={18} className="text-emerald-600" />First-visit check</h2><button onClick={() => navigate(`/amc/my/${a.id}/certificate`)} className="flex items-center gap-1 text-xs font-bold text-[#1b5197]"><Download size={14} />Certificate</button></div><p className="mt-2 text-sm text-slate-600">Checked by {a.inspection.byName} on {dateOf(a.inspection.at)}.</p>{a.inspection.productPhotoUrl && <img src={resolveMediaUrl(a.inspection.productPhotoUrl)} alt="Your appliance, photographed on the first visit" className="mt-3 h-40 w-full rounded-2xl object-cover" />}</section>}
    <section className={`${card} mt-4`}><h2 className="flex items-center gap-2 font-extrabold"><History size={18} className="text-[#1b5197]" />Visits</h2>
      {!a.history.length ? <p className="mt-3 text-sm text-slate-500">No visits booked yet.</p> : <ul className="mt-3 divide-y divide-slate-100">{a.history.map((h) => <li key={h.id} className="flex items-center justify-between gap-3 py-3 text-sm"><div><p className="font-bold text-slate-800">{h.title}</p><p className="text-xs text-slate-500">{h.number} · {dateOf(h.scheduledDate || h.createdAt)}{h.timeSlot?.time ? ` · ${h.timeSlot.time}` : ''}</p></div><span className="text-xs font-bold text-slate-600">{h.status}</span></li>)}</ul>}
    </section>
  </Frame>;
}

/** Printable AMC certificate, once the AMC is active. "Download" = the browser's Save as PDF. */
function Certificate() {
  const { id } = useParams(), navigate = useNavigate();
  const [a, setA] = useState(null), [error, setError] = useState('');
  useEffect(() => { apiRequest(`/amc/mine/${id}`, { auth: true }).then(setA).catch((e) => setError(e.message)); }, [id]);
  if (error) return <Frame title="AMC certificate" back={`/amc/my/${id}`}><p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p></Frame>;
  if (!a) return <Frame title="AMC certificate" back={`/amc/my/${id}`}><p className={`${card} mt-5`}>Loading…</p></Frame>;
  if (!['Active', 'Visits used', 'Expired'].includes(a.stage) || !a.startDate) return <Frame title="AMC certificate" back={`/amc/my/${id}`}><p className={`${card} mt-5 text-sm`}>The certificate is ready once your AMC starts on the first visit.</p></Frame>;
  const rows = [['AMC number', a.number], ['Plan', a.plan?.name], ['Customer', a.contact?.name], ['Mobile', a.contact?.phone], ['Appliance', `${a.brand} ${a.applianceCategory}${a.units > 1 ? ` × ${a.units}` : ''}`], ['Model', a.model || '—'], ['Serial number', a.serialNumber || '—'], ['Service address', [a.address?.line, a.address?.city, a.address?.state, a.address?.pincode].filter(Boolean).join(', ')], ['Valid from', dateOf(a.startDate)], ['Valid until', dateOf(a.expiryDate)], ['Visits included', a.visitsTotal]];
  return <main className="min-h-screen bg-white p-4 sm:p-8"><div className="mx-auto max-w-2xl">
    <div className="mb-4 flex justify-between print:hidden"><button onClick={() => navigate(`/amc/my/${id}`)} className="flex items-center gap-2 text-sm font-bold text-slate-500"><ArrowLeft size={18} />Back</button><button onClick={() => window.print()} className="flex items-center gap-2 rounded-xl bg-[#102e59] px-4 py-2 text-sm font-bold text-white"><Download size={16} />Download</button></div>
    <section className="rounded-3xl border-4 border-[#102e59] p-6 sm:p-10">
      <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.2em] text-[#1b5197]"><ShieldCheck size={18} />Nigam Care Company</p>
      <h1 className="mt-3 text-3xl font-extrabold text-[#102e59]">AMC Certificate</h1>
      <p className="mt-3 text-sm leading-6 text-slate-600">This certifies that the appliance below was checked by an NCC technician and is covered by the Annual Maintenance Contract stated, subject to its terms and conditions.</p>
      <dl className="mt-6 divide-y divide-slate-100 text-sm">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-slate-500">{k}</dt><dd className="text-right font-bold text-slate-900">{v}</dd></div>)}</dl>
      <p className="mt-6 text-xs text-slate-400">Checked on the first visit by {a.inspection?.byName || 'NCC'} on {dateOf(a.inspection?.at)}.</p>
    </section>
  </div></main>;
}

export default function MyAmc() {
  const { id } = useParams();
  if (id && /\/certificate$/.test(window.location.pathname)) return <Certificate />;
  return id ? <Detail /> : <List />;
}

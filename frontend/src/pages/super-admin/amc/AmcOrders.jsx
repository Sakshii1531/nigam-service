// Super Admin → AMC → AMC Orders & Visits: every AMC sold, where it is
// (payment, first visit, active), the technician's first-visit check with its
// photos, and the refund decision when the check failed.
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Search, XCircle } from 'lucide-react';
import Sidebar from '../../../components/super-admin/Sidebar';
import Topbar from '../../../components/super-admin/Topbar';
import { apiRequest, resolveMediaUrl } from '../../../lib/apiClient';
import { Modal, ErrorNote, PrimaryButton, SecondaryButton } from '../../../components/super-admin/catalogue/ui';

const STAGES = ['All', 'Payment pending', 'Awaiting first visit', 'Active', 'Refund to decide', 'Not accepted'];
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const date = (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const tone = (s) => ({ Active: 'bg-emerald-50 text-emerald-700', 'Book first visit': 'bg-amber-50 text-amber-800', 'First visit booked': 'bg-blue-50 text-blue-700', 'Not accepted': 'bg-red-50 text-red-700', 'Payment pending': 'bg-slate-100 text-slate-600' })[s] || 'bg-slate-100 text-slate-600';

function Detail({ id, onClose, onChanged }) {
  const [a, setA] = useState(null), [error, setError] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { apiRequest(`/super-admin/amc/orders/${id}`, { auth: true }).then(setA).catch((e) => setError(e.message)); }, [id]);
  async function decide(action) {
    setBusy(true); setError('');
    try { setA(await apiRequest(`/super-admin/amc/orders/${id}/refund`, { method: 'POST', auth: true, silentError: true, body: { action, note } })); onChanged(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const i = a?.inspection;
  return <Modal title="AMC order" subtitle={a ? `${a.number} · ${a.stage}` : 'Loading…'} onClose={onClose} width="max-w-3xl">
    <ErrorNote message={error} />
    {a && <div className="space-y-4 text-sm">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">{[['Customer', `${a.customer?.name || ''} · ${a.customer?.phone || ''}`], ['Plan', a.plan?.name], ['Appliance', `${a.brand} ${a.applianceCategory} × ${a.units}`], ['Paid', a.paid ? `${money(a.amount)} on ${date(a.paidAt)}` : 'Not paid'], ['Starts', a.startDate ? date(a.startDate) : 'At the first visit'], ['Valid until', a.expiryDate ? date(a.expiryDate) : '—'], ['Visits left', `${a.visitsRemaining} of ${a.visitsTotal}`], ['Condition (customer)', a.condition || '—'], ['Address', [a.address?.line, a.address?.city, a.address?.pincode].filter(Boolean).join(', ')]].map(([k, v]) => <div key={k}><dt className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{k}</dt><dd className="mt-0.5 font-semibold text-slate-800">{v}</dd></div>)}</dl>
      <section className="rounded-xl border border-slate-200 p-4">
        <h3 className="flex items-center gap-2 font-bold">{i?.status === 'Passed' ? <CheckCircle2 size={16} className="text-emerald-600" /> : i?.status === 'Failed' ? <XCircle size={16} className="text-red-600" /> : null}First-visit check: {i ? i.status : 'not needed (older AMC)'}</h3>
        {i && i.status !== 'Due' && <><p className="mt-1 text-xs text-slate-500">By {i.byName} on {date(i.at)} · condition {i.condition || '—'}{i.note ? ` · “${i.note}”` : ''}</p>
          <p className="mt-1 text-xs text-slate-500">Serial {a.serialNumber || '—'} · model {a.model || '—'}</p>
          <div className="mt-3 grid grid-cols-2 gap-3">{[['Appliance', i.productPhotoUrl], ['Serial label', i.serialPhotoUrl]].filter(([, u]) => u).map(([k, u]) => <a key={k} href={resolveMediaUrl(u)} target="_blank" rel="noreferrer"><img src={resolveMediaUrl(u)} alt={`${k} photo`} className="h-40 w-full rounded-lg border border-slate-200 object-cover" /><span className="text-[11px] font-semibold text-slate-500">{k} photo</span></a>)}</div></>}
        {i?.status === 'Due' && <p className="mt-1 text-xs text-slate-500">Happens on the first visit the customer books. The visit cannot be billed until the technician records it.</p>}
      </section>
      {a.refund && <section className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
        <h3 className="font-bold">Refund: {a.refund.status}</h3>
        {a.refund.status === 'To decide' ? <><p className="mt-1 text-xs text-slate-600">The appliance did not pass the first-visit check, so the AMC is not active. Refund {money(a.amount)} through Razorpay, or record why not.</p>
          <textarea aria-label="Refund note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} className="mt-2 w-full rounded-lg border border-slate-200 p-2 text-sm" placeholder="Note (required for no refund)" />
          <div className="mt-2 flex gap-2"><PrimaryButton disabled={busy} onClick={() => decide('refund')}>Refund {money(a.amount)}</PrimaryButton><SecondaryButton disabled={busy} onClick={() => decide('skip')}>No refund</SecondaryButton></div></>
          : <p className="mt-1 text-xs text-slate-600">{date(a.refund.at)}{a.refund.note ? ` · ${a.refund.note}` : ''}</p>}
      </section>}
      <section><h3 className="font-bold">Visits</h3>{!a.history?.length ? <p className="mt-1 text-xs text-slate-500">None booked yet.</p> : <ul className="mt-2 divide-y divide-slate-100 text-xs">{a.history.map((h) => <li key={h.id} className="flex justify-between py-2"><span>{h.number} · {date(h.scheduledDate || h.createdAt)}</span><span className="font-bold">{h.status}</span></li>)}</ul>}</section>
    </div>}
  </Modal>;
}

export default function AmcOrders() {
  const [params, setParams] = useSearchParams();
  const stage = STAGES.includes(params.get('stage')) ? params.get('stage') : 'All';
  const [rows, setRows] = useState(null), [counts, setCounts] = useState({}), [error, setError] = useState(''), [search, setSearch] = useState(''), [revision, setRevision] = useState(0);
  const open = params.get('id');
  const reload = useCallback(() => setRevision((n) => n + 1), []);
  useEffect(() => {
    let alive = true;
    const q = new URLSearchParams({ limit: '50', ...(stage !== 'All' ? { stage } : {}), ...(search.trim() ? { search: search.trim() } : {}) });
    apiRequest(`/super-admin/amc/orders?${q}`, { auth: true, envelope: true })
      .then((r) => { if (!alive) return; setRows(r.data || []); setCounts(r.meta?.counts || {}); setError(''); })
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [stage, search, revision]);
  const go = (patch) => { const n = new URLSearchParams(params); for (const [k, v] of Object.entries(patch)) { if (v) n.set(k, v); else n.delete(k); } setParams(n); };
  return <div className="min-h-screen bg-[#F8FAFC] flex text-slate-800">
    <Sidebar />
    <div className="flex-1 ml-64 min-h-screen flex flex-col">
      <Topbar title="AMC Orders & Visits" subtitle="Every AMC sold: payment, first visit and the technician's check, active cover, refunds" />
      <div className="p-6 space-y-4 flex-1">
        <div className="flex flex-wrap gap-2">{STAGES.map((s) => <button key={s} type="button" aria-pressed={stage === s} onClick={() => go({ stage: s === 'All' ? null : s })} className={`rounded-full border px-3 py-1.5 text-xs font-bold cursor-pointer ${stage === s ? 'border-[#0D47A1] bg-[#0D47A1] text-white' : 'border-slate-200 bg-white text-slate-600'}`}>{s}{s !== 'All' && counts[s] != null ? ` (${counts[s]})` : ''}</button>)}</div>
        <div className="relative w-80"><Search size={16} className="absolute left-3 top-3 text-slate-400" /><input aria-label="Search AMC orders" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="AMC number, customer, mobile, brand, serial" className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm" /></div>
        <ErrorNote message={error} />
        <div className="bg-white rounded-2xl border border-[#E2E8F0] overflow-x-auto shadow-sm">
          <table className="w-full text-left text-sm">
            <thead><tr className="bg-slate-50 text-[11px] uppercase font-black tracking-wider text-slate-400"><th className="p-3 pl-5">AMC</th><th className="p-3">Customer</th><th className="p-3">Appliance</th><th className="p-3">Paid</th><th className="p-3">Cover</th><th className="p-3">Stage</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows === null && <tr><td colSpan={6} className="p-6 text-center text-slate-400 font-semibold">Loading…</td></tr>}
              {rows?.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-slate-400 font-semibold">No AMC orders here.</td></tr>}
              {rows?.map((r) => <tr key={r.id} className="cursor-pointer hover:bg-slate-50" onClick={() => go({ id: r.id })}>
                <td className="p-3 pl-5"><p className="font-bold">{r.number}</p><p className="text-[11px] text-slate-500">{r.plan?.name}</p></td>
                <td className="p-3">{r.customer?.name}<p className="text-[11px] text-slate-500">{r.customer?.phone}</p></td>
                <td className="p-3">{r.brand} {r.applianceCategory}<p className="text-[11px] text-slate-500">{r.units} unit{r.units > 1 ? 's' : ''}{r.serialNumber ? ` · S/N ${r.serialNumber}` : ''}</p></td>
                <td className="p-3">{r.paid ? money(r.amount) : '—'}<p className="text-[11px] text-slate-500">{date(r.paidAt)}</p></td>
                <td className="p-3 text-xs">{r.startDate ? `${date(r.startDate)} – ${date(r.expiryDate)}` : 'Starts at first visit'}<p className="text-[11px] text-slate-500">{r.visitsRemaining}/{r.visitsTotal} visits left</p></td>
                <td className="p-3"><span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${tone(r.stage)}`}>{r.stage}</span>{r.refund?.status === 'To decide' && <p className="mt-1 text-[11px] font-bold text-amber-700">Refund to decide</p>}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </div>
    </div>
    {open && <Detail id={open} onClose={() => go({ id: null })} onChanged={reload} />}
  </div>;
}

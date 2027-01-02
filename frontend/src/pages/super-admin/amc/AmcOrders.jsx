// Super Admin → AMC → AMC Orders & Visits: every AMC sold, where it is
// (payment, first visit, active), the technician's first-visit check with its
// photos, and the refund decision when the check failed.
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Search, XCircle, Wallet, PauseCircle, Settings2, BarChart3 } from 'lucide-react';
import Sidebar from '../../../components/super-admin/Sidebar';
import Topbar from '../../../components/super-admin/Topbar';
import AmcReportsPanel from '../../../components/super-admin/amc/AmcReportsPanel';
import { apiRequest, resolveMediaUrl } from '../../../lib/apiClient';
import { Modal, ErrorNote, PrimaryButton, SecondaryButton } from '../../../components/super-admin/catalogue/ui';

const STAGES = ['All', 'Payment pending', 'Awaiting first visit', 'Active', 'Expiring Soon', 'Expired', 'Refund to decide', 'Not accepted'];
const PAYOUT_STATUSES = ['Pending Approval', 'Approved', 'On Hold', 'All'];
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const date = (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const tone = (s) => ({ Active: 'bg-emerald-50 text-emerald-700', 'Expiring Soon': 'bg-amber-50 text-amber-800', Expired: 'bg-rose-50 text-rose-700', 'Book first visit': 'bg-amber-50 text-amber-800', 'First visit booked': 'bg-blue-50 text-blue-700', 'Not accepted': 'bg-red-50 text-red-700', 'Payment pending': 'bg-slate-100 text-slate-600' })[s] || 'bg-slate-100 text-slate-600';
const payoutTone = (s) => ({ Approved: 'bg-emerald-50 text-emerald-700', 'Pending Approval': 'bg-amber-50 text-amber-800', 'On Hold': 'bg-rose-50 text-rose-700', Paid: 'bg-blue-50 text-blue-700' })[s] || 'bg-slate-100 text-slate-600';

function Detail({ id, onClose, onChanged }) {
  const [a, setA] = useState(null), [error, setError] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const [reschedVisitId, setReschedVisitId] = useState(null), [reschedDate, setReschedDate] = useState('');
  useEffect(() => { apiRequest(`/super-admin/amc/orders/${id}`, { auth: true }).then(setA).catch((e) => setError(e.message)); }, [id]);
  async function decide(action) {
    setBusy(true); setError('');
    try { setA(await apiRequest(`/super-admin/amc/orders/${id}/refund`, { method: 'POST', auth: true, silentError: true, body: { action, note } })); onChanged(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function saveReschedule(visitId) {
    if (!reschedDate) return;
    setBusy(true); setError('');
    try {
      await apiRequest(`/super-admin/amc/orders/${id}/visits/${visitId}/reschedule`, {
        method: 'PATCH', auth: true, silentError: true, body: { scheduledDate: reschedDate },
      });
      setReschedVisitId(null); setReschedDate('');
      setA(await apiRequest(`/super-admin/amc/orders/${id}`, { auth: true }));
      onChanged();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const i = a?.inspection;
  return <Modal title="AMC order" subtitle={a ? `${a.number} · ${a.stage}` : 'Loading…'} onClose={onClose} width="max-w-3xl">
    <ErrorNote message={error} />
    {a && <div className="space-y-4 text-sm">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">{[['Customer', `${a.customer?.name || ''} · ${a.customer?.phone || ''}`], ['Plan', a.plan?.name], ['Appliance', `${[a.brand, a.applianceCategory].filter(Boolean).join(' ') || 'Appliance'} × ${a.units}`], ['Paid', a.paid ? `${money(a.amount)} on ${date(a.paidAt)}` : 'Not paid'], ['Starts', a.startDate ? date(a.startDate) : 'At the first visit'], ['Valid until', a.expiryDate ? date(a.expiryDate) : '—'], ['Visits left', `${a.visitsRemaining} of ${a.visitsTotal}`], ['Condition (customer)', a.condition || '—'], ['Address', [a.address?.line, a.address?.city, a.address?.pincode].filter(Boolean).join(', ')]].map(([k, v]) => <div key={k}><dt className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{k}</dt><dd className="mt-0.5 font-semibold text-slate-800">{v}</dd></div>)}</dl>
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
      <section>
        <h3 className="font-bold">Scheduled Visits &amp; Tickets</h3>
        {!a.visits?.length ? (
          <p className="mt-1 text-xs text-slate-500">No scheduled visits generated yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 px-3 text-xs">
            {a.visits.map((v) => (
              <li key={v.id || `${v.itemKey}-${v.visitNumber}`} className="py-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-slate-800">{v.itemKey && v.itemKey !== 'main' ? `${v.itemKey} · ` : ''}Visit #{v.visitNumber}</span>
                    <span className="ml-2 text-slate-500">{date(v.scheduledDate)}</span>
                    {v.serviceRequestNumber && <span className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 font-bold text-[#0D47A1]">{v.serviceRequestNumber}</span>}
                    {v.partnerPayoutAmount > 0 && <span className="ml-2 text-slate-500">Payout {money(v.partnerPayoutAmount)} ({v.payoutStatus})</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 font-bold text-slate-700">{v.status}</span>
                    {v.status === 'Scheduled' && !v.serviceRequestNumber && (
                      <button
                        type="button"
                        onClick={() => { setReschedVisitId(v.id); setReschedDate(v.scheduledDate ? new Date(v.scheduledDate).toISOString().slice(0, 10) : ''); }}
                        className="font-bold text-[#0D47A1] hover:underline cursor-pointer"
                      >
                        Reschedule
                      </button>
                    )}
                  </div>
                </div>
                {reschedVisitId === v.id && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input type="date" value={reschedDate} onChange={(e) => setReschedDate(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1 text-xs" />
                    <PrimaryButton disabled={busy || !reschedDate} onClick={() => saveReschedule(v.id)}>Save date</PrimaryButton>
                    <SecondaryButton onClick={() => setReschedVisitId(null)}>Cancel</SecondaryButton>
                  </div>
                )}
                {(v.beforePhotos?.length > 0 || v.afterPhotos?.length > 0) && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {v.beforePhotos?.map((u, idx) => (
                      <a key={`b-${idx}`} href={resolveMediaUrl(u)} target="_blank" rel="noreferrer" className="group block">
                        <img src={resolveMediaUrl(u)} alt={`Before ${idx + 1}`} className="h-12 w-12 rounded-lg border border-slate-200 object-cover" />
                        <span className="block text-[9px] text-slate-400">Before</span>
                      </a>
                    ))}
                    {v.afterPhotos?.map((u, idx) => (
                      <a key={`a-${idx}`} href={resolveMediaUrl(u)} target="_blank" rel="noreferrer" className="group block">
                        <img src={resolveMediaUrl(u)} alt={`After ${idx + 1}`} className="h-12 w-12 rounded-lg border border-slate-200 object-cover" />
                        <span className="block text-[9px] text-slate-400">After</span>
                      </a>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section><h3 className="font-bold">Booked Service History</h3>{!a.history?.length ? <p className="mt-1 text-xs text-slate-500">None booked yet.</p> : <ul className="mt-2 divide-y divide-slate-100 text-xs">{a.history.map((h) => <li key={h.id} className="flex justify-between py-2"><span>{h.number} · {date(h.scheduledDate || h.createdAt)}</span><span className="font-bold">{h.status}</span></li>)}</ul>}</section>
    </div>}
  </Modal>;
}

function PayoutsPanel({ onPendingCount }) {
  const [status, setStatus] = useState('Pending Approval');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState(null);
  const [counts, setCounts] = useState({});
  const [totals, setTotals] = useState({});
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const reload = useCallback(() => setRevision((n) => n + 1), []);

  useEffect(() => {
    let alive = true;
    const q = new URLSearchParams({ limit: '50', status, ...(search.trim() ? { search: search.trim() } : {}) });
    apiRequest(`/super-admin/amc/orders/payouts?${q}`, { auth: true, envelope: true })
      .then((r) => {
        if (!alive) return;
        setRows(r.data || []);
        const nextCounts = r.meta?.counts || {};
        setCounts(nextCounts);
        setTotals(r.meta?.totals || {});
        onPendingCount?.(nextCounts['Pending Approval'] || 0);
        setError('');
      })
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [status, search, revision, onPendingCount]);

  async function decide(visit, action) {
    setBusy(true); setError('');
    try {
      await apiRequest(`/super-admin/amc/orders/payouts/${visit.id}/decide`, {
        method: 'POST', auth: true, silentError: true, body: { action, note },
      });
      setSelected(null); setNote('');
      reload();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Pending Approval</p>
          <p className="mt-1 text-2xl font-black text-amber-900">{money(totals['Pending Approval'] || 0)}</p>
          <p className="text-xs text-amber-700/80">{counts['Pending Approval'] || 0} visit{(counts['Pending Approval'] || 0) === 1 ? '' : 's'} waiting</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Approved &amp; Credited to Wallet</p>
          <p className="mt-1 text-2xl font-black text-emerald-900">{money(totals.Approved || 0)}</p>
          <p className="text-xs text-emerald-700/80">{counts.Approved || 0} visit{(counts.Approved || 0) === 1 ? '' : 's'} credited</p>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700">On Hold</p>
          <p className="mt-1 text-2xl font-black text-rose-900">{money(totals['On Hold'] || 0)}</p>
          <p className="text-xs text-rose-700/80">{counts['On Hold'] || 0} visit{(counts['On Hold'] || 0) === 1 ? '' : 's'} held</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {PAYOUT_STATUSES.map((s) => (
            <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)} className={`rounded-full border px-3 py-1.5 text-xs font-bold cursor-pointer ${status === s ? 'border-[#0D47A1] bg-[#0D47A1] text-white' : 'border-slate-200 bg-white text-slate-600'}`}>
              {s}{s !== 'All' && counts[s] != null ? ` (${counts[s]})` : ''}
            </button>
          ))}
        </div>
        <div className="relative w-72">
          <Search size={16} className="absolute left-3 top-3 text-slate-400" />
          <input aria-label="Search AMC payouts" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="AMC #, ticket, partner, customer" className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm" />
        </div>
      </div>

      <p className="text-xs text-slate-500">Approving an AMC visit credits the partner&apos;s unified <strong>Withdrawable Wallet</strong> once (protected against double-credit) and deducts 1 visit from the customer&apos;s AMC.</p>
      <ErrorNote message={error} />

      <div className="bg-white rounded-2xl border border-[#E2E8F0] overflow-x-auto shadow-sm">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="bg-slate-50 text-[11px] uppercase font-black tracking-wider text-slate-400">
              <th className="p-3 pl-5">AMC / Visit</th>
              <th className="p-3">Partner</th>
              <th className="p-3">Customer</th>
              <th className="p-3">Proof</th>
              <th className="p-3">Payout</th>
              <th className="p-3">Status</th>
              <th className="p-3 pr-5 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows === null && <tr><td colSpan={7} className="p-6 text-center text-slate-400 font-semibold">Loading…</td></tr>}
            {rows?.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-slate-400 font-semibold">No AMC visit payouts in this status.</td></tr>}
            {rows?.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className="p-3 pl-5">
                  <p className="font-bold">{r.amcNumber} · {r.itemKey && r.itemKey !== 'main' ? `${r.itemKey} ` : ''}#{r.visitNumber}</p>
                  <p className="text-[11px] text-slate-500">{r.appliance}{r.serviceRequestNumber ? ` · ${r.serviceRequestNumber}` : ''}</p>
                </td>
                <td className="p-3">{r.partner?.name || '—'}<p className="text-[11px] text-slate-500">{r.partner?.phone}</p></td>
                <td className="p-3">{r.customer?.name}<p className="text-[11px] text-slate-500">{r.customer?.phone}</p></td>
                <td className="p-3 text-xs text-slate-600">{(r.beforePhotos?.length || 0) + (r.afterPhotos?.length || 0)} photo(s)</td>
                <td className="p-3 font-bold">{money(r.partnerPayoutAmount)}</td>
                <td className="p-3"><span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${payoutTone(r.payoutStatus)}`}>{r.payoutStatus}</span></td>
                <td className="p-3 pr-5 text-right">
                  <button type="button" onClick={() => { setSelected(r); setNote(r.payoutNote || ''); setError(''); }} className="text-xs font-bold text-[#0D47A1] hover:underline cursor-pointer">
                    {r.payoutStatus === 'Approved' ? 'View' : 'Review'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected && (
        <Modal title="AMC Visit Payout Review" subtitle={`${selected.amcNumber} · Visit #${selected.visitNumber} · ${selected.payoutStatus}`} onClose={() => setSelected(null)} width="max-w-2xl">
          <ErrorNote message={error} />
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div><dt className="text-[11px] font-bold uppercase text-slate-400">Partner</dt><dd className="font-semibold">{selected.partner?.name || '—'}</dd></div>
              <div><dt className="text-[11px] font-bold uppercase text-slate-400">Appliance</dt><dd className="font-semibold">{selected.appliance}</dd></div>
              <div><dt className="text-[11px] font-bold uppercase text-slate-400">Wallet Credit</dt><dd className="font-black text-[#0D47A1]">{money(selected.partnerPayoutAmount)}</dd></div>
              <div><dt className="text-[11px] font-bold uppercase text-slate-400">Ticket</dt><dd className="font-semibold">{selected.serviceRequestNumber || '—'}</dd></div>
              <div><dt className="text-[11px] font-bold uppercase text-slate-400">Scheduled</dt><dd className="font-semibold">{date(selected.scheduledDate)}</dd></div>
              <div><dt className="text-[11px] font-bold uppercase text-slate-400">Remarks</dt><dd className="font-semibold">{selected.notes || '—'}</dd></div>
            </dl>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="text-[11px] font-bold uppercase text-slate-400 mb-2">Before Photos</p>
                {!selected.beforePhotos?.length ? <p className="text-xs text-slate-400">No before photos uploaded.</p> : (
                  <div className="grid grid-cols-3 gap-2">{selected.beforePhotos.map((u, i) => <a key={i} href={resolveMediaUrl(u)} target="_blank" rel="noreferrer"><img src={resolveMediaUrl(u)} alt={`Before ${i + 1}`} className="h-20 w-full rounded-lg border border-slate-200 object-cover" /></a>)}</div>
                )}
              </div>
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="text-[11px] font-bold uppercase text-slate-400 mb-2">After Photos</p>
                {!selected.afterPhotos?.length ? <p className="text-xs text-slate-400">No after photos uploaded.</p> : (
                  <div className="grid grid-cols-3 gap-2">{selected.afterPhotos.map((u, i) => <a key={i} href={resolveMediaUrl(u)} target="_blank" rel="noreferrer"><img src={resolveMediaUrl(u)} alt={`After ${i + 1}`} className="h-20 w-full rounded-lg border border-slate-200 object-cover" /></a>)}</div>
                )}
              </div>
            </div>
            {selected.payoutStatus !== 'Approved' ? (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <textarea aria-label="Approval or hold note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white p-2 text-sm" placeholder="Optional note for approval, or required reason to put on hold" />
                <div className="flex flex-wrap gap-2">
                  <PrimaryButton disabled={busy} onClick={() => decide(selected, 'approve')}>
                    <CheckCircle2 size={14} className="inline mr-1" /> Approve &amp; Credit {money(selected.partnerPayoutAmount)}
                  </PrimaryButton>
                  {selected.payoutStatus === 'Pending Approval' && (
                    <SecondaryButton disabled={busy} onClick={() => decide(selected, 'hold')}>
                      <PauseCircle size={14} className="inline mr-1" /> Hold Payout
                    </SecondaryButton>
                  )}
                </div>
              </div>
            ) : (
              <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
                Approved on {date(selected.payoutApprovedAt)} · Credited to partner&apos;s unified wallet ({selected.payoutReference}).{selected.payoutNote ? ` Note: ${selected.payoutNote}` : ''}
              </p>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

function LifecycleSettingsPanel() {
  const [autoExpireEnabled, setAutoExpireEnabled] = useState(true);
  const [reminderText, setReminderText] = useState('30, 15, 7');
  const [renewalWindowDays, setRenewalWindowDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    apiRequest('/super-admin/amc/orders/settings', { auth: true })
      .then((cfg) => {
        setAutoExpireEnabled(cfg.autoExpireEnabled !== false);
        setReminderText((cfg.reminderDays || [30, 15, 7]).join(', '));
        setRenewalWindowDays(cfg.renewalWindowDays ?? 30);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const parsedDays = [...new Set(
    reminderText.split(/[,\s]+/).map((s) => Math.round(Number(s))).filter((n) => Number.isFinite(n) && n >= 1 && n <= 180),
  )].sort((a, b) => b - a);

  async function save(e) {
    e.preventDefault();
    setError(''); setSavedMsg('');
    if (!parsedDays.length) {
      setError('Enter at least one reminder day between 1 and 180 (e.g. 30, 15, 7).');
      return;
    }
    setSaving(true);
    try {
      const updated = await apiRequest('/super-admin/amc/orders/settings', {
        method: 'PUT',
        auth: true,
        silentError: true,
        body: { autoExpireEnabled, reminderDays: parsedDays, renewalWindowDays: Number(renewalWindowDays) },
      });
      setReminderText((updated.reminderDays || []).join(', '));
      setRenewalWindowDays(updated.renewalWindowDays);
      setAutoExpireEnabled(updated.autoExpireEnabled);
      setSavedMsg('AMC expiry & reminder settings saved.');
    } catch (err) {
      setError(err.message);
    } finally { setSaving(false); }
  }

  return (
    <form onSubmit={save} className="max-w-2xl space-y-5 rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-sm">
      <div>
        <h2 className="text-base font-black text-[#052355]">Automated Expiry &amp; Renewal Settings</h2>
        <p className="mt-1 text-xs text-slate-500">Controls the hourly background expiry sweep, customer reminder notifications, and when the &ldquo;Renew AMC&rdquo; button appears in My AMC. Per-plan carry-forward &amp; grace days remain configured inside each AMC plan.</p>
      </div>
      <ErrorNote message={error} />
      {savedMsg && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">{savedMsg}</p>}
      {loading ? <p className="text-sm text-slate-400">Loading settings…</p> : (
        <>
          <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-4 cursor-pointer">
            <input type="checkbox" checked={autoExpireEnabled} onChange={(e) => setAutoExpireEnabled(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#0D47A1]" />
            <div>
              <span className="block text-sm font-bold text-slate-800">Auto-Expire Past-Due AMCs</span>
              <span className="block text-xs text-slate-500">Automatically transitions subscriptions to <strong>Expired</strong> after their expiry date (plus any plan-level grace days) and stops future auto-tickets.</span>
            </div>
          </label>
          <div>
            <label className="block text-xs font-bold uppercase tracking-wide text-slate-500">Reminder Days Before Expiry</label>
            <input type="text" value={reminderText} onChange={(e) => setReminderText(e.target.value)} placeholder="30, 15, 7" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold text-slate-800" />
            <p className="mt-1 text-xs text-slate-500">Comma-separated (1–180 days, up to 6 thresholds). Active schedule: <strong>{parsedDays.length ? parsedDays.map((d) => `${d}d`).join(' → ') : '—'}</strong> before expiry. Each reminder is sent only once (deduped).</p>
          </div>
          <div>
            <label className="block text-xs font-bold uppercase tracking-wide text-slate-500">Renewal Window (Days Before Expiry)</label>
            <input type="number" min={1} max={180} value={renewalWindowDays} onChange={(e) => setRenewalWindowDays(e.target.value)} className="mt-1.5 w-40 rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold text-slate-800" />
            <p className="mt-1 text-xs text-slate-500">Customers see the <strong>Expiring Soon</strong> status and <strong>Renew AMC</strong> button this many days before expiry (early renewals stack after the old expiry date).</p>
          </div>
          <div className="flex justify-end pt-2">
            <PrimaryButton type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save Settings'}</PrimaryButton>
          </div>
        </>
      )}
    </form>
  );
}

export default function AmcOrders() {
  const [params, setParams] = useSearchParams();
  const tabParam = params.get('tab');
  const activeTab = tabParam === 'payouts' ? 'payouts' : tabParam === 'settings' ? 'settings' : tabParam === 'reports' ? 'reports' : 'orders';
  const stage = STAGES.includes(params.get('stage')) ? params.get('stage') : 'All';
  const [rows, setRows] = useState(null), [counts, setCounts] = useState({}), [pendingPayouts, setPendingPayouts] = useState(0), [error, setError] = useState(''), [search, setSearch] = useState(''), [revision, setRevision] = useState(0);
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
  useEffect(() => {
    apiRequest('/super-admin/amc/orders/payouts?status=Pending+Approval&limit=1', { auth: true, envelope: true })
      .then((r) => setPendingPayouts(r.meta?.counts?.['Pending Approval'] || 0))
      .catch(() => {});
  }, [revision]);
  const go = (patch) => { const n = new URLSearchParams(params); for (const [k, v] of Object.entries(patch)) { if (v) n.set(k, v); else n.delete(k); } setParams(n); };
  return <div className="min-h-screen bg-[#F8FAFC] flex text-slate-800">
    <Sidebar />
    <div className="flex-1 ml-64 min-h-screen flex flex-col">
      <Topbar title="AMC Orders & Visits" subtitle="Every AMC sold: payment, first visit check, schedules, refunds & partner payout approvals" />
      <div className="p-6 space-y-4 flex-1">
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          <button type="button" onClick={() => go({ tab: null })} className={`rounded-xl px-4 py-2 text-xs font-bold cursor-pointer ${activeTab === 'orders' ? 'bg-[#0D47A1] text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>AMC Orders</button>
          <button type="button" onClick={() => go({ tab: 'payouts', id: null })} className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer ${activeTab === 'payouts' ? 'bg-[#0D47A1] text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>
            <Wallet size={14} /> Payouts &amp; Approvals
            {pendingPayouts > 0 && <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${activeTab === 'payouts' ? 'bg-amber-300 text-[#052355]' : 'bg-amber-100 text-amber-800'}`}>{pendingPayouts}</span>}
          </button>
          <button type="button" onClick={() => go({ tab: 'settings', id: null })} className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer ${activeTab === 'settings' ? 'bg-[#0D47A1] text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>
            <Settings2 size={14} /> Expiry &amp; Renewal
          </button>
          <button type="button" onClick={() => go({ tab: 'reports', id: null })} className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer ${activeTab === 'reports' ? 'bg-[#0D47A1] text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>
            <BarChart3 size={14} /> Dashboard &amp; Reports
          </button>
        </div>
        {activeTab === 'reports' ? (
          <AmcReportsPanel />
        ) : activeTab === 'settings' ? (
          <LifecycleSettingsPanel />
        ) : activeTab === 'payouts' ? (
          <PayoutsPanel onPendingCount={setPendingPayouts} />
        ) : (
        <>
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
                <td className="p-3">{[r.brand, r.applianceCategory].filter(Boolean).join(' ') || 'Appliance'}<p className="text-[11px] text-slate-500">{r.units} unit{r.units > 1 ? 's' : ''}{r.serialNumber ? ` · S/N ${r.serialNumber}` : ''}</p></td>
                <td className="p-3">{r.paid ? money(r.amount) : '—'}<p className="text-[11px] text-slate-500">{date(r.paidAt)}</p></td>
                <td className="p-3 text-xs">{r.startDate ? `${date(r.startDate)} – ${date(r.expiryDate)}` : 'Starts at first visit'}<p className="text-[11px] text-slate-500">{r.visitsRemaining}/{r.visitsTotal} visits left</p></td>
                <td className="p-3"><span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${tone(r.stage)}`}>{r.stage}</span>{r.refund?.status === 'To decide' && <p className="mt-1 text-[11px] font-bold text-amber-700">Refund to decide</p>}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
        </>
        )}
      </div>
    </div>
    {open && <Detail id={open} onClose={() => go({ id: null })} onChanged={reload} />}
  </div>;
}

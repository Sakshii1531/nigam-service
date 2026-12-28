import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Lock, Loader2, RefreshCw, Search, ShieldCheck, SlidersHorizontal, Wallet, X } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import { toolbarControlClass, inputClass, Field, ErrorNote, PrimaryButton, SecondaryButton } from './catalogue/ui';
import { rupees } from './store/storeFormat';
import DepositRequestsQueue from './DepositRequestsQueue';

const PRESETS = [5000, 10000, 15000, 20000, 50000];
const METHODS = ['UPI', 'Bank Transfer', 'Razorpay', 'Cash', 'Cheque', 'Adjustment'];
const PAGE_SIZE = 25;

const STATUS_STYLE = {
  Verified: 'bg-emerald-50 text-emerald-700',
  Pending: 'bg-amber-50 text-amber-700',
  Frozen: 'bg-rose-50 text-rose-700',
  Refunded: 'bg-slate-100 text-slate-500',
  'Not Set': 'bg-slate-100 text-slate-500',
};

const LEDGER_LABELS = {
  DEPOSIT_RECEIVED: 'Deposit received',
  DEPOSIT_VERIFIED: 'Deposit verified',
  DEPOSIT_REJECTED: 'Proof rejected',
  LIMIT_UPDATED: 'Stock limit updated',
  LOSS_DEDUCTION: 'Lost stock deduction',
  DAMAGE_DEDUCTION: 'Damaged stock deduction',
  EXIT_SETTLEMENT: 'Exit settlement',
  REFUND: 'Deposit refund',
  FREEZE: 'Account frozen',
  UNFREEZE: 'Account unfrozen',
};

function DepositDrawer({ partnerId, onClose, onChanged }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [mode, setMode] = useState('add'); // 'add' | 'set'
  const [amount, setAmount] = useState('5000');
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const [limitVal, setLimitVal] = useState('');
  const [limitReason, setLimitReason] = useState('');
  const [adjustAction, setAdjustAction] = useState('LOSS_DEDUCTION');
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest(`/super-admin/partner-deposits/${partnerId}`, { auth: true });
      setDetail(data);
      setLimitVal(String(data.approvedStockLimit || 0));
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load deposit account.');
    } finally {
      setLoading(false);
    }
  }, [partnerId]);

  useEffect(() => {
    load();
  }, [load]);

  const runAction = async (fn) => {
    setBusy(true);
    setError('');
    try {
      const updated = await fn();
      setDetail(updated);
      setLimitVal(String(updated.approvedStockLimit || 0));
      setReference('');
      setReason('');
      setLimitReason('');
      setAdjustAmount('');
      setAdjustReason('');
      onChanged();
    } catch (err) {
      setError(err.message || 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const presets = Array.isArray(detail?.paymentInfo?.presets) && detail.paymentInfo.presets.length > 0
    ? detail.paymentInfo.presets
    : PRESETS;
  const pctUsed = detail?.approvedStockLimit > 0
    ? Math.min(100, Math.round((detail.currentStockValueHeld / detail.approvedStockLimit) * 100))
    : 0;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-xs" onClick={onClose}>
      <aside className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#0D47A1]">Security Deposit Account</p>
            <h3 className="text-lg font-extrabold text-slate-900">{detail?.partner?.name || 'Loading…'}</h3>
            {detail && (
              <p className="text-xs font-mono text-slate-500">
                {detail.partner.humanId} · {detail.partner.phone}{detail.partner.city ? ` · ${detail.partner.city}` : ''}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer">
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loading && !detail ? (
            <div className="py-12 text-center text-slate-400"><Loader2 className="animate-spin mx-auto" /></div>
          ) : detail && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Refundable Deposit</p>
                  <p className="mt-0.5 text-lg font-black text-slate-900">{rupees(detail.depositAmount)}</p>
                  <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_STYLE[detail.status] || STATUS_STYLE['Not Set']}`}>
                    {detail.status}
                  </span>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Approved Stock Limit</p>
                  <p className="mt-0.5 text-lg font-black text-[#0D47A1]">{rupees(detail.approvedStockLimit)}</p>
                  <p className="mt-1 text-[10px] font-semibold text-slate-500">Valued at Partner Supply Price</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Stock Value Held</p>
                  <p className="mt-0.5 text-base font-black text-slate-800">{rupees(detail.currentStockValueHeld)}</p>
                  <p className="text-[10px] text-slate-400">{detail.heldUnits} {detail.heldUnits === 1 ? 'unit' : 'units'} held</p>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                  <p className="text-[10px] font-bold uppercase text-emerald-700">Ordering Capacity</p>
                  <p className="mt-0.5 text-base font-black text-emerald-800">{rupees(detail.availableOrderingCapacity)}</p>
                  <p className="text-[10px] text-emerald-700">{detail.canOrder ? 'Ready to order' : 'Blocked until verified'}</p>
                </div>
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px] font-bold text-slate-500">
                  <span>Stock Limit Used</span>
                  <span>{pctUsed}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-[#0D47A1] transition-all" style={{ width: `${pctUsed}%` }} />
                </div>
              </div>

              <ErrorNote message={error} />

              {/* Record & Verify Deposit */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runAction(() =>
                    apiRequest(`/super-admin/partner-deposits/${partnerId}/deposit`, {
                      method: 'POST',
                      auth: true,
                      body: {
                        amount: Number(amount) || 0,
                        mode,
                        paymentMethod,
                        paymentReference: reference.trim(),
                        reason: reason.trim(),
                        verify: true,
                      },
                    }),
                  );
                }}
                className="rounded-xl border border-slate-200 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                    <ShieldCheck size={14} className="text-emerald-600" /> Record &amp; Verify Deposit
                  </h4>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[10px] font-bold">
                    {[{ k: 'add', l: 'Add to' }, { k: 'set', l: 'Set exact' }].map((m) => (
                      <button key={m.k} type="button" onClick={() => setMode(m.k)} className={`rounded px-2 py-1 cursor-pointer ${mode === m.k ? 'bg-white text-[#0D47A1] shadow-xs' : 'text-slate-500'}`}>
                        {m.l}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {presets.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setAmount(String(val))}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${Number(amount) === val ? 'border-[#0D47A1] bg-blue-50 text-[#0D47A1]' : 'border-slate-200 bg-white text-slate-600 hover:border-[#0D47A1]'}`}
                    >
                      {rupees(val)}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Amount (₹)">
                    <input required type="number" min={0} className={inputClass} value={amount} onChange={(e) => setAmount(e.target.value)} />
                  </Field>
                  <Field label="Method">
                    <select className={inputClass} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                      {METHODS.map((m) => <option key={m}>{m}</option>)}
                    </select>
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Payment Ref / UTR">
                    <input className={inputClass} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Optional UTR / Ref" />
                  </Field>
                  <Field label="Note">
                    <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Initial joining deposit" />
                  </Field>
                </div>
                <PrimaryButton type="submit" disabled={busy}>
                  {busy ? 'Saving…' : 'Record & Verify'}
                </PrimaryButton>
              </form>

              {/* Override Approved Stock Limit */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runAction(() =>
                    apiRequest(`/super-admin/partner-deposits/${partnerId}/limit`, {
                      method: 'PATCH',
                      auth: true,
                      body: { approvedStockLimit: Number(limitVal) || 0, reason: limitReason.trim() },
                    }),
                  );
                }}
                className="rounded-xl border border-slate-200 p-4 space-y-3"
              >
                <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                  <SlidersHorizontal size={14} className="text-[#0D47A1]" /> Update Approved Stock Limit
                </h4>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Approved Limit (₹)">
                    <input required type="number" min={0} className={inputClass} value={limitVal} onChange={(e) => setLimitVal(e.target.value)} />
                  </Field>
                  <Field label="Reason *">
                    <input required minLength={3} className={inputClass} value={limitReason} onChange={(e) => setLimitReason(e.target.value)} placeholder="e.g. High-volume tier boost" />
                  </Field>
                </div>
                <SecondaryButton type="submit" disabled={busy}>Update limit</SecondaryButton>
              </form>

              {/* Loss / Damage / Exit Deduction / Refund / Freeze */}
              <details className="rounded-xl border border-rose-200 bg-rose-50/40 p-4">
                <summary className="cursor-pointer text-xs font-extrabold text-rose-700 flex items-center gap-1.5">
                  <Lock size={13} /> Adjustments, Loss/Damage Deduction &amp; Exit Refund
                </summary>
                <p className="mt-2 text-[11px] text-slate-600">
                  Normal job consumption never deducts the refundable deposit. Use this only for lost/damaged stock, exit settlement, refund, or freezing stock ordering.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runAction(() =>
                      apiRequest(`/super-admin/partner-deposits/${partnerId}/adjust`, {
                        method: 'POST',
                        auth: true,
                        body: {
                          action: adjustAction,
                          amount: ['FREEZE', 'UNFREEZE'].includes(adjustAction) ? 0 : Number(adjustAmount) || 0,
                          reason: adjustReason.trim(),
                        },
                      }),
                    );
                  }}
                  className="mt-3 space-y-3"
                >
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Action">
                      <select className={inputClass} value={adjustAction} onChange={(e) => setAdjustAction(e.target.value)}>
                        <option value="LOSS_DEDUCTION">Lost stock deduction</option>
                        <option value="DAMAGE_DEDUCTION">Damaged stock deduction</option>
                        <option value="EXIT_SETTLEMENT">Exit settlement</option>
                        <option value="REFUND">Refund deposit</option>
                        <option value="FREEZE">Freeze ordering</option>
                        <option value="UNFREEZE">Unfreeze ordering</option>
                      </select>
                    </Field>
                    {!['FREEZE', 'UNFREEZE'].includes(adjustAction) && (
                      <Field label="Amount (₹)">
                        <input required type="number" min={1} className={inputClass} value={adjustAmount} onChange={(e) => setAdjustAmount(e.target.value)} />
                      </Field>
                    )}
                  </div>
                  <Field label="Audit reason *">
                    <input required minLength={3} className={inputClass} value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} placeholder="Mandatory audit note" />
                  </Field>
                  <button type="submit" disabled={busy} className="rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer">
                    Apply adjustment
                  </button>
                </form>
              </details>

              {/* Audit Ledger */}
              <div className="space-y-2">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Deposit &amp; Limit Ledger</h4>
                {detail.ledger.length === 0 ? (
                  <p className="rounded-xl border border-slate-100 bg-slate-50 p-4 text-center text-xs text-slate-400">No entries yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {detail.ledger.map((l) => (
                      <div key={l.id} className="flex items-start justify-between gap-3 p-3 text-xs">
                        <div>
                          <p className="font-bold text-slate-800">{LEDGER_LABELS[l.type] || l.type}</p>
                          <p className="text-slate-500">{l.reason || '—'}{l.reference ? ` · Ref: ${l.reference}` : ''}</p>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            {new Date(l.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} · {l.by}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          {l.amount !== 0 && (
                            <p className={`font-black ${l.amount > 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                              {l.amount > 0 ? `+${rupees(l.amount)}` : rupees(l.amount)}
                            </p>
                          )}
                          <p className="text-[10px] text-slate-500">Dep: {rupees(l.balanceAfter)}</p>
                          <p className="text-[10px] text-[#0D47A1]">Lim: {rupees(l.limitAfter)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

export default function PartnerDepositsPanel() {
  const [subTab, setSubTab] = useState('accounts'); // 'accounts' | 'requests'
  const [pendingRequests, setPendingRequests] = useState(0);
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ page: 1, limit: PAGE_SIZE, total: 0, totalPages: 1, summary: null });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedPartnerId, setSelectedPartnerId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(status ? { status } : {}),
      });
      const res = await apiRequest(`/super-admin/partner-deposits?${qs.toString()}`, { auth: true, envelope: true });
      setRows(res.data || []);
      setMeta(res.meta || { page: 1, limit: PAGE_SIZE, total: 0, totalPages: 1, summary: null });
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load partner deposits.');
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);

  useEffect(() => {
    const t = setTimeout(load, search ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  useEffect(() => {
    apiRequest('/super-admin/partner-deposits/requests?status=Pending&limit=1', { auth: true, envelope: true })
      .then((res) => setPendingRequests(res?.meta?.pendingCount ?? 0))
      .catch(() => {});
  }, []);

  const summary = meta.summary || {};

  return (
    <div className="space-y-4">
      {/* Sub-tab switch */}
      <div className="inline-flex rounded-2xl border border-slate-200 bg-white p-1 gap-1 shadow-2xs">
        <button
          type="button"
          onClick={() => setSubTab('accounts')}
          className={`rounded-xl px-4 py-2 text-xs font-extrabold transition-colors cursor-pointer ${subTab === 'accounts' ? 'bg-[#0D47A1] text-white' : 'text-slate-600 hover:bg-slate-50'}`}
        >
          All Partner Accounts
        </button>
        <button
          type="button"
          onClick={() => setSubTab('requests')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition-colors cursor-pointer ${subTab === 'requests' ? 'bg-[#0D47A1] text-white' : 'text-slate-600 hover:bg-slate-50'}`}
        >
          Pending Approvals
          {pendingRequests > 0 && (
            <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${subTab === 'requests' ? 'bg-white text-[#0D47A1]' : 'bg-amber-100 text-amber-800'}`}>
              {pendingRequests}
            </span>
          )}
        </button>
      </div>

      {subTab === 'requests' ? (
        <DepositRequestsQueue
          onPendingCount={setPendingRequests}
          onChanged={load}
        />
      ) : (
        <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Total Deposits', value: rupees(summary.totalDeposits || 0), tone: 'text-emerald-700 bg-emerald-50' },
          { label: 'Total Stock Limits', value: rupees(summary.totalApprovedLimit || 0), tone: 'text-[#0D47A1] bg-blue-50' },
          { label: 'Verified Accounts', value: summary.verifiedCount ?? 0, tone: 'text-emerald-700 bg-emerald-50' },
          { label: 'Pending / Frozen', value: `${summary.pendingCount ?? 0} / ${summary.frozenCount ?? 0}`, tone: 'text-amber-700 bg-amber-50' },
        ].map((c) => (
          <div key={c.label} className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center gap-3">
            <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${c.tone}`}>
              <Wallet size={18} />
            </span>
            <div>
              <p className="text-[10.5px] font-bold uppercase text-slate-400">{c.label}</p>
              <p className="text-lg font-black text-slate-900">{c.value}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 bg-white p-3 rounded-2xl border border-slate-200/80">
        <div className="relative flex-1 min-w-56">
          <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
          <input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search partner name, ID, phone or city…"
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold outline-none focus:bg-white focus:border-[#0D47A1]"
          />
        </div>
        <select className={toolbarControlClass} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          <option value="Verified">Verified</option>
          <option value="Pending">Pending</option>
          <option value="Frozen">Frozen</option>
          <option value="Refunded">Refunded</option>
          <option value="Not Set">Not Set</option>
        </select>
        <button type="button" onClick={load} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer">
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {error && <ErrorNote message={error} />}

      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-100 text-[11px] font-black text-slate-500 uppercase tracking-wider">
                <th className="p-4">Partner</th>
                <th className="p-4">Status</th>
                <th className="p-4 text-right">Refundable Deposit</th>
                <th className="p-4 text-right">Approved Limit</th>
                <th className="p-4 text-right">Stock Held</th>
                <th className="p-4 text-right">Ordering Capacity</th>
                <th className="p-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && rows.length === 0 ? (
                <tr><td colSpan={7} className="p-10 text-center text-slate-400"><Loader2 className="animate-spin mx-auto" /></td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={7} className="p-10 text-center text-slate-400 font-semibold">No partners match this filter.</td></tr>
              ) : rows.map((r) => (
                <tr key={r.partnerId} onClick={() => setSelectedPartnerId(r.partnerId)} className="hover:bg-blue-50/30 cursor-pointer">
                  <td className="p-4">
                    <p className="font-extrabold text-slate-900">{r.name}</p>
                    <p className="text-[11px] font-mono text-slate-400">{r.humanId} · {r.phone}{r.city ? ` · ${r.city}` : ''}</p>
                  </td>
                  <td className="p-4">
                    <span className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${STATUS_STYLE[r.status] || STATUS_STYLE['Not Set']}`}>
                      {r.status}
                    </span>
                  </td>
                  <td className="p-4 text-right font-bold text-slate-800">{rupees(r.depositAmount)}</td>
                  <td className="p-4 text-right font-bold text-[#0D47A1]">{rupees(r.approvedStockLimit)}</td>
                  <td className="p-4 text-right text-slate-600">{rupees(r.currentStockValueHeld)}</td>
                  <td className="p-4 text-right font-black text-emerald-700">{rupees(r.availableOrderingCapacity)}</td>
                  <td className="p-4 text-right">
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setSelectedPartnerId(r.partnerId); }}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-[#0D47A1] hover:bg-blue-50 cursor-pointer"
                    >
                      Manage
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {meta.total > 0 && (
          <div className="flex items-center justify-between gap-3 p-3 border-t border-slate-100 text-xs font-bold text-slate-500">
            <span>Showing {(meta.page - 1) * meta.limit + 1}–{Math.min(meta.total, meta.page * meta.limit)} of {meta.total}</span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer">
                <ChevronLeft size={14} />
              </button>
              Page {meta.page} of {meta.totalPages}
              <button type="button" disabled={page >= meta.totalPages} onClick={() => setPage((p) => p + 1)} className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer">
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>

      {selectedPartnerId && (
        <DepositDrawer partnerId={selectedPartnerId} onClose={() => setSelectedPartnerId(null)} onChanged={load} />
      )}
        </>
      )}
    </div>
  );
}

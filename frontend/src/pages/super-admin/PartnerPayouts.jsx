import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Download, RefreshCw, Search, Settings2, Wallet, XCircle, Building2 } from 'lucide-react';
import Sidebar from '../../components/super-admin/Sidebar';
import Topbar from '../../components/super-admin/Topbar';
import { apiDownload, apiRequest } from '../../lib/apiClient';
import { ErrorNote, Modal, PrimaryButton, SecondaryButton } from '../../components/super-admin/catalogue/ui';

const STATUSES = ['Pending', 'Settled', 'Rejected', 'All'];
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const fmtDate = (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const statusTone = (s) => ({
  Pending: 'bg-amber-50 text-amber-800 border-amber-200',
  Settled: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
})[s] || 'bg-slate-100 text-slate-600 border-slate-200';

function SettingsPanel() {
  const [minWithdrawalAmount, setMinWithdrawalAmount] = useState(2000);
  const [quickPayoutEnabled, setQuickPayoutEnabled] = useState(false);
  const [quickPayoutFeePercent, setQuickPayoutFeePercent] = useState(2);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    apiRequest('/super-admin/partner-payouts/settings', { auth: true })
      .then((cfg) => {
        setMinWithdrawalAmount(cfg.minWithdrawalAmount ?? 2000);
        setQuickPayoutEnabled(Boolean(cfg.quickPayoutEnabled));
        setQuickPayoutFeePercent(cfg.quickPayoutFeePercent ?? 2);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  async function save(e) {
    e.preventDefault();
    setSaving(true); setError(''); setMsg('');
    try {
      const updated = await apiRequest('/super-admin/partner-payouts/settings', {
        method: 'PUT',
        auth: true,
        silentError: true,
        body: {
          minWithdrawalAmount: Number(minWithdrawalAmount),
          quickPayoutEnabled,
          quickPayoutFeePercent: Number(quickPayoutFeePercent),
        },
      });
      setMinWithdrawalAmount(updated.minWithdrawalAmount);
      setQuickPayoutEnabled(updated.quickPayoutEnabled);
      setQuickPayoutFeePercent(updated.quickPayoutFeePercent);
      setMsg('Partner withdrawal settings saved.');
    } catch (err) {
      setError(err.message);
    } finally { setSaving(false); }
  }

  return (
    <form onSubmit={save} className="max-w-2xl space-y-5 rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-sm">
      <div>
        <h2 className="text-base font-black text-[#052355]">Partner Wallet Withdrawal Rules</h2>
        <p className="mt-1 text-xs text-slate-500">Controls the minimum wallet balance required before a partner can submit a withdrawal request. Manual Bank / UPI settlement (0% fee) is active by default.</p>
      </div>
      <ErrorNote message={error} />
      {msg && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">{msg}</p>}
      {loading ? <p className="text-sm text-slate-400">Loading settings…</p> : (
        <>
          <div>
            <label htmlFor="min-withdrawal-amount" className="block text-xs font-bold uppercase tracking-wide text-slate-500">Minimum Withdrawal Amount (₹)</label>
            <input
              id="min-withdrawal-amount"
              type="number"
              min={0}
              max={500000}
              value={minWithdrawalAmount}
              onChange={(e) => setMinWithdrawalAmount(e.target.value)}
              className="mt-1.5 w-48 rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold text-slate-800"
            />
            <p className="mt-1 text-xs text-slate-500">Partners cannot request a withdrawal below <strong>{money(minWithdrawalAmount)}</strong> (0 = no minimum).</p>
          </div>
          <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-4 cursor-pointer">
            <input
              type="checkbox"
              checked={quickPayoutEnabled}
              onChange={(e) => setQuickPayoutEnabled(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#0D47A1]"
            />
            <div>
              <span className="block text-sm font-bold text-slate-800">Enable Quick Payout Option (Future RazorpayX)</span>
              <span className="block text-xs text-slate-500">Keep OFF while processing payouts manually so partners are never charged a Quick fee while waiting for manual transfer.</span>
            </div>
          </label>
          {quickPayoutEnabled && (
            <div>
              <label htmlFor="quick-payout-fee" className="block text-xs font-bold uppercase tracking-wide text-slate-500">Quick Payout Fee (%)</label>
              <input
                id="quick-payout-fee"
                type="number"
                min={0}
                max={20}
                step="0.5"
                value={quickPayoutFeePercent}
                onChange={(e) => setQuickPayoutFeePercent(e.target.value)}
                className="mt-1.5 w-32 rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold text-slate-800"
              />
            </div>
          )}
          <div className="flex justify-end pt-2">
            <PrimaryButton type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save Settings'}</PrimaryButton>
          </div>
        </>
      )}
    </form>
  );
}

export default function PartnerPayouts() {
  const [params, setParams] = useSearchParams();
  const activeTab = params.get('tab') === 'settings' ? 'settings' : 'queue';
  const [status, setStatus] = useState('Pending');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState(null);
  const [counts, setCounts] = useState({});
  const [totals, setTotals] = useState({});
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [exporting, setExporting] = useState(false);

  const [selected, setSelected] = useState(null);
  const [utr, setUtr] = useState('');
  const [note, setNote] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState('');

  const go = (patch) => {
    const n = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v) n.set(k, v); else n.delete(k); }
    setParams(n);
  };

  const buildQs = useCallback(() => {
    const q = new URLSearchParams({ status, limit: '50' });
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    if (search.trim()) q.set('search', search.trim());
    return q.toString();
  }, [status, from, to, search]);

  const reload = useCallback(() => setRevision((n) => n + 1), []);

  useEffect(() => {
    let alive = true;
    apiRequest(`/super-admin/partner-payouts?${buildQs()}`, { auth: true, envelope: true })
      .then((r) => {
        if (!alive) return;
        setRows(r.data || []);
        setCounts(r.meta?.counts || {});
        setTotals(r.meta?.totals || {});
        setError('');
      })
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [buildQs, revision]);

  const handleExport = async () => {
    setExporting(true); setError('');
    try {
      const blob = await apiDownload(`/super-admin/partner-payouts/export?${buildQs()}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `partner-payouts-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) { setError(e.message || 'Could not export CSV.'); }
    finally { setExporting(false); }
  };

  const openReview = (r) => {
    setSelected(r);
    setUtr(r.transactionId || '');
    setNote(r.note || '');
    setRejectReason(r.rejectedReason || '');
    setModalError('');
  };

  const handleSettle = async () => {
    if (!selected) return;
    setBusy(true); setModalError('');
    try {
      await apiRequest(`/super-admin/partner-payouts/${selected.id}/settle`, {
        method: 'POST', auth: true, silentError: true, body: { reference: utr.trim(), note: note.trim() },
      });
      setSelected(null);
      reload();
    } catch (e) { setModalError(e.message); } finally { setBusy(false); }
  };

  const handleReject = async () => {
    if (!selected) return;
    setBusy(true); setModalError('');
    try {
      await apiRequest(`/super-admin/partner-payouts/${selected.id}/reject`, {
        method: 'POST', auth: true, silentError: true, body: { reason: rejectReason.trim() },
      });
      setSelected(null);
      reload();
    } catch (e) { setModalError(e.message); } finally { setBusy(false); }
  };

  const pendingCount = counts.Pending || 0;

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex text-slate-800">
      <Sidebar />
      <div className="flex-1 ml-64 min-h-screen flex flex-col">
        <Topbar title="Partner Payouts" subtitle="Review partner wallet withdrawal requests, verify Bank/UPI details, settle with UTR or reject & refund" />
        <div className="p-6 space-y-5 flex-1">
          <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
            <button type="button" onClick={() => go({ tab: null })} className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer ${activeTab === 'queue' ? 'bg-[#0D47A1] text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>
              <Wallet size={14} /> Withdrawals Queue
              {pendingCount > 0 && <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${activeTab === 'queue' ? 'bg-amber-300 text-[#052355]' : 'bg-amber-100 text-amber-800'}`}>{pendingCount}</span>}
            </button>
            <button type="button" onClick={() => go({ tab: 'settings' })} className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer ${activeTab === 'settings' ? 'bg-[#0D47A1] text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>
              <Settings2 size={14} /> Withdrawal Settings
            </button>
          </div>

          {activeTab === 'settings' ? <SettingsPanel /> : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Pending Requests</p>
                  <p className="mt-1 text-2xl font-black text-amber-900">{money(totals.Pending || 0)}</p>
                  <p className="text-xs text-amber-700/80">{counts.Pending || 0} waiting for transfer</p>
                </div>
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Settled / Paid</p>
                  <p className="mt-1 text-2xl font-black text-emerald-900">{money(totals.Settled || 0)}</p>
                  <p className="text-xs text-emerald-700/80">{counts.Settled || 0} transferred</p>
                </div>
                <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700">Rejected &amp; Refunded</p>
                  <p className="mt-1 text-2xl font-black text-rose-900">{money(totals.Rejected || 0)}</p>
                  <p className="text-xs text-rose-700/80">{counts.Rejected || 0} refunded to wallets</p>
                </div>
              </div>

              <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center gap-2">
                  {STATUSES.map((s) => (
                    <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)} className={`rounded-full border px-3 py-1.5 text-xs font-bold cursor-pointer ${status === s ? 'border-[#0D47A1] bg-[#0D47A1] text-white' : 'border-slate-200 bg-white text-slate-600'}`}>
                      {s}{s !== 'All' && counts[s] != null ? ` (${counts[s]})` : ''}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400">From</label>
                    <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-0.5 rounded-lg border border-slate-200 px-2 py-1.5 text-xs" />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400">To</label>
                    <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-0.5 rounded-lg border border-slate-200 px-2 py-1.5 text-xs" />
                  </div>
                  <div className="relative w-56">
                    <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
                    <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Partner, phone, UTR, UPI" className="w-full rounded-lg border border-slate-200 py-1.5 pl-8 pr-2 text-xs" />
                  </div>
                  <SecondaryButton onClick={reload}><RefreshCw size={13} className="inline mr-1" />Refresh</SecondaryButton>
                  <PrimaryButton onClick={handleExport} disabled={exporting}><Download size={13} className="inline mr-1" />{exporting ? 'Exporting…' : 'Export CSV'}</PrimaryButton>
                </div>
              </div>

              <ErrorNote message={error} />

              <div className="bg-white rounded-2xl border border-[#E2E8F0] overflow-x-auto shadow-sm">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-[11px] uppercase font-black tracking-wider text-slate-400">
                      <th className="p-3 pl-5">Partner</th>
                      <th className="p-3">Requested</th>
                      <th className="p-3">Bank / UPI</th>
                      <th className="p-3">Amount</th>
                      <th className="p-3">UTR / Ref</th>
                      <th className="p-3">Status</th>
                      <th className="p-3 pr-5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows === null && <tr><td colSpan={7} className="p-6 text-center text-slate-400 font-semibold">Loading…</td></tr>}
                    {rows?.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-slate-400 font-semibold">No payout requests in this status.</td></tr>}
                    {rows?.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="p-3 pl-5">
                          <p className="font-bold text-slate-800">{r.partner?.name || '—'}</p>
                          <p className="text-[11px] text-slate-500">{r.partner?.phone}{r.partner?.humanId ? ` · ${r.partner.humanId}` : ''}</p>
                        </td>
                        <td className="p-3 text-xs text-slate-600">
                          {fmtDate(r.createdAt)}
                          <p className="text-[10px] font-bold text-slate-400">{r.payoutType}{r.source === 'b2b2c_or_legacy' ? ' · Legacy/B2B2C' : ''}</p>
                        </td>
                        <td className="p-3 text-xs text-slate-700">
                          <p className="font-semibold">{r.creditedTo || '—'}</p>
                          {r.accountSnapshot?.ifsc && <p className="text-[10px] text-slate-400">IFSC: {r.accountSnapshot.ifsc}</p>}
                        </td>
                        <td className="p-3">
                          <p className="font-black text-[#052355]">{money(r.netAmount)}</p>
                          {r.platformFee > 0 && <p className="text-[10px] text-slate-400">Base {money(r.baseAmount)} − Fee {money(r.platformFee)}</p>}
                        </td>
                        <td className="p-3 text-xs font-mono text-slate-600">{r.transactionId || '—'}</td>
                        <td className="p-3"><span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusTone(r.status)}`}>{r.status}</span></td>
                        <td className="p-3 pr-5 text-right">
                          <button type="button" onClick={() => openReview(r)} className="text-xs font-bold text-[#0D47A1] hover:underline cursor-pointer">
                            {r.status === 'Pending' ? 'Review & Pay' : 'View'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {selected && (
        <Modal title="Partner Withdrawal Review" subtitle={`${selected.partner?.name || 'Partner'} · ${selected.status}`} onClose={() => setSelected(null)} width="max-w-xl">
          <ErrorNote message={modalError} />
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <div><dt className="text-[10px] font-bold uppercase text-slate-400">Requested</dt><dd className="font-black text-[#052355]">{money(selected.baseAmount)}</dd></div>
              <div><dt className="text-[10px] font-bold uppercase text-slate-400">Fee</dt><dd className="font-bold text-slate-700">{money(selected.platformFee)}</dd></div>
              <div><dt className="text-[10px] font-bold uppercase text-slate-400">Net Payable</dt><dd className="font-black text-emerald-700">{money(selected.netAmount)}</dd></div>
            </div>

            <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 space-y-1.5 text-xs">
              <p className="flex items-center gap-1.5 font-black text-[#052355] uppercase tracking-wider text-[11px]"><Building2 size={14} /> Partner Frozen Payout Details</p>
              {selected.accountSnapshot ? (
                selected.accountSnapshot.type === 'upi' ? (
                  <p><strong>UPI ID:</strong> <span className="font-mono font-bold select-all">{selected.accountSnapshot.upiId || selected.creditedTo}</span></p>
                ) : (
                  <>
                    <p><strong>Holder Name:</strong> <span className="font-semibold">{selected.accountSnapshot.holderName || '—'}</span></p>
                    <p><strong>Bank Name:</strong> <span className="font-semibold">{selected.accountSnapshot.name || '—'}</span></p>
                    <p><strong>Account Number:</strong> <span className="font-mono font-bold select-all">{selected.accountSnapshot.accountNo || selected.creditedTo || '—'}</span></p>
                    <p><strong>IFSC Code:</strong> <span className="font-mono font-bold select-all">{selected.accountSnapshot.ifsc || '—'}</span></p>
                  </>
                )
              ) : (
                <p><strong>Account:</strong> {selected.creditedTo || '—'}</p>
              )}
            </div>

            {selected.status === 'Pending' ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-2.5">
                  <p className="text-xs font-black text-emerald-800">Mark Paid (After Bank / UPI Transfer)</p>
                  <input type="text" value={utr} onChange={(e) => setUtr(e.target.value)} placeholder="Enter real UTR / Bank Reference No. *" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono" />
                  <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional finance note" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs" />
                  <PrimaryButton disabled={busy || utr.trim().length < 3} onClick={handleSettle}>
                    <CheckCircle2 size={14} className="inline mr-1" /> Mark Paid {money(selected.netAmount)}
                  </PrimaryButton>
                </div>

                <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3.5 space-y-2.5">
                  <p className="text-xs font-black text-rose-800">Reject &amp; Refund to Partner Wallet</p>
                  <input type="text" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="Reason (required — e.g. Wrong IFSC / UPI failed)" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs" />
                  <button type="button" disabled={busy || rejectReason.trim().length < 3} onClick={handleReject} className="rounded-xl border border-rose-300 bg-white px-4 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50 cursor-pointer">
                    <XCircle size={14} className="inline mr-1" /> Reject &amp; Refund {money(selected.baseAmount)}
                  </button>
                </div>
              </div>
            ) : (
              <div className={`rounded-xl border p-3 text-xs font-semibold ${statusTone(selected.status)}`}>
                {selected.status === 'Settled' ? (
                  <>Settled on {fmtDate(selected.processedAt)} · Ref: <span className="font-mono">{selected.transactionId}</span>{selected.note ? ` · ${selected.note}` : ''}</>
                ) : (
                  <>Rejected on {fmtDate(selected.processedAt)} · Reason: {selected.rejectedReason} · {money(selected.baseAmount)} refunded to partner wallet.</>
                )}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

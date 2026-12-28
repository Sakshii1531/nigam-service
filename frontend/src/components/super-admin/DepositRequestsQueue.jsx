import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2, ChevronLeft, ChevronRight, Eye, Landmark, Loader2, RefreshCw, Search, Settings2, X, XCircle,
} from 'lucide-react';
import { apiRequest, resolveMediaUrl } from '../../lib/apiClient';
import { toolbarControlClass, inputClass, Field, ErrorNote, PrimaryButton } from './catalogue/ui';
import { rupees } from './store/storeFormat';

const STATUS_STYLE = {
  Pending: 'bg-amber-50 text-amber-700',
  Approved: 'bg-emerald-50 text-emerald-700',
  Rejected: 'bg-rose-50 text-rose-700',
};

export default function DepositRequestsQueue({ onChanged, onPendingCount }) {
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ page: 1, limit: 25, total: 0, totalPages: 1, pendingCount: 0 });
  const [status, setStatus] = useState('Pending');
  const [mode, setMode] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [approvingReq, setApprovingReq] = useState(null);
  const [approveLimitOverride, setApproveLimitOverride] = useState('');
  const [rejectingId, setRejectingId] = useState(null);
  const [rejectReason, setRejectReason] = useState('');

  // Inline payment info & limits config (shown live in Partner App & Admin drawer)
  const [showInfoForm, setShowInfoForm] = useState(false);
  const [loadingInfo, setLoadingInfo] = useState(false);
  const [payInfo, setPayInfo] = useState({
    upiId: '',
    accountName: '',
    bankName: '',
    accountNumber: '',
    ifscCode: '',
    minAmount: '500',
    maxAmount: '500000',
    presetsText: '5000, 10000, 15000, 20000, 50000',
  });
  const [savingInfo, setSavingInfo] = useState(false);
  const [infoMsg, setInfoMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: '25',
        status,
        ...(mode ? { mode } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      const res = await apiRequest(`/super-admin/partner-deposits/requests?${qs.toString()}`, { auth: true, envelope: true });
      setRows(res.data || []);
      const nextMeta = res.meta || { page: 1, limit: 25, total: 0, totalPages: 1, pendingCount: 0 };
      setMeta(nextMeta);
      onPendingCount?.(nextMeta.pendingCount || 0);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load deposit requests.');
    } finally {
      setLoading(false);
    }
  }, [page, status, mode, search, onPendingCount]);

  useEffect(() => {
    const t = setTimeout(load, search ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  useEffect(() => {
    if (!showInfoForm) return;
    setLoadingInfo(true);
    apiRequest('/super-admin/partner-deposits/payment-info', { auth: true })
      .then((d) => d && setPayInfo({
        upiId: d.upiId || '',
        accountName: d.accountName || '',
        bankName: d.bankName || '',
        accountNumber: d.accountNumber || '',
        ifscCode: d.ifscCode || '',
        minAmount: String(d.minAmount ?? 500),
        maxAmount: String(d.maxAmount ?? 500000),
        presetsText: Array.isArray(d.presets) && d.presets.length > 0 ? d.presets.join(', ') : '5000, 10000, 15000, 20000, 50000',
      }))
      .catch(() => {})
      .finally(() => setLoadingInfo(false));
  }, [showInfoForm]);

  const confirmApprove = async (e) => {
    e.preventDefault();
    if (!approvingReq) return;
    setBusyId(approvingReq.id);
    setError('');
    try {
      const body = approveLimitOverride.trim() !== '' ? { approvedStockLimit: Number(approveLimitOverride) } : {};
      await apiRequest(`/super-admin/partner-deposits/requests/${approvingReq.id}/approve`, {
        method: 'POST',
        auth: true,
        body,
      });
      setApprovingReq(null);
      setApproveLimitOverride('');
      await load();
      onChanged?.();
    } catch (err) {
      setError(err.message || 'Could not approve request.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (e) => {
    e.preventDefault();
    if (!rejectingId || rejectReason.trim().length < 3) return;
    setBusyId(rejectingId);
    setError('');
    try {
      await apiRequest(`/super-admin/partner-deposits/requests/${rejectingId}/reject`, {
        method: 'POST',
        auth: true,
        body: { rejectionReason: rejectReason.trim() },
      });
      setRejectingId(null);
      setRejectReason('');
      await load();
      onChanged?.();
    } catch (err) {
      setError(err.message || 'Could not reject request.');
    } finally {
      setBusyId(null);
    }
  };

  const savePaymentInfo = async (e) => {
    e.preventDefault();
    setSavingInfo(true);
    setInfoMsg('');
    setError('');
    try {
      const presets = payInfo.presetsText
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n > 0);
      if (presets.length === 0) {
        setError('Enter at least one preset amount (comma-separated numbers).');
        setSavingInfo(false);
        return;
      }
      const updated = await apiRequest('/super-admin/partner-deposits/payment-info', {
        method: 'PUT',
        auth: true,
        body: {
          upiId: payInfo.upiId,
          accountName: payInfo.accountName,
          bankName: payInfo.bankName,
          accountNumber: payInfo.accountNumber,
          ifscCode: payInfo.ifscCode,
          minAmount: Number(payInfo.minAmount),
          maxAmount: Number(payInfo.maxAmount),
          presets,
        },
      });
      if (updated?.presets) {
        setPayInfo((p) => ({
          ...p,
          minAmount: String(updated.minAmount ?? p.minAmount),
          maxAmount: String(updated.maxAmount ?? p.maxAmount),
          presetsText: updated.presets.join(', '),
        }));
      }
      setInfoMsg('Deposit settings saved and updated live in the Partner App & Admin drawer.');
    } catch (err) {
      setError(err.message || 'Could not save payment info.');
    } finally {
      setSavingInfo(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 bg-white p-3 rounded-2xl border border-slate-200/80">
        <div className="relative flex-1 min-w-52">
          <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
          <input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search partner, ID, phone or UTR…"
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold outline-none focus:bg-white focus:border-[#0D47A1]"
          />
        </div>
        <select className={toolbarControlClass} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="Pending">Pending</option>
          <option value="Approved">Approved</option>
          <option value="Rejected">Rejected</option>
          <option value="All">All statuses</option>
        </select>
        <select className={toolbarControlClass} value={mode} onChange={(e) => { setMode(e.target.value); setPage(1); }}>
          <option value="">All modes</option>
          <option value="manual_proof">Manual Proof (UPI/Bank)</option>
          <option value="razorpay">Online (Razorpay)</option>
        </select>
        <button
          type="button"
          onClick={() => setShowInfoForm((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${showInfoForm ? 'border-[#0D47A1] bg-blue-50 text-[#0D47A1]' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
        >
          <Settings2 size={14} /> Deposit Settings
        </button>
        <button type="button" onClick={load} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer">
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {/* Editable NCC Payment Instructions */}
      {showInfoForm && (
        <form onSubmit={savePaymentInfo} className="bg-white rounded-2xl border border-blue-200 p-4 space-y-3 shadow-xs">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-extrabold text-[#052355] flex items-center gap-1.5">
              <Landmark size={14} className="text-[#0D47A1]" /> Deposit Settings (NCC UPI / Bank &amp; Amount Limits)
            </h4>
            <button type="button" onClick={() => setShowInfoForm(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X size={16} /></button>
          </div>
          {loadingInfo ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs font-semibold text-slate-400">
              <Loader2 size={15} className="animate-spin" /> Loading deposit settings…
            </div>
          ) : (
            <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="UPI ID">
              <input className={inputClass} value={payInfo.upiId} onChange={(e) => setPayInfo((p) => ({ ...p, upiId: e.target.value }))} placeholder="ncc@upi" />
            </Field>
            <Field label="Account Holder Name">
              <input className={inputClass} value={payInfo.accountName} onChange={(e) => setPayInfo((p) => ({ ...p, accountName: e.target.value }))} placeholder="Nigam Care Company" />
            </Field>
            <Field label="Bank Name">
              <input className={inputClass} value={payInfo.bankName} onChange={(e) => setPayInfo((p) => ({ ...p, bankName: e.target.value }))} placeholder="HDFC Bank" />
            </Field>
            <Field label="Account Number">
              <input className={inputClass} value={payInfo.accountNumber} onChange={(e) => setPayInfo((p) => ({ ...p, accountNumber: e.target.value }))} placeholder="502000..." />
            </Field>
            <Field label="IFSC Code">
              <input className={inputClass} value={payInfo.ifscCode} onChange={(e) => setPayInfo((p) => ({ ...p, ifscCode: e.target.value.toUpperCase() }))} placeholder="HDFC0001234" />
            </Field>
          </div>
          <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Minimum Deposit (₹)">
              <input required type="number" min={1} className={inputClass} value={payInfo.minAmount} onChange={(e) => setPayInfo((p) => ({ ...p, minAmount: e.target.value }))} />
            </Field>
            <Field label="Maximum Deposit (₹)">
              <input required type="number" min={1} className={inputClass} value={payInfo.maxAmount} onChange={(e) => setPayInfo((p) => ({ ...p, maxAmount: e.target.value }))} />
            </Field>
            <Field label="Preset Buttons (₹, comma-separated)">
              <input required className={inputClass} value={payInfo.presetsText} onChange={(e) => setPayInfo((p) => ({ ...p, presetsText: e.target.value }))} placeholder="5000, 10000, 15000, 20000, 50000" />
            </Field>
          </div>
          {infoMsg && <p className="text-xs font-bold text-emerald-700">{infoMsg}</p>}
          <PrimaryButton type="submit" disabled={savingInfo}>{savingInfo ? 'Saving…' : 'Save Deposit Settings'}</PrimaryButton>
            </>
          )}
        </form>
      )}

      {error && <ErrorNote message={error} />}

      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[780px]">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-100 text-[11px] font-black text-slate-500 uppercase tracking-wider">
                <th className="p-4">Partner</th>
                <th className="p-4">Method &amp; UTR</th>
                <th className="p-4 text-right">Amount</th>
                <th className="p-4">Proof</th>
                <th className="p-4">Status</th>
                <th className="p-4">Date</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && rows.length === 0 ? (
                <tr><td colSpan={7} className="p-10 text-center text-slate-400"><Loader2 className="animate-spin mx-auto" /></td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={7} className="p-10 text-center text-slate-400 font-semibold">No deposit requests found.</td></tr>
              ) : rows.map((r) => (
                <tr key={r.id} className="hover:bg-blue-50/20">
                  <td className="p-4">
                    <p className="font-extrabold text-slate-900">{r.partner?.name || 'Partner'}</p>
                    <p className="text-[11px] font-mono text-slate-400">{r.partner?.humanId}{r.partner?.city ? ` · ${r.partner.city}` : ''}</p>
                  </td>
                  <td className="p-4">
                    <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${r.mode === 'razorpay' ? 'bg-blue-50 text-[#0D47A1]' : 'bg-purple-50 text-purple-700'}`}>
                      {r.paymentMethod}
                    </span>
                    <p className="font-mono text-[11px] text-slate-600 mt-0.5">{r.paymentReference || '—'}</p>
                    {r.partnerNote && <p className="text-[10px] text-slate-400 mt-0.5">{r.partnerNote}</p>}
                  </td>
                  <td className="p-4 text-right font-black text-slate-900">{rupees(r.amount)}</td>
                  <td className="p-4">
                    {r.proofImageUrl ? (
                      <button
                        type="button"
                        onClick={() => setPreviewUrl(resolveMediaUrl(r.proofImageUrl))}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-[#0D47A1] hover:bg-blue-50 cursor-pointer"
                      >
                        <Eye size={13} /> Screenshot
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400">—</span>
                    )}
                  </td>
                  <td className="p-4">
                    <span className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold whitespace-nowrap ${STATUS_STYLE[r.status] || STATUS_STYLE.Pending}`}>
                      {r.status}
                    </span>
                    {r.status === 'Rejected' && r.rejectionReason && (
                      <p className="text-[10px] text-rose-600 mt-0.5 max-w-[180px]">{r.rejectionReason}</p>
                    )}
                  </td>
                  <td className="p-4 text-slate-500 whitespace-nowrap">
                    {new Date(r.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </td>
                  <td className="p-4 text-right">
                    {r.status === 'Pending' && r.mode === 'manual_proof' ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => { setApprovingReq(r); setApproveLimitOverride(''); }}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-2.5 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                        >
                          <CheckCircle2 size={13} /> Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => { setRejectingId(r.id); setRejectReason(''); }}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 cursor-pointer"
                        >
                          <XCircle size={13} /> Reject
                        </button>
                      </div>
                    ) : r.status === 'Pending' && r.mode === 'razorpay' ? (
                      <span className="text-[10px] text-slate-400 font-semibold">Awaiting gateway</span>
                    ) : (
                      <span className="text-[10px] text-slate-400">{r.reviewedBy || 'Auto'}</span>
                    )}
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
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"><ChevronLeft size={14} /></button>
              Page {meta.page} of {meta.totalPages}
              <button type="button" disabled={page >= meta.totalPages} onClick={() => setPage((p) => p + 1)} className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"><ChevronRight size={14} /></button>
            </div>
          </div>
        )}
      </div>

      {/* Approve Confirmation Modal */}
      {approvingReq && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setApprovingReq(null)}>
          <form onSubmit={confirmApprove} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm bg-white rounded-2xl p-5 shadow-2xl space-y-3">
            <h4 className="text-sm font-black text-slate-900">Approve Security Deposit</h4>
            <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3 text-xs space-y-1">
              <p className="font-extrabold text-slate-900">{approvingReq.partner?.name} <span className="font-mono text-[11px] text-slate-500">({approvingReq.partner?.humanId})</span></p>
              <p className="text-emerald-800 font-black text-base">+{rupees(approvingReq.amount)}</p>
              <p className="text-slate-600">{approvingReq.paymentMethod}{approvingReq.paymentReference ? ` · UTR: ${approvingReq.paymentReference}` : ''}</p>
            </div>
            <Field label="Optional: Override total Approved Limit (₹)">
              <input
                type="number"
                min={0}
                value={approveLimitOverride}
                onChange={(e) => setApproveLimitOverride(e.target.value)}
                placeholder="Leave blank to add amount automatically"
                className={inputClass}
              />
            </Field>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setApprovingReq(null)} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 cursor-pointer">Cancel</button>
              <button type="submit" disabled={busyId === approvingReq.id} className="rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50">
                {busyId === approvingReq.id ? 'Approving…' : 'Confirm Approve'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectingId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setRejectingId(null)}>
          <form onSubmit={handleReject} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm bg-white rounded-2xl p-5 shadow-2xl space-y-3">
            <h4 className="text-sm font-black text-slate-900">Reject Deposit Proof</h4>
            <p className="text-xs text-slate-500">The partner will see this reason and can re-submit corrected proof.</p>
            <input
              required
              minLength={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. UTR not found in bank statement"
              className={inputClass}
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectingId(null)} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 cursor-pointer">Cancel</button>
              <button type="submit" disabled={busyId === rejectingId} className="rounded-xl bg-rose-600 hover:bg-rose-700 px-3.5 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50">
                Confirm Reject
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Screenshot Lightbox */}
      {previewUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-4" onClick={() => setPreviewUrl('')}>
          <div className="relative max-w-xl w-full bg-white rounded-2xl p-3 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => setPreviewUrl('')} className="absolute right-3 top-3 rounded-full bg-white/90 p-1.5 shadow cursor-pointer"><X size={16} /></button>
            <img src={previewUrl} alt="Deposit payment screenshot" className="max-h-[75vh] w-full object-contain rounded-xl" />
          </div>
        </div>
      )}
    </div>
  );
}

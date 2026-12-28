import { useEffect, useState } from 'react';
import { X, Zap, UploadCloud, CheckCircle2, Copy, Check, Loader2, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import { payWithRazorpay } from '../../lib/razorpayCheckout';
import { uploadImage } from '../../lib/uploadImage';

const DEFAULT_PRESETS = [5000, 10000, 15000, 20000, 50000];
const fmtRs = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export default function AddDepositModal({ open, onClose, paymentInfo = {}, partner = {}, onSuccess }) {
  const minAmount = Number(paymentInfo?.minAmount || 500);
  const maxAmount = Number(paymentInfo?.maxAmount || 500000);
  const presets = Array.isArray(paymentInfo?.presets) && paymentInfo.presets.length > 0
    ? paymentInfo.presets
    : DEFAULT_PRESETS;
  const [tab, setTab] = useState('online'); // 'online' | 'manual'
  const [amount, setAmount] = useState(String(presets[0] || minAmount));

  useEffect(() => {
    if (open) {
      setAmount(String(presets[0] || minAmount));
      setErr('');
    }
  }, [open, minAmount, presets.join(',')]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);
  const [method, setMethod] = useState('UPI');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  if (!open) return null;

  const copyText = (key, val) => {
    if (!val) return;
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1500);
  };

  const handleUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setErr('');
    try {
      const url = await uploadImage(file);
      setProofUrl(url);
    } catch (uploadErr) {
      setErr(uploadErr.message || 'Could not upload screenshot.');
    } finally {
      setUploading(false);
    }
  };

  const handlePayOnline = async (e) => {
    e.preventDefault();
    const num = Number(amount);
    if (!Number.isFinite(num) || num < minAmount) {
      setErr(`Minimum deposit amount is ${fmtRs(minAmount)}.`);
      return;
    }
    if (num > maxAmount) {
      setErr(`Maximum deposit amount is ${fmtRs(maxAmount)}.`);
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const init = await apiRequest('/service-provider/deposit/initiate-online', {
        method: 'POST',
        auth: true,
        body: { amount: num, partnerNote: note.trim() },
      });
      await payWithRazorpay({
        razorpay: init.razorpay,
        verifyPath: `/service-provider/deposit/requests/${init.requestId}/verify-online`,
        name: 'Nigam Care',
        description: `Refundable Security Deposit — ${fmtRs(num)}`,
        prefill: { name: partner?.name, contact: partner?.phone },
      });
      onSuccess?.(`Security deposit of ${fmtRs(num)} verified! Your stock limit has been updated.`);
      onClose();
    } catch (payErr) {
      setErr(payErr.message || 'Payment did not complete. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitProof = async (e) => {
    e.preventDefault();
    const num = Number(amount);
    if (!Number.isFinite(num) || num < minAmount) {
      setErr(`Minimum deposit amount is ${fmtRs(minAmount)}.`);
      return;
    }
    if (num > maxAmount) {
      setErr(`Maximum deposit amount is ${fmtRs(maxAmount)}.`);
      return;
    }
    if (reference.trim().length < 6) {
      setErr('Enter a valid UTR / transaction reference (at least 6 characters).');
      return;
    }
    if (!proofUrl) {
      setErr('Please upload your payment screenshot before submitting.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await apiRequest('/service-provider/deposit/submit-proof', {
        method: 'POST',
        auth: true,
        body: {
          amount: num,
          paymentMethod: method,
          paymentReference: reference.trim(),
          proofImageUrl: proofUrl,
          partnerNote: note.trim(),
        },
      });
      setReference('');
      setNote('');
      setProofUrl('');
      onSuccess?.(`Payment proof for ${fmtRs(num)} submitted! Waiting for NCC Admin verification.`);
      onClose();
    } catch (subErr) {
      setErr(subErr.message || 'Could not submit deposit proof.');
    } finally {
      setBusy(false);
    }
  };

  const hasBankDetails = Boolean(paymentInfo?.upiId || paymentInfo?.accountNumber);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4" onClick={onClose}>
      <div
        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100 bg-slate-50/70">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#0D47A1]">Refundable Security Deposit</p>
            <h3 className="text-base font-black text-[#052355]">Add / Top Up Deposit</h3>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 gap-1.5 p-2 mx-4 mt-4 rounded-2xl bg-slate-100">
          <button
            type="button"
            onClick={() => { setTab('online'); setErr(''); }}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold transition-all cursor-pointer ${
              tab === 'online' ? 'bg-white text-[#0D47A1] shadow-xs' : 'text-slate-500'
            }`}
          >
            <Zap className="h-3.5 w-3.5" /> Pay Online (Instant)
          </button>
          <button
            type="button"
            onClick={() => { setTab('manual'); setErr(''); }}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold transition-all cursor-pointer ${
              tab === 'manual' ? 'bg-white text-[#0D47A1] shadow-xs' : 'text-slate-500'
            }`}
          >
            <UploadCloud className="h-3.5 w-3.5" /> UPI / Bank Proof
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4 text-left">
          {/* Amount Presets (shared) */}
          <div className="space-y-2">
            <label className="text-[11px] font-bold text-slate-600 block">Select Amount (₹)</label>
            <div className="flex flex-wrap gap-1.5">
              {presets.map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => { setAmount(String(val)); setErr(''); }}
                  className={`rounded-xl border px-3 py-1.5 text-[11px] font-bold cursor-pointer ${
                    Number(amount) === val
                      ? 'border-[#0D47A1] bg-blue-50 text-[#0D47A1]'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-[#0D47A1]'
                  }`}
                >
                  {fmtRs(val)}
                </button>
              ))}
            </div>
            <input
              type="number"
              min={minAmount}
              max={maxAmount}
              value={amount}
              onChange={(e) => { setAmount(e.target.value); setErr(''); }}
              placeholder={`Custom amount (${fmtRs(minAmount)} – ${fmtRs(maxAmount)})`}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-bold text-slate-900 outline-none focus:bg-white focus:border-[#0D47A1]"
            />
          </div>

          {err && (
            <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
              {err}
            </p>
          )}

          {tab === 'online' ? (
            <form onSubmit={handlePayOnline} className="space-y-3">
              <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-3 flex items-start gap-2.5 text-[11px] text-slate-700">
                <ShieldCheck className="h-4 w-4 text-[#0D47A1] shrink-0 mt-0.5" />
                <p>
                  Paid securely via Razorpay (UPI / Card / NetBanking). Your deposit is <b>refundable</b>, never deducted on normal job use, and unlocks equal spare-part stock limit immediately.
                </p>
              </div>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
                placeholder="Optional note (e.g. Initial joining deposit)"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium outline-none focus:bg-white focus:border-[#0D47A1]"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-2xl bg-[#0D47A1] hover:bg-[#0A3F91] disabled:opacity-50 text-white py-3.5 text-sm font-extrabold flex items-center justify-center gap-2 shadow-md cursor-pointer"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                {busy ? 'Opening Checkout…' : `Pay ${fmtRs(amount || 0)} Securely`}
              </button>
            </form>
          ) : (
            <form noValidate onSubmit={handleSubmitProof} className="space-y-3">
              {/* NCC Payment Details */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs">
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Pay NCC Account First</p>
                {hasBankDetails ? (
                  <div className="space-y-1.5">
                    {paymentInfo.upiId && (
                      <div className="flex items-center justify-between gap-2 bg-white rounded-xl px-2.5 py-1.5 border border-slate-200">
                        <div>
                          <span className="text-[9px] text-slate-400 uppercase font-bold block">UPI ID</span>
                          <span className="font-mono font-bold text-[#052355]">{paymentInfo.upiId}</span>
                        </div>
                        <button type="button" onClick={() => copyText('upi', paymentInfo.upiId)} className="text-[#0D47A1] p-1 cursor-pointer">
                          {copiedKey === 'upi' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    )}
                    {paymentInfo.accountNumber && (
                      <div className="bg-white rounded-xl px-2.5 py-2 border border-slate-200 space-y-0.5 text-[11px]">
                        <p className="font-bold text-[#052355]">{paymentInfo.accountName || 'Nigam Care Company'}</p>
                        {paymentInfo.bankName && <p className="text-slate-600">{paymentInfo.bankName}</p>}
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-slate-800">A/C: {paymentInfo.accountNumber}</span>
                          <button type="button" onClick={() => copyText('acc', paymentInfo.accountNumber)} className="text-[#0D47A1] p-0.5 cursor-pointer">
                            {copiedKey === 'acc' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                        {paymentInfo.ifscCode && <p className="font-mono text-slate-600">IFSC: {paymentInfo.ifscCode}</p>}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-[11px] text-amber-800 bg-amber-50 rounded-xl p-2 border border-amber-200">
                    Pay via NCC&apos;s official UPI / Bank account shared by your coordinator, then upload the receipt below.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Method</label>
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold outline-none focus:border-[#0D47A1]"
                  >
                    <option value="UPI">UPI</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">UTR / Ref No. *</label>
                  <input
                    required
                    minLength={6}
                    value={reference}
                    onChange={(e) => { setReference(e.target.value); setErr(''); }}
                    placeholder="e.g. 436123456789"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-mono font-bold outline-none focus:bg-white focus:border-[#0D47A1]"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Payment Screenshot *</label>
                <label className="flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 hover:border-[#0D47A1] hover:bg-blue-50/40 px-3 py-4 text-xs font-bold text-slate-600 cursor-pointer transition-colors">
                  {uploading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-[#0D47A1]" /> Uploading…
                    </>
                  ) : proofUrl ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Screenshot uploaded — tap to replace
                    </>
                  ) : (
                    <>
                      <UploadCloud className="h-4 w-4 text-[#0D47A1]" /> Tap to upload screenshot (PNG / JPG)
                    </>
                  )}
                  <input type="file" accept="image/*" onChange={handleUpload} disabled={uploading} className="hidden" />
                </label>
                {proofUrl && (
                  <img src={proofUrl} alt="Payment proof preview" className="mt-2 h-28 w-full object-contain rounded-xl border border-slate-200 bg-slate-50" />
                )}
              </div>

              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
                placeholder="Optional note for NCC accounts team"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium outline-none focus:bg-white focus:border-[#0D47A1]"
              />

              <button
                type="submit"
                disabled={busy || uploading}
                className="w-full rounded-2xl bg-[#0D47A1] hover:bg-[#0A3F91] disabled:opacity-50 text-white py-3.5 text-sm font-extrabold flex items-center justify-center gap-2 shadow-md cursor-pointer"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                {busy ? 'Submitting…' : 'Submit Proof for Verification'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

// The first visit of an AMC bought through the AMC journey: before billing, the
// technician photographs the appliance and its serial label (or reuses the
// already-uploaded inspection photos on this job), notes the serial number and
// model, and passes or fails the check. Passing starts the AMC today.
import { useState } from 'react';
import { Camera, CheckCircle2, ClipboardCheck, LoaderCircle, XCircle } from 'lucide-react';
import { apiRequest, resolveMediaUrl } from '../../../lib/apiClient';

function PhotoInput({ label, file, existingUrl, onChange }) {
  const ready = Boolean(file || existingUrl);
  return (
    <label className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed p-3 text-center text-[11px] font-bold transition ${ready ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-slate-300 bg-white text-slate-600 hover:border-amber-400'}`}>
      {existingUrl && !file ? (
        <img src={resolveMediaUrl(existingUrl)} alt={label} className="h-10 w-10 rounded-lg object-cover border border-emerald-200" />
      ) : ready ? (
        <CheckCircle2 size={20} />
      ) : (
        <Camera size={20} />
      )}
      <span className="leading-tight">
        {file ? `${label} · replaced` : existingUrl ? `${label} · saved` : label}
      </span>
      {existingUrl && !file && (
        <span className="text-[9.5px] font-semibold text-emerald-700/80">Tap to retake</span>
      )}
      <input type="file" accept="image/*" capture="environment" className="sr-only" aria-label={label} onChange={(e) => onChange(e.target.files?.[0] || null)} />
    </label>
  );
}

export default function AmcFirstVisitCheck({ job, onDone }) {
  const existingProductUrl = (job?.diagnosis?.photos?.product || '').trim();
  const existingSerialUrl = (job?.diagnosis?.photos?.serial || '').trim();
  const [product, setProduct] = useState(null), [serial, setSerial] = useState(null);
  const [f, setF] = useState({ serialNumber: '', model: '', condition: 'Working', note: '' });
  const [failing, setFailing] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function send(result) {
    setError('');
    if (!product && !existingProductUrl) return setError('Take a photo of the whole appliance');
    if (result === 'Passed' && !serial && !existingSerialUrl && !f.serialNumber.trim()) return setError('Take a photo of the serial label or type the serial number');
    if (result === 'Failed' && !f.note.trim()) return setError('Write why the appliance cannot be covered');
    const body = new FormData();
    body.append('result', result);
    for (const [k, v] of Object.entries(f)) if (v.trim()) body.append(k, v.trim());
    if (product) body.append('product', product);
    if (serial) body.append('serial', serial);
    setBusy(true);
    try { onDone(await apiRequest(`/amc/partner/jobs/${job.id}/inspection`, { method: 'POST', auth: true, body, silentError: true })); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const input = 'mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#0D47A1]';
  return (
    <section aria-label="AMC first-visit check" className="space-y-3 rounded-2xl border-2 border-amber-300 bg-amber-50/80 p-4 text-left">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <ClipboardCheck size={20} className="mt-0.5 shrink-0 text-amber-700" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-sm font-extrabold text-slate-900">AMC First-Visit Check</p>
              <span className="rounded-full bg-amber-200/80 px-2 py-0.5 text-[9.5px] font-black uppercase tracking-wide text-amber-900">
                Required
              </span>
            </div>
            <p className="text-[11px] leading-4 text-slate-600 mt-0.5">
              {existingProductUrl
                ? 'Your inspection photos are already attached below. Confirm the appliance condition and tap Passed to activate the AMC.'
                : "This customer's AMC starts on this visit. Verify the appliance and tap Passed to activate cover."}
            </p>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <PhotoInput label="Appliance photo" file={product} existingUrl={existingProductUrl} onChange={setProduct} />
        <PhotoInput label="Serial label" file={serial} existingUrl={existingSerialUrl} onChange={setSerial} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="text-[11px] font-bold text-slate-600">Serial number (optional if photo added)<input className={input} value={f.serialNumber} onChange={(e) => setF({ ...f, serialNumber: e.target.value })} /></label>
        <label className="text-[11px] font-bold text-slate-600">Model (optional)<input className={input} value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} /></label>
      </div>
      <label className="block text-[11px] font-bold text-slate-600">Condition<select className={input} value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value })}><option>Working</option><option>Working after minor repair</option><option>Not working</option></select></label>
      {failing && <label className="block text-[11px] font-bold text-slate-600">Why can&apos;t it be covered?<textarea className={input} rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. Compressor dead, needs replacement first" /></label>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-2.5 text-xs font-semibold text-red-700">{error}</p>}
      {!failing ? (
        <div className="flex flex-col sm:flex-row gap-2">
          <button type="button" disabled={busy} onClick={() => send('Passed')} className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 py-3 text-xs font-bold text-white disabled:opacity-60 cursor-pointer">
            {busy ? <LoaderCircle size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
            Passed, Start AMC
          </button>
          <button type="button" disabled={busy} onClick={() => setFailing(true)} className="flex items-center justify-center gap-1.5 rounded-2xl border border-red-200 bg-white hover:bg-red-50 px-3 py-3 text-xs font-bold text-red-700 cursor-pointer">
            <XCircle size={14} />Can&apos;t accept
          </button>
        </div>
      ) : (
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={() => send('Failed')} className="flex-1 rounded-2xl bg-red-600 hover:bg-red-700 py-3 text-xs font-bold text-white disabled:opacity-60 cursor-pointer">{busy ? 'Saving…' : 'Confirm: not accepted'}</button>
          <button type="button" onClick={() => setFailing(false)} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs font-bold text-slate-600 cursor-pointer">Back</button>
        </div>
      )}
    </section>
  );
}

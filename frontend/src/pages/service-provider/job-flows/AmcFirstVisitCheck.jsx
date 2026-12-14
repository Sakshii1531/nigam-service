// The first visit of an AMC bought through the AMC journey: before billing, the
// technician photographs the appliance and its serial label, notes the serial
// number and model, and passes or fails the check. Passing starts the AMC today.
import { useState } from 'react';
import { Camera, CheckCircle2, ClipboardCheck, LoaderCircle, XCircle } from 'lucide-react';
import { apiRequest } from '../../../lib/apiClient';

function PhotoInput({ label, file, onChange }) {
  return <label className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed p-3 text-center text-[11px] font-bold ${file ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-slate-300 bg-white text-slate-600'}`}>
    {file ? <CheckCircle2 size={20} /> : <Camera size={20} />}
    <span>{file ? `${label} · added` : label}</span>
    <input type="file" accept="image/*" capture="environment" className="sr-only" aria-label={label} onChange={(e) => onChange(e.target.files?.[0] || null)} />
  </label>;
}

export default function AmcFirstVisitCheck({ job, onDone }) {
  const [product, setProduct] = useState(null), [serial, setSerial] = useState(null);
  const [f, setF] = useState({ serialNumber: '', model: '', condition: 'Working', note: '' });
  const [failing, setFailing] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function send(result) {
    setError('');
    if (!product) return setError('Take a photo of the whole appliance');
    if (result === 'Passed' && !serial && !f.serialNumber.trim()) return setError('Take a photo of the serial label or type the serial number');
    if (result === 'Failed' && !f.note.trim()) return setError('Write why the appliance cannot be covered');
    const body = new FormData();
    body.append('result', result);
    for (const [k, v] of Object.entries(f)) if (v.trim()) body.append(k, v.trim());
    body.append('product', product);
    if (serial) body.append('serial', serial);
    setBusy(true);
    try { onDone(await apiRequest(`/amc/partner/jobs/${job.id}/inspection`, { method: 'POST', auth: true, body, silentError: true })); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const input = 'mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#7C4DFF]';
  return <section aria-label="AMC first-visit check" className="space-y-3 rounded-2xl border-2 border-amber-300 bg-amber-50/70 p-4">
    <div className="flex items-start gap-2"><ClipboardCheck size={20} className="mt-0.5 shrink-0 text-amber-700" /><div><p className="text-sm font-extrabold text-slate-900">AMC first-visit check</p><p className="text-[11px] leading-4 text-slate-600">This customer's AMC starts on this visit. Check the appliance before servicing it: the photos and serial number are its proof of cover.</p></div></div>
    <div className="grid grid-cols-2 gap-2"><PhotoInput label="Photo of the appliance" file={product} onChange={setProduct} /><PhotoInput label="Photo of the serial label" file={serial} onChange={setSerial} /></div>
    <div className="grid grid-cols-2 gap-2">
      <label className="text-[11px] font-bold text-slate-600">Serial number<input className={input} value={f.serialNumber} onChange={(e) => setF({ ...f, serialNumber: e.target.value })} /></label>
      <label className="text-[11px] font-bold text-slate-600">Model<input className={input} value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} placeholder={job?.amc?.planName ? '' : ''} /></label>
    </div>
    <label className="block text-[11px] font-bold text-slate-600">Condition<select className={input} value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value })}><option>Working</option><option>Working after minor repair</option><option>Not working</option></select></label>
    {failing && <label className="block text-[11px] font-bold text-slate-600">Why can't it be covered?<textarea className={input} rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. Compressor dead, needs replacement first" /></label>}
    {error && <p role="alert" className="rounded-xl bg-red-50 p-2.5 text-xs font-semibold text-red-700">{error}</p>}
    {!failing ? <div className="flex gap-2">
      <button type="button" disabled={busy} onClick={() => send('Passed')} className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 py-3 text-xs font-bold text-white disabled:opacity-60">{busy ? <LoaderCircle size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}Passed, start AMC</button>
      <button type="button" disabled={busy} onClick={() => setFailing(true)} className="flex items-center justify-center gap-1.5 rounded-2xl border border-red-200 bg-white px-3 py-3 text-xs font-bold text-red-700"><XCircle size={14} />Can't accept</button>
    </div> : <div className="flex gap-2">
      <button type="button" disabled={busy} onClick={() => send('Failed')} className="flex-1 rounded-2xl bg-red-600 py-3 text-xs font-bold text-white disabled:opacity-60">{busy ? 'Saving…' : 'Confirm: not accepted'}</button>
      <button type="button" onClick={() => setFailing(false)} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs font-bold text-slate-600">Back</button>
    </div>}
  </section>;
}

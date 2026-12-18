// Police verification, repeated every 2 months: the upload card on the KYC &
// Verification screen, and the reminder on the dashboard when one is due.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Eye, LoaderCircle, ShieldAlert, ShieldCheck, Upload } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import FilePreview from '../partner-application/FilePreview';

const URL_BASE = '/service-provider/application/police';
const date = v => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const days = n => `${n} day${n === 1 ? '' : 's'}`;
const TONE = { 'Up to date': 'bg-green-50 text-green-700', 'Waiting for check': 'bg-blue-50 text-blue-800', 'Not due yet': 'bg-slate-100 text-slate-600', 'Due soon': 'bg-amber-50 text-amber-800', 'Upload again': 'bg-amber-50 text-amber-800', Overdue: 'bg-rose-50 text-rose-700' };
const HISTORY = { Submitted: 'Waiting for check', Verified: 'Accepted', Rejected: 'New copy needed' };

function sentence(p) {
  if (p.status === 'Waiting for check') return `NCC is checking the document you uploaded on ${date(p.lastUploadedAt)}.`;
  if (p.status === 'Overdue') return `It was due on ${date(p.dueAt)}. Please upload it now.`;
  if (p.status === 'Upload again') return 'NCC needs a new copy. Please upload it again.';
  if (p.status === 'Due soon') return `Upload it by ${date(p.dueAt)} (${days(p.daysLeft)} left).`;
  if (p.status === 'Up to date') return `Accepted. The next one is due by ${date(p.dueAt)}.`;
  return `Your first document is due by ${date(p.dueAt)}. You can also upload it now.`;
}

export function PoliceVerificationCard() {
  const [data, setData] = useState(null), [busy, setBusy] = useState(false), [viewing, setViewing] = useState(''), [error, setError] = useState(''), [done, setDone] = useState(false);
  const load = useCallback(() => apiRequest(URL_BASE, { auth: true }).then(setData).catch(e => setError(e.message)), []);
  useEffect(() => { load(); window.addEventListener('focus', load); return () => window.removeEventListener('focus', load); }, [load]);
  async function choose(file) {
    if (!file) return;
    setBusy(true); setError(''); setDone(false);
    try { const body = new FormData(); body.append('file', file); setData(await apiRequest(URL_BASE, { method: 'POST', auth: true, body })); setDone(true); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  if (!data?.applies) return error ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{error}</p> : null;
  const urgent = ['Overdue', 'Upload again', 'Due soon'].includes(data.status);
  return <section aria-labelledby="police-title" className={`rounded-2xl border bg-white p-4 shadow-sm ${data.status === 'Overdue' ? 'border-rose-300' : urgent ? 'border-amber-300' : 'border-slate-100'}`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><h3 id="police-title" className="text-sm font-semibold text-slate-900">Police verification</h3><p className="mt-0.5 text-xs leading-5 text-slate-500">Needed every 2 months.</p></div>
      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[data.status]}`}>{data.status}</span>
    </div>
    <p className="mt-3 text-sm leading-6 text-slate-700">{sentence(data)}</p>
    {data.message && <p className="mt-2 rounded-xl bg-amber-50 p-3 text-xs font-semibold leading-5 text-amber-900">NCC says: {data.message}</p>}
    {done && <p role="status" className="mt-2 rounded-xl bg-green-50 p-3 text-xs font-semibold text-green-800">Uploaded. You will be told once NCC has checked it.</p>}
    {data.canUpload && <label className={`mt-3 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold focus-within:ring-2 focus-within:ring-blue-300 ${urgent ? 'bg-[#0D47A1] text-white hover:bg-[#09377E]' : 'border border-slate-200 text-[#0D47A1] hover:bg-slate-50'}`}>
      {busy ? <LoaderCircle size={16} className="animate-spin" /> : <Upload size={16} />}{busy ? 'Uploading…' : 'Upload your police verification document'}
      <input type="file" className="sr-only" aria-label="Upload your police verification document" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={busy} onChange={e => { choose(e.target.files?.[0]); e.target.value = ''; }} />
    </label>}
    {data.canUpload && <p className="mt-2 text-center text-[11px] text-slate-400">Photo or PDF, up to 5 MB</p>}
    {error && <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">{error}</p>}
    {data.history.length > 0 && <div className="mt-4 border-t border-slate-100 pt-3"><p className="text-xs font-semibold text-slate-500">Your uploads</p>
      <ul className="mt-1 divide-y divide-slate-50">{data.history.map(h => <li key={h.id} className="py-2 text-xs"><div className="flex items-center justify-between gap-3"><span className="text-slate-700">{date(h.uploadedAt)} · {HISTORY[h.status]}</span><button type="button" onClick={() => setViewing(viewing === h.id ? '' : h.id)} aria-expanded={viewing === h.id} aria-label={`View document uploaded on ${date(h.uploadedAt)}`} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold text-[#0D47A1] hover:bg-slate-50"><Eye size={13} />{viewing === h.id ? 'Hide' : 'View'}</button></div>{viewing === h.id && <div className="mt-2"><FilePreview path={`${URL_BASE}/${h.id}`} title={`Uploaded on ${date(h.uploadedAt)}`} onClose={() => setViewing('')} /></div>}</li>)}</ul></div>}
  </section>;
}

/** On the dashboard only while the partner has something to do. */
export function PoliceReminder() {
  const [data, setData] = useState(null);
  useEffect(() => { apiRequest(URL_BASE, { auth: true, silentError: true }).then(setData).catch(() => {}); }, []);
  if (!data?.applies || !['Overdue', 'Upload again', 'Due soon'].includes(data.status)) return null;
  const overdue = data.status === 'Overdue', Icon = overdue ? ShieldAlert : ShieldCheck;
  return <Link to="/service-provider/verification" className={`flex items-center gap-3 rounded-2xl border p-4 ${overdue ? 'border-rose-200 bg-rose-50' : 'border-amber-200 bg-amber-50'}`}>
    <Icon size={22} className={`shrink-0 ${overdue ? 'text-rose-600' : 'text-amber-700'}`} />
    <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-slate-900">{overdue ? 'Police verification overdue' : 'Upload your police verification document'}</span><span className="mt-0.5 block text-xs leading-5 text-slate-600">{sentence(data)}</span></span>
    <ArrowRight size={16} className="shrink-0 text-slate-400" />
  </Link>;
}

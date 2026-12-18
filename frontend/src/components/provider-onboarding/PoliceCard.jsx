// Super Admin / ASM view of one partner's police verification: when it is due,
// every uploaded copy, and what NCC can do about it.
import { useState } from 'react';
import { Ban, Check, Eye, LoaderCircle, Phone, RotateCcw, Send } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import FilePreview from '../partner-application/FilePreview';
import { buttonClass, secondaryButtonClass, inputClass, Field, Panel, StatusBadge } from './shared';

// eslint-disable-next-line react-refresh/only-export-components
export const policeTone = { 'Up to date': 'green', 'Waiting for check': 'blue', 'Not due yet': 'slate', 'Due soon': 'amber', 'Upload again': 'amber', Overdue: 'red' };
// eslint-disable-next-line react-refresh/only-export-components
export const policeDays = p => (p.daysLeft > 0 ? `${p.daysLeft} day${p.daysLeft === 1 ? '' : 's'} left` : p.daysLeft === 0 ? 'due today' : `${-p.daysLeft} day${p.daysLeft === -1 ? '' : 's'} late`);
const date = v => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const ROW = { Submitted: ['blue', 'Waiting for check'], Verified: ['green', 'Accepted'], Rejected: ['amber', 'New copy asked'] };

export default function PoliceCard({ id, data, canManage, onSaved, reload }) {
  const p = data.police, acc = data.account, base = `/super-admin/service-partners/${id}/police`;
  const [busy, setBusy] = useState(''), [error, setError] = useState(''), [msg, setMsg] = useState(''), [asking, setAsking] = useState(false), [reason, setReason] = useState(''), [viewing, setViewing] = useState('');
  const waiting = p.history.find(h => h.status === 'Submitted');
  async function run(kind, work, done) { setBusy(kind); setError(''); setMsg(''); try { await work(); setMsg(done); } catch (e) { setError(e.message); } finally { setBusy(''); } }
  const view = row => setViewing(viewing === row.id ? '' : row.id);
  const preview = row => viewing === row.id && <FilePreview path={`${base}/${row.id}`} title={`Police verification uploaded on ${date(row.uploadedAt)}`} onClose={() => setViewing('')} />;
  const review = (action, message) => run(action, async () => { onSaved(await apiRequest(`${base}/${waiting.id}`, { method: 'POST', auth: true, body: { action, ...(message ? { message } : {}) } })); setAsking(false); setReason(''); }, action === 'accept' ? 'Accepted. The next 2 months count from the day it was uploaded.' : 'The partner has been asked for a new copy.');
  const remind = () => run('remind', async () => { const r = await apiRequest('/super-admin/service-partners/police/remind', { method: 'POST', auth: true, body: { ids: [id] } }); if (!r.sent) throw new Error('No reminder was sent. Reload and try again.'); await reload(); }, 'Reminder sent to the partner.');
  const suspend = () => { if (window.confirm(`Suspend ${acc.name}? They go offline and get no new jobs until a Super Admin reactivates them.`)) run('suspend', async () => { await apiRequest(`/super-admin/service-providers/${id}/status`, { method: 'PATCH', auth: true, body: { status: 'Inactive' } }); await reload(); }, 'Partner suspended. They are offline and get no new jobs.'); };
  const spin = kind => busy === kind && <LoaderCircle size={14} className="animate-spin" />;

  return <Panel title="Police verification" description="Needed every 2 months: first 2 months after joining, then 2 months after the last accepted copy was uploaded." action={p.applies ? <StatusBadge tone={policeTone[p.status]}>{p.status}</StatusBadge> : <StatusBadge tone="slate">Not needed now</StatusBadge>}>
    <div className="space-y-4">
      {!p.applies && <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">Only active partners need this. It starts once the partner is approved, and stops while an account is suspended.</p>}
      {p.applies && <dl className="grid gap-3 text-sm sm:grid-cols-3">
        {[['Due by', `${date(p.dueAt)} (${policeDays(p)})`], ['Last uploaded', p.lastUploadedAt ? date(p.lastUploadedAt) : 'Never'], ['Reminders sent', p.remindersSent ? `${p.remindersSent}, last ${date(p.lastReminderAt)}${p.lastReminderBy ? ` (${p.lastReminderBy})` : ''}` : 'None yet']].map(([k, v]) => <div key={k}><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{k}</dt><dd className="mt-0.5 text-slate-800">{v}</dd></div>)}
      </dl>}
      {waiting && canManage && <div className="space-y-3 rounded-xl border border-blue-100 bg-blue-50/50 p-4">
        <p className="text-sm font-semibold text-slate-800">New document uploaded on {date(waiting.uploadedAt)}. Open it, then accept it or ask for a new copy.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondaryButtonClass} disabled={Boolean(busy)} onClick={() => view(waiting)}><Eye size={14} />{viewing === waiting.id ? 'Hide document' : 'View document'}</button>
          <button type="button" className={buttonClass} disabled={Boolean(busy)} onClick={() => review('accept')}>{spin('accept') || <Check size={14} />}Accept</button>
          <button type="button" className={secondaryButtonClass} disabled={Boolean(busy)} aria-expanded={asking} onClick={() => setAsking(!asking)}><RotateCcw size={14} />Ask for a new copy</button>
        </div>
        {preview(waiting)}
        {asking && <form className="space-y-2" onSubmit={e => { e.preventDefault(); review('reupload', reason.trim()); }}><Field title="What is wrong? (sent to the partner)"><textarea className={inputClass} rows={2} required value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. The document is blurred. Upload a clear photo." /></Field><button className={buttonClass} disabled={Boolean(busy) || !reason.trim()}>{spin('reupload') || <Send size={14} />}Send to partner</button></form>}
      </div>}
      {p.applies && !waiting && canManage && <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass} disabled={Boolean(busy)} onClick={remind}>{spin('remind') || <Send size={14} />}Send reminder</button>
        {acc.phone && <a href={`tel:${acc.phone}`} className={secondaryButtonClass}><Phone size={14} />Call {acc.phone}</a>}
        {p.status === 'Overdue' && <button type="button" className={`${secondaryButtonClass} !text-red-700`} disabled={Boolean(busy)} onClick={suspend}>{spin('suspend') || <Ban size={14} />}Suspend partner</button>}
      </div>}
      {msg && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">{msg}</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-700">{error}</p>}
      <div><p className="text-xs font-bold text-slate-700">All uploads</p>
        {p.history.length ? <ul className="mt-2 space-y-2">{p.history.map(h => <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-sm"><span className="min-w-0"><strong>{date(h.uploadedAt)}</strong>{h.reviewedAt && <span className="text-xs text-slate-500"> · checked {date(h.reviewedAt)}{h.reviewedByName ? ` by ${h.reviewedByName}` : ''}</span>}{h.message && <span className="mt-0.5 block text-xs text-slate-500">Told the partner: {h.message}</span>}</span><span className="flex items-center gap-2"><StatusBadge tone={ROW[h.status][0]}>{ROW[h.status][1]}</StatusBadge><button type="button" className="inline-flex items-center gap-1 text-xs font-bold text-[#0D47A1]" disabled={Boolean(busy)} onClick={() => view(h)} aria-label={`View document uploaded on ${date(h.uploadedAt)}`}><Eye size={13} />{viewing === h.id ? 'Hide' : 'View'}</button></span>{!(waiting && canManage && h.id === waiting.id) && viewing === h.id && <div className="w-full">{preview(h)}</div>}</li>)}</ul> : <p className="mt-1 text-sm text-slate-500">Nothing uploaded yet.</p>}
      </div>
    </div>
  </Panel>;
}

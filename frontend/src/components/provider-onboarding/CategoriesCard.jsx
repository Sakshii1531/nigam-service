// The service categories an activated partner works in. Super Admin can add or
// remove listed categories at any time; everyone else sees the list.
import { useState } from 'react';
import { Check, LoaderCircle, Pencil, Wrench } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import { buttonClass, secondaryButtonClass, inputClass, Field, Panel } from './shared';

export default function CategoriesCard({ id, data, isSuper, onSaved }) {
  const acc = data.account, current = acc.categories || [];
  const [editing, setEditing] = useState(false), [listed, setListed] = useState([]), [chosen, setChosen] = useState([]), [note, setNote] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [msg, setMsg] = useState('');
  async function start() {
    setChosen(current.map(c => c.id)); setNote(''); setError(''); setMsg(''); setEditing(true);
    try { setListed(await apiRequest('/catalog/categories')); } catch (e) { setError(e.message); }
  }
  // A category the partner already has stays visible even if it has left the catalogue.
  const options = [...listed.map(c => ({ id: c.id, name: c.name })), ...current.filter(c => listed.length && !listed.some(l => l.id === c.id)).map(c => ({ ...c, name: `${c.name} (no longer listed)` }))];
  const added = options.filter(o => chosen.includes(o.id) && !current.some(c => c.id === o.id)), removed = current.filter(c => !chosen.includes(c.id));
  async function save(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      onSaved(await apiRequest(`/super-admin/service-partners/${id}/categories`, { method: 'POST', auth: true, body: { categories: chosen, ...(data.application ? { revision: data.application.revision } : {}), ...(note.trim() ? { note: note.trim() } : {}) } }));
      setEditing(false); setMsg('Saved. The partner has been told, and new job offers follow this list now.');
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return <Panel title="Service categories" icon={Wrench} description="The partner gets job offers only in these categories." action={isSuper && !editing && <button type="button" className={secondaryButtonClass} onClick={start}><Pencil size={14} />Change categories</button>}>
    {!editing && <div className="flex flex-wrap gap-2">{current.map(c => <span key={c.id} className="rounded-lg bg-blue-50 px-3 py-1.5 text-sm font-semibold text-[#0D47A1]">{c.name}</span>)}{(acc.otherSkills || []).map(s => <span key={s} className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm font-semibold text-slate-600">{s} (older skill)</span>)}{!current.length && !acc.otherSkills?.length && <p className="text-sm text-slate-500">None yet.</p>}</div>}
    {editing && <form onSubmit={save} className="space-y-4">
      {!listed.length && !error && <p className="flex items-center gap-2 text-sm text-slate-500"><LoaderCircle size={14} className="animate-spin" />Loading categories…</p>}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Service categories">{options.map(o => { const on = chosen.includes(o.id); return <label key={o.id} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold ${on ? 'border-[#0D47A1] bg-blue-50 text-[#0D47A1]' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}><input type="checkbox" className="accent-[#0D47A1]" checked={on} onChange={() => setChosen(on ? chosen.filter(c => c !== o.id) : [...chosen, o.id])} />{o.name}</label>; })}</div>
      {(added.length > 0 || removed.length > 0) && <div className="space-y-1 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{added.length > 0 && <p><strong>Adding:</strong> {added.map(c => c.name).join(', ')}</p>}{removed.length > 0 && <p><strong>Removing:</strong> {removed.map(c => c.name).join(', ')}. Jobs already accepted carry on; no new ones are offered.</p>}</div>}
      <Field title="Note (optional, kept in history)"><input className={inputClass} maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Completed washing machine training" /></Field>
      {!chosen.length && <p className="text-xs font-semibold text-red-700">Keep at least one category. To stop all jobs, suspend the partner instead.</p>}
      <div className="flex flex-wrap gap-2"><button className={buttonClass} disabled={busy || !chosen.length || (!added.length && !removed.length)}>{busy ? <LoaderCircle size={14} className="animate-spin" /> : <Check size={14} />}Save categories</button><button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => setEditing(false)}>Cancel</button></div>
    </form>}
    {msg && !editing && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">{msg}</p>}
    {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-700">{error}</p>}
  </Panel>;
}

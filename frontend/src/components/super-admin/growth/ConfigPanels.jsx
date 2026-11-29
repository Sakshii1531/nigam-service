import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../../../lib/apiClient';
import { ErrorNote, Field, inputClass, Modal, PrimaryButton, SecondaryButton, Toggle } from '../catalogue/ui';
import { ICONS, RankEmblem, StatusChip } from '../../service-provider/growth/shared';

const toLines = (text) => text.split('\n').map((s) => s.trim()).filter(Boolean);
const sorted = (list, field) => [...list].sort((a, b) => a[field] - b[field]);

/** Saves one changed part of the configuration; the rest goes back unchanged. */
async function saveConfig(config, changes) {
  const { revision, ranks, milestones, settings } = config;
  return apiRequest('/super-admin/partner-growth/config', { method: 'PUT', auth: true, silentError: true, body: { revision, ranks, milestones, settings, ...changes } });
}

function useSave(config, onSaved) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (changes, message) => {
    setBusy(true);
    setError('');
    try {
      onSaved(await saveConfig(config, changes), message);
      return true;
    } catch (err) {
      setError(err.message || 'Could not save.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { save, busy, error, setError };
}

function RankForm({ rank, onSave, onClose, busy, error }) {
  const [f, setF] = useState(() => ({ ...rank, perks: rank.perks.join('\n'), requirements: rank.requirements.join('\n'), responsibilities: rank.responsibilities.join('\n') }));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = (e) => {
    e.preventDefault();
    onSave({ ...f, minJobs: Number(f.minJobs), minRating: Number(f.minRating), perks: toLines(f.perks), requirements: toLines(f.requirements), responsibilities: toLines(f.responsibilities) });
  };
  return (
    <Modal title={rank.key ? `Edit ${rank.abbr}` : 'Add rank'} onClose={onClose} width="max-w-2xl">
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Rank name"><input required maxLength={60} className={inputClass} value={f.name} onChange={set('name')} /></Field>
        <Field label="Abbreviation"><input required maxLength={12} className={inputClass} value={f.abbr} onChange={set('abbr')} /></Field>
        <Field label="Starts at (eligible jobs)"><input required type="number" min="0" className={inputClass} value={f.minJobs} onChange={set('minJobs')} /></Field>
        <Field label="Minimum rating to be promoted" hint="0 means no rating requirement."><input type="number" min="0" max="5" step="0.1" className={inputClass} value={f.minRating} onChange={set('minRating')} /></Field>
        <Field label="Icon"><select className={inputClass} value={f.icon} onChange={set('icon')}>{Object.keys(ICONS).map((k) => <option key={k} value={k}>{k}</option>)}</select></Field>
        <Field label="Colour"><input type="color" className="h-10 w-16 cursor-pointer rounded-lg border border-slate-200" value={f.color} onChange={set('color')} /></Field>
        <Field label="About this rank" className="sm:col-span-2"><textarea rows={2} maxLength={600} className={inputClass} value={f.description} onChange={set('description')} /></Field>
        <Field label="Recognition (one per line)" hint="Do not promise money or cover here. Use the Benefits Manager, which has budgets and approvals."><textarea rows={3} className={inputClass} value={f.perks} onChange={set('perks')} /></Field>
        <Field label="Responsibilities (one per line)"><textarea rows={3} className={inputClass} value={f.responsibilities} onChange={set('responsibilities')} /></Field>
        <Field label="Other promotion requirements (one per line)" className="sm:col-span-2" hint="Shown to partners as guidance. Only jobs and rating are checked automatically."><textarea rows={2} className={inputClass} value={f.requirements} onChange={set('requirements')} /></Field>
        <Toggle label="Active" checked={f.isActive} onChange={(v) => setF({ ...f, isActive: v })} />
        <div className="flex flex-col gap-3 sm:col-span-2">
          <ErrorNote message={error} />
          <div className="flex justify-end gap-2"><SecondaryButton type="button" onClick={onClose}>Cancel</SecondaryButton><PrimaryButton type="submit" disabled={busy}>Save rank</PrimaryButton></div>
        </div>
      </form>
    </Modal>
  );
}

const NEW_RANK = { abbr: '', name: '', minJobs: '', minRating: 0, color: '#0B2A6B', icon: 'shield', description: '', perks: [], requirements: [], responsibilities: [], isActive: true };

export function RanksPanel({ config, canManage, onSaved, benefits, onEditBenefits }) {
  const { save, busy, error, setError } = useSave(config, onSaved);
  const [editing, setEditing] = useState(null);
  const ranks = sorted(config.ranks, 'minJobs');
  const [selectedKey, setSelectedKey] = useState(ranks[Math.min(2, ranks.length - 1)].key);
  const [tab, setTab] = useState('Benefits');
  const active = ranks.filter((r) => r.isActive);
  const range = (r) => {
    const next = active[active.findIndex((x) => x.key === r.key) + 1];
    if (!r.isActive) return `From ${r.minJobs.toLocaleString('en-IN')}`;
    return next ? `${r.minJobs.toLocaleString('en-IN')} – ${(next.minJobs - 1).toLocaleString('en-IN')}` : `${r.minJobs.toLocaleString('en-IN')}+`;
  };
  const selected = ranks.find((r) => r.key === selectedKey) || ranks[0];
  const linked = benefits.filter((b) => b.status !== 'Expired' && b.eligibility.groups.some((g) => g.conditions.some((c) => c.type === 'min_rank' && c.value === selected.key)));
  const details = tab === 'Requirements' ? [`${selected.minJobs.toLocaleString('en-IN')} eligible jobs`, ...(selected.minRating ? [`Rating ${selected.minRating}+`] : []), ...selected.requirements] : selected.perks;

  const saveRank = async (rank) => {
    const next = editing.key ? config.ranks.map((r) => (r.key === editing.key ? rank : r)) : [...config.ranks, rank];
    if (await save({ ranks: next }, `${rank.abbr} saved.`)) setEditing(null);
  };
  const remove = (r) => window.confirm(`Delete the rank ${r.abbr}? Partners' history keeps its name.`) && save({ ranks: config.ranks.filter((x) => x.key !== r.key) }, `${r.abbr} deleted.`);

  return (
    <div className="grid items-start gap-5 xl:grid-cols-3">
      <section className="rounded-2xl border border-slate-200 bg-white xl:col-span-2">
        <div className="flex items-center justify-between gap-3 p-4">
          <h2 className="text-base font-extrabold text-[#0A2257]">Career Rank Configuration</h2>
          {canManage && <PrimaryButton onClick={() => { setError(''); setEditing(NEW_RANK); }}><Plus size={14} /> Add New Rank</PrimaryButton>}
        </div>
        {!editing && <div className="px-4"><ErrorNote message={error} /></div>}
        <div className="overflow-x-auto">
          <table className="w-full text-sm" aria-label="Career ranks">
            <thead className="bg-slate-50 text-left text-xs text-slate-600"><tr><th className="p-3">Rank</th><th className="p-3">Abbreviation</th><th className="p-3">Job Range</th><th className="p-3">Badge</th><th className="p-3">Status</th><th className="p-3"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {ranks.map((r, i) => (
                <tr key={r.key} className={`border-t border-slate-100 ${r.key === selected.key ? 'bg-blue-50' : ''}`}>
                  <td className="p-3"><button type="button" aria-pressed={r.key === selected.key} onClick={() => setSelectedKey(r.key)} className="text-left font-semibold text-slate-800 hover:underline cursor-pointer">{i + 1}&nbsp;&nbsp;{r.name}</button></td>
                  <td className="p-3">{r.abbr}</td>
                  <td className="whitespace-nowrap p-3">{range(r)}</td>
                  <td className="p-3"><span className="inline-block rounded-full border-2 bg-white px-2.5 py-0.5 text-xs font-black whitespace-nowrap text-slate-900" style={{ borderColor: r.color }}>{r.abbr}</span></td>
                  <td className="p-3"><StatusChip status={r.isActive ? 'Active' : 'Paused'} /></td>
                  <td className="whitespace-nowrap p-3 text-right">
                    {canManage && (
                      <>
                        <button type="button" aria-label={`Edit ${r.abbr}`} onClick={() => { setError(''); setEditing(r); }} className="p-1.5 text-slate-500 hover:text-blue-700 cursor-pointer"><Pencil size={15} /></button>
                        <button type="button" aria-label={`Delete ${r.abbr}`} disabled={busy} onClick={() => remove(r)} className="p-1.5 text-slate-500 hover:text-red-600 cursor-pointer"><Trash2 size={15} /></button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-label="Selected rank details" className="rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="mb-3 text-base font-extrabold text-[#0A2257]">Selected Rank Details</h2>
        <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3">
          <RankEmblem abbr={selected.abbr} size={96} className="shrink-0" />
          <div><p className="text-lg font-black text-[#0A2257]">{selected.abbr}</p><p className="text-sm text-slate-700">{selected.name}</p><p className="mt-1 text-xs text-slate-600">{range(selected)} jobs</p></div>
        </div>
        <div role="tablist" aria-label="Rank details" className="mt-3 grid grid-cols-3 border-b border-slate-200">
          {['Benefits', 'Requirements', 'Recognition'].map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`border-b-2 py-2 text-xs font-bold cursor-pointer ${tab === t ? 'border-[#0D47A1] text-[#0D47A1]' : 'border-transparent text-slate-600'}`}>{t}</button>)}
        </div>
        <ul className="flex min-h-28 flex-col gap-2 py-4 text-sm text-slate-700">
          {tab === 'Benefits'
            ? (linked.length ? linked.map((b) => <li key={b.id} className="flex items-center justify-between gap-2"><span>{b.name}{b.valueText ? ` - ${b.valueText}` : ''}</span><StatusChip status={b.status} /></li>) : <li className="text-slate-500">No benefits start at this rank.</li>)
            : (details.length ? details.map((d) => <li key={d}>{d}</li>) : <li className="text-slate-500">Nothing added.</li>)}
        </ul>
        <button type="button" onClick={onEditBenefits} className="w-full rounded-xl bg-[#0A2257] py-2.5 text-sm font-bold text-white cursor-pointer">{canManage ? 'Edit Benefits' : 'View Benefits'}</button>
      </section>
      {editing && <RankForm key={editing.key || 'new'} rank={editing} busy={busy} error={error} onSave={saveRank} onClose={() => setEditing(null)} />}
    </div>
  );
}

export function MilestonesPanel({ config, canManage, onSaved }) {
  const { save, busy, error } = useSave(config, onSaved);
  const [list, setList] = useState(() => sorted(config.milestones, 'years'));
  const update = (i, k, v) => setList(list.map((m, j) => (j === i ? { ...m, [k]: v } : m)));
  return (
    <form onSubmit={(e) => { e.preventDefault(); save({ milestones: list.map((m) => ({ ...m, years: Number(m.years) })) }, 'Loyalty milestones saved.'); }} className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="text-base font-extrabold text-[#0A2257]">Loyalty Milestones</h2><p className="text-xs text-slate-600">Based only on completed years with NCC, separate from career rank.</p></div>
        {canManage && <SecondaryButton type="button" onClick={() => setList([...list, { years: '', title: '', color: '#D4A017', description: '', isActive: true }])}><Plus size={14} /> Add</SecondaryButton>}
      </div>
      <fieldset disabled={!canManage} className="flex flex-col gap-3">
        {list.map((m, i) => (
          <div key={m.key || `new-${i}`} className="grid items-end gap-3 border-t border-slate-100 pt-3 sm:grid-cols-[6rem_1fr_2fr_auto_auto_auto]">
            <Field label="Years"><input required type="number" min="1" max="60" className={inputClass} value={m.years} onChange={(e) => update(i, 'years', e.target.value)} /></Field>
            <Field label="Title"><input required maxLength={60} className={inputClass} value={m.title} onChange={(e) => update(i, 'title', e.target.value)} /></Field>
            <Field label="Description"><input maxLength={600} className={inputClass} value={m.description} onChange={(e) => update(i, 'description', e.target.value)} /></Field>
            <Field label="Colour"><input type="color" className="h-10 w-12 cursor-pointer rounded-lg border border-slate-200" value={m.color} onChange={(e) => update(i, 'color', e.target.value)} /></Field>
            <div className="pb-2.5"><Toggle label="Active" checked={m.isActive} disabled={!canManage} onChange={(v) => update(i, 'isActive', v)} /></div>
            <button type="button" aria-label={`Delete ${m.title || 'milestone'}`} onClick={() => setList(list.filter((_, j) => j !== i))} className="p-2.5 text-slate-500 hover:text-red-600 cursor-pointer"><Trash2 size={16} /></button>
          </div>
        ))}
      </fieldset>
      <ErrorNote message={error} />
      {canManage && <div><PrimaryButton type="submit" disabled={busy}>Save milestones</PrimaryButton></div>}
    </form>
  );
}

export function SettingsPanel({ config, canManage, onSaved }) {
  const { save, busy, error, setError } = useSave(config, onSaved);
  const [f, setF] = useState(() => ({ ...config.settings, jobMilestones: config.settings.jobMilestones.join(', ') }));
  const [job, setJob] = useState({ id: '', reason: '' });
  const [jobNote, setJobNote] = useState('');

  const changeJob = async (disqualified) => {
    setError('');
    setJobNote('');
    try {
      const res = await apiRequest(`/super-admin/partner-growth/jobs/${encodeURIComponent(job.id.trim())}/eligibility`, { method: 'POST', auth: true, silentError: true, body: { disqualified, reason: job.reason } });
      setJobNote(`${res.job} ${disqualified ? 'no longer counts' : 'counts again'}.`);
      setJob({ id: '', reason: '' });
    } catch (err) {
      setError(err.message || 'Could not change this job.');
    }
  };

  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <form onSubmit={(e) => { e.preventDefault(); save({ settings: { jobMilestones: [...new Set(f.jobMilestones.split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b), expiryNoticeDays: Number(f.expiryNoticeDays), anniversaryReportDays: Number(f.anniversaryReportDays), separateFinanceApprover: f.separateFinanceApprover } }, 'Settings saved.'); }} className="rounded-2xl border border-slate-200 bg-white p-4">
        <fieldset disabled={!canManage} className="flex flex-col gap-4">
          <h2 className="text-base font-extrabold text-[#0A2257]">Settings</h2>
          <Toggle label="The person who approves a claim cannot also record its payout" checked={f.separateFinanceApprover} disabled={!canManage} onChange={(v) => setF({ ...f, separateFinanceApprover: v })} />
          <Field label="Job achievements" hint="Completed-job counts that unlock an achievement, separated by commas."><input className={inputClass} value={f.jobMilestones} onChange={(e) => setF({ ...f, jobMilestones: e.target.value })} /></Field>
          <Field label="Tell partners a benefit is ending (days before)"><input type="number" min="1" max="90" className={inputClass} value={f.expiryNoticeDays} onChange={(e) => setF({ ...f, expiryNoticeDays: e.target.value })} /></Field>
          <Field label="Upcoming anniversaries in reports (days ahead)"><input type="number" min="1" max="365" className={inputClass} value={f.anniversaryReportDays} onChange={(e) => setF({ ...f, anniversaryReportDays: e.target.value })} /></Field>
          <ErrorNote message={error} />
          {canManage && <div><PrimaryButton type="submit" disabled={busy}>Save settings</PrimaryButton></div>}
        </fieldset>
      </form>
      {canManage && (
        <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4">
          <div><h2 className="text-base font-extrabold text-[#0A2257]">Job eligibility</h2><p className="text-xs text-slate-600">Stop a fake, duplicate or invalid completed job counting towards rank. Cancelled jobs never count. Every change is logged.</p></div>
          <Field label="Job ID"><input className={inputClass} value={job.id} onChange={(e) => setJob({ ...job, id: e.target.value })} /></Field>
          <Field label="Reason"><input maxLength={500} className={inputClass} value={job.reason} onChange={(e) => setJob({ ...job, reason: e.target.value })} /></Field>
          {jobNote && <p role="status" className="text-sm font-semibold text-emerald-700">{jobNote}</p>}
          <div className="flex gap-2">
            <PrimaryButton type="button" disabled={!job.id.trim() || job.reason.trim().length < 3} onClick={() => changeJob(true)}>Do not count</PrimaryButton>
            <SecondaryButton type="button" disabled={!job.id.trim() || job.reason.trim().length < 3} onClick={() => changeJob(false)}>Count again</SecondaryButton>
          </div>
        </section>
      )}
    </div>
  );
}

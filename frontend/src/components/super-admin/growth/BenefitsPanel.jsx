import { useState } from 'react';
import { Eye, Pencil, Plus, Trash2, Unlock } from 'lucide-react';
import { apiRequest } from '../../../lib/apiClient';
import { ErrorNote, Field, inputClass, Modal, PrimaryButton, SecondaryButton, Toggle } from '../catalogue/ui';
import { Criteria, FREQUENCY, GrowthIcon, ICONS, money, StatusChip } from '../../service-provider/growth/shared';

const API = '/super-admin/partner-growth/benefits';
const CLAIM_TYPE = { automatic: 'Automatic', reimbursement: 'Reimbursement', direct_payout: 'Direct payout', voucher: 'Voucher', physical: 'Physical benefit', insurance: 'Insurance', other: 'Other' };
const VALUE_TYPE = { amount: 'Money (₹)', percentage: 'Percentage', coverage: 'Insurance cover (₹)', item: 'Item or service' };
const CONDITION = { min_rank: 'Rank is at least', min_years: 'Years with NCC at least', min_jobs: 'Eligible jobs at least', min_rating: 'Rating at least', categories: 'Service category is', cities: 'Area is' };
const dateInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const numberOrNull = (v) => (v === '' || v === null ? null : Number(v));

const blank = (kind) => ({
  kind, name: '', category: '', description: '', icon: 'gift', valueType: 'item', amount: 0, valueText: '', frequency: 'one_time', customDays: null,
  eligibility: { logic: 'AND', groups: [] }, otherConditions: '', startDate: null, endDate: null, budget: null, perPartnerCap: null,
  claimRequired: true, claimType: 'physical', requiredDocuments: [], financeApproval: false, autoUnlock: true, visibility: 'all', terms: '',
});
const FIELDS = Object.keys(blank('benefit'));

function ConditionValue({ condition, onChange, ranks, options }) {
  const { type, value } = condition;
  if (type === 'min_rank') {
    return <select aria-label="Rank" className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>{ranks.map((r) => <option key={r.key} value={r.key}>{r.abbr} - {r.name}</option>)}</select>;
  }
  if (type === 'categories' || type === 'cities') {
    const list = [...new Set([...options[type], ...value])];
    return (
      <div className="flex flex-wrap gap-2">
        {!list.length && <span className="text-xs text-slate-500">Nothing to choose from yet.</span>}
        {list.map((x) => (
          <label key={x} className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <input type="checkbox" checked={value.includes(x)} onChange={(e) => onChange(e.target.checked ? [...value, x] : value.filter((v) => v !== x))} /> {x}
          </label>
        ))}
      </div>
    );
  }
  return <input aria-label={CONDITION[type]} required type="number" min="0" max={type === 'min_rating' ? 5 : undefined} step={type === 'min_rating' ? 0.1 : 1} className={inputClass} value={value} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />;
}

function EligibilityEditor({ value, onChange, ranks, options }) {
  const setGroup = (i, group) => onChange({ ...value, groups: value.groups.map((g, j) => (j === i ? group : g)) });
  const start = (type) => ({ type, value: type === 'min_rank' ? ranks[0]?.key : ['categories', 'cities'].includes(type) ? [] : type === 'min_rating' ? 4 : 1 });
  return (
    <div className="flex flex-col gap-3">
      {value.groups.length > 1 && (
        <Field label="Between the groups"><select className={inputClass} value={value.logic} onChange={(e) => onChange({ ...value, logic: e.target.value })}><option value="AND">Every group must be met</option><option value="OR">Any one group is enough</option></select></Field>
      )}
      {value.groups.map((g, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-center gap-2">
            <select aria-label={`Group ${i + 1} logic`} className={inputClass} value={g.logic} onChange={(e) => setGroup(i, { ...g, logic: e.target.value })}><option value="AND">All of these</option><option value="OR">Any one of these</option></select>
            <button type="button" aria-label={`Delete group ${i + 1}`} onClick={() => onChange({ ...value, groups: value.groups.filter((_, j) => j !== i) })} className="p-2 text-slate-500 hover:text-red-600 cursor-pointer"><Trash2 size={16} /></button>
          </div>
          {g.conditions.map((c, k) => {
            const replace = (next) => setGroup(i, { ...g, conditions: g.conditions.map((x, j) => (j === k ? next : x)) });
            return (
              <div key={k} className="grid items-center gap-2 sm:grid-cols-[14rem_1fr_auto]">
                <select aria-label={`Group ${i + 1} condition ${k + 1}`} className={inputClass} value={c.type} onChange={(e) => replace(start(e.target.value))}>{Object.entries(CONDITION).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
                <ConditionValue condition={c} ranks={ranks} options={options} onChange={(v) => replace({ ...c, value: v })} />
                <button type="button" aria-label={`Delete condition ${k + 1} in group ${i + 1}`} onClick={() => (g.conditions.length > 1 ? setGroup(i, { ...g, conditions: g.conditions.filter((_, j) => j !== k) }) : onChange({ ...value, groups: value.groups.filter((_, j) => j !== i) }))} className="p-2 text-slate-500 hover:text-red-600 cursor-pointer"><Trash2 size={16} /></button>
              </div>
            );
          })}
          <div><SecondaryButton type="button" onClick={() => setGroup(i, { ...g, conditions: [...g.conditions, start('min_jobs')] })}><Plus size={13} /> Condition</SecondaryButton></div>
        </div>
      ))}
      {!value.groups.length && <p className="text-xs text-slate-600">No conditions: every active partner qualifies.</p>}
      <div><SecondaryButton type="button" onClick={() => onChange({ ...value, groups: [...value.groups, { logic: 'AND', conditions: [start('min_rank')] }] })}><Plus size={13} /> Add condition group</SecondaryButton></div>
    </div>
  );
}

function BenefitForm({ benefit, ranks, options, onClose, onSaved }) {
  const [f, setF] = useState(() => {
    const picked = Object.fromEntries(FIELDS.map((k) => [k, benefit[k] ?? blank('benefit')[k]]));
    return { ...picked, startDate: dateInput(picked.startDate), endDate: dateInput(picked.endDate), requiredDocuments: picked.requiredDocuments.join('\n'), eligibility: { logic: picked.eligibility.logic, groups: picked.eligibility.groups.map((g) => ({ logic: g.logic, conditions: g.conditions.map(({ type, value }) => ({ type, value })) })) } };
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const put = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const set = (k) => (e) => put(k, e.target.value);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const body = {
      ...f,
      amount: Number(f.amount) || 0,
      customDays: f.frequency === 'custom' ? numberOrNull(f.customDays) : null,
      budget: numberOrNull(f.budget),
      perPartnerCap: numberOrNull(f.perPartnerCap),
      // Whole Indian days: from the start of the first to the end of the last.
      startDate: f.startDate ? `${f.startDate}T00:00:00+05:30` : null,
      endDate: f.endDate ? `${f.endDate}T23:59:59+05:30` : null,
      requiredDocuments: f.requiredDocuments.split('\n').map((s) => s.trim()).filter(Boolean),
      ...(benefit.id ? { version: benefit.version } : {}),
    };
    try {
      await apiRequest(benefit.id ? `${API}/${benefit.id}` : API, { method: benefit.id ? 'PUT' : 'POST', auth: true, silentError: true, body });
      onSaved(benefit.status === 'Active' ? 'Saved and paused. Preview it, then activate it again.' : 'Benefit saved as not yet active. Preview it before activating.');
    } catch (err) {
      setError(err.message || 'Could not save the benefit.');
      setBusy(false);
    }
  };

  return (
    <Modal title={benefit.id ? `Edit ${benefit.name}` : `New ${benefit.kind === 'scheme' ? 'welfare scheme' : 'benefit'}`} subtitle="Saving an active benefit pauses it until you preview and activate the new version. Existing claims keep their original rules." onClose={onClose} width="max-w-4xl">
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Name"><input required maxLength={80} className={inputClass} value={f.name} onChange={set('name')} /></Field>
        <Field label="Category"><select required className={inputClass} value={f.category} onChange={set('category')}><option value="">Choose</option>{options.benefitCategories.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Shown under"><select className={inputClass} value={f.kind} onChange={set('kind')}><option value="benefit">Benefits Manager</option><option value="scheme">Welfare Schemes</option></select></Field>
        <Field label="Icon"><select className={inputClass} value={f.icon} onChange={set('icon')}>{Object.keys(ICONS).map((k) => <option key={k}>{k}</option>)}</select></Field>
        <Field label="Description" className="sm:col-span-2"><textarea rows={2} maxLength={1000} className={inputClass} value={f.description} onChange={set('description')} /></Field>
        <Field label="Benefit type"><select className={inputClass} value={f.valueType} onChange={set('valueType')}>{Object.entries(VALUE_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        {f.valueType === 'item' ? <div /> : <Field label={f.valueType === 'percentage' ? 'Percent' : 'Amount (INR)'} hint={f.valueType === 'amount' ? 'The most one claim can pay.' : undefined}><input type="number" min="0" step="0.01" className={inputClass} value={f.amount} onChange={set('amount')} /></Field>}
        <Field label="Value shown to partners"><input maxLength={60} placeholder="Example: ₹2,000/month" className={inputClass} value={f.valueText} onChange={set('valueText')} /></Field>
        <Field label="Frequency"><select className={inputClass} value={f.frequency} onChange={set('frequency')}>{Object.entries(FREQUENCY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        {f.frequency === 'custom' && <Field label="Repeat every (days)"><input required type="number" min="1" className={inputClass} value={f.customDays ?? ''} onChange={set('customDays')} /></Field>}
        <Field label="Who qualifies" className="sm:col-span-2" group><EligibilityEditor value={f.eligibility} onChange={(v) => put('eligibility', v)} ranks={ranks} options={options} /></Field>
        <Field label="Other conditions" hint="Shown to partners and checked by the reviewer, not automatically." className="sm:col-span-2"><input maxLength={1000} className={inputClass} value={f.otherConditions} onChange={set('otherConditions')} /></Field>
        <Field label="Start date"><input type="date" required={f.frequency === 'custom'} className={inputClass} value={f.startDate} onChange={set('startDate')} /></Field>
        <Field label="End date"><input type="date" className={inputClass} value={f.endDate} onChange={set('endDate')} /></Field>
        <Field label="Total budget (₹)" hint="Required before activating anything that pays money."><input type="number" min="0" className={inputClass} value={f.budget ?? ''} onChange={set('budget')} /></Field>
        <Field label="Cap per partner, in total (₹)"><input type="number" min="0" className={inputClass} value={f.perPartnerCap ?? ''} onChange={set('perPartnerCap')} /></Field>
        <Field label="Claim type"><select className={inputClass} value={f.claimType} onChange={set('claimType')}>{Object.entries(CLAIM_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Who can see it"><select className={inputClass} value={f.visibility} onChange={set('visibility')}><option value="all">All partners, including locked</option><option value="eligible">Only partners who qualify</option></select></Field>
        <Field label="Required documents (one per line)"><textarea rows={3} className={inputClass} value={f.requiredDocuments} onChange={set('requiredDocuments')} /></Field>
        <div className="flex flex-col justify-center gap-3">
          <Toggle label="Partner must claim it" checked={f.claimRequired} onChange={(v) => put('claimRequired', v)} />
          <Toggle label="Send to Finance after approval" checked={f.financeApproval} onChange={(v) => put('financeApproval', v)} />
          <Toggle label="Unlock automatically when a partner qualifies" checked={f.autoUnlock} onChange={(v) => put('autoUnlock', v)} />
        </div>
        <Field label="Terms & Conditions" className="sm:col-span-2" hint="Required before activating."><textarea rows={4} maxLength={8000} className={inputClass} value={f.terms} onChange={set('terms')} /></Field>
        <div className="flex flex-col gap-3 sm:col-span-2">
          <ErrorNote message={error} />
          <div className="flex justify-end gap-2"><SecondaryButton type="button" onClick={onClose}>Cancel</SecondaryButton><PrimaryButton type="submit" disabled={busy}>Save</PrimaryButton></div>
        </div>
      </form>
    </Modal>
  );
}

function PreviewModal({ benefit, ranks, options, onClose, onPreviewed }) {
  const [s, setS] = useState({ rankKey: ranks[0]?.key, jobs: 0, years: 0, rating: 4, category: '', city: '', active: true });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const set = (k) => (e) => setS({ ...s, [k]: e.target.value });
  const run = async (e) => {
    e.preventDefault();
    setError('');
    try {
      setResult(await apiRequest(`${API}/${benefit.id}/preview`, { method: 'POST', auth: true, silentError: true, body: { ...s, jobs: Number(s.jobs), years: Number(s.years), rating: Number(s.rating) } }));
      onPreviewed();
    } catch (err) {
      setError(err.message || 'Could not run the preview.');
    }
  };
  return (
    <Modal title={`Preview as Partner: ${benefit.name}`} subtitle="Uses the same rules partners get. Nothing is sent to partners." onClose={onClose} width="max-w-3xl">
      <form onSubmit={run} className="grid gap-3 sm:grid-cols-3">
        <Field label="Rank"><select className={inputClass} value={s.rankKey} onChange={(e) => { const r = ranks.find((x) => x.key === e.target.value); setS({ ...s, rankKey: r.key, jobs: r.minJobs }); }}>{ranks.map((r) => <option key={r.key} value={r.key}>{r.abbr}</option>)}</select></Field>
        <Field label="Completed jobs"><input type="number" min="0" required className={inputClass} value={s.jobs} onChange={set('jobs')} /></Field>
        <Field label="Years with NCC"><input type="number" min="0" max="60" required className={inputClass} value={s.years} onChange={set('years')} /></Field>
        <Field label="Quality score / rating"><input type="number" min="0" max="5" step="0.1" required className={inputClass} value={s.rating} onChange={set('rating')} /></Field>
        <Field label="Service category"><select className={inputClass} value={s.category} onChange={set('category')}><option value="">None</option>{options.categories.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Location"><select className={inputClass} value={s.city} onChange={set('city')}><option value="">None</option>{options.cities.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Toggle label="Active partner" checked={s.active} onChange={(v) => setS({ ...s, active: v })} />
        <div className="sm:col-span-2 sm:text-right"><PrimaryButton type="submit"><Eye size={14} /> Preview</PrimaryButton></div>
      </form>
      <div className="mt-4"><ErrorNote message={error} /></div>
      {result && (
        <ul className="mt-2 flex flex-col gap-3" aria-label="Preview result">
          {result.results.map((r) => (
            <li key={r.id} className={`rounded-xl border p-3 ${r.current ? 'border-blue-300 bg-blue-50' : 'border-slate-200'}`}>
              <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 text-sm font-bold text-slate-800"><GrowthIcon name={r.icon} className="h-4 w-4" />{r.name}</span><StatusChip status={r.status} /></div>
              {r.unlockHint && <p className="mt-1 text-xs font-semibold text-sky-800">{r.unlockHint}</p>}
              {r.current && <div className="mt-3"><Criteria rules={r.rules} /></div>}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

export default function BenefitsPanel({ title, hint, kind, categories, benefits, config, options, reload, onToast }) {
  const [modal, setModal] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ranks = [...config.ranks].filter((r) => r.isActive).sort((a, b) => a.minJobs - b.minJobs);
  const list = benefits.filter((b) => (!kind || b.kind === kind) && (!categories || categories.includes(b.category)));

  const run = async (work, message) => {
    setBusy(true);
    setError('');
    try {
      const res = await work();
      onToast(typeof message === 'function' ? message(res) : message);
    } catch (err) {
      setError(err.message || 'That did not work.');
    } finally {
      await reload();
      setBusy(false);
    }
  };
  const post = (path, body) => apiRequest(`${API}${path}`, { method: 'POST', auth: true, silentError: true, body });
  const activate = (b) => window.confirm(`Activate "${b.name}"? Partners who qualify will see it and be notified.${b.budget ? ` Budget: ${money(b.budget)}.` : ''}`) && run(() => post(`/${b.id}/status`, { status: 'Active', version: b.version }), `${b.name} is active.`);
  const unlock = (b) => {
    const partner = window.prompt(`Partner ID to unlock "${b.name}" for (example: PROV-273)`);
    if (partner?.trim()) run(() => post(`/${b.id}/unlock`, { partner: partner.trim() }), (r) => `${r.benefit} unlocked for ${r.partner}.`);
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-start justify-between gap-3 p-4">
        <div><h2 className="text-base font-extrabold text-[#0A2257]">{title}</h2><p className="max-w-2xl text-xs text-slate-600">{hint}</p></div>
        <div className="flex flex-wrap gap-2">
          {!categories && <SecondaryButton disabled={busy} onClick={() => run(() => post('/examples', {}), (r) => (r.added.length ? `${r.added.length} example drafts added.` : 'The example drafts are already here.'))}>Add example drafts</SecondaryButton>}
          <PrimaryButton onClick={() => setModal({ type: 'edit', benefit: { ...blank(kind || 'benefit'), category: categories?.[0] || '' } })}><Plus size={14} /> New {kind === 'scheme' ? 'scheme' : 'benefit'}</PrimaryButton>
        </div>
      </div>
      <div className="px-4"><ErrorNote message={error} /></div>
      {!list.length && <p className="p-8 text-center text-sm text-slate-600">Nothing here yet.</p>}
      <ul aria-label={title}>
        {list.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center gap-3 border-t border-slate-100 p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-700"><GrowthIcon name={b.icon} className="h-5 w-5" /></span>
            <div className="min-w-48 flex-1">
              <p className="text-sm font-bold text-slate-800">{b.name} <StatusChip status={b.status} className="ml-1" /></p>
              <p className="text-xs text-slate-600">{b.category} · {b.valueText || FREQUENCY[b.frequency]} · {CLAIM_TYPE[b.claimType]}</p>
              {b.budget > 0 && <p className="text-xs text-slate-600">Budget {money(b.budget)} · approved, unpaid {money(b.reserved)} · paid {money(b.spent)}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <SecondaryButton aria-label={`Preview ${b.name}`} onClick={() => setModal({ type: 'preview', benefit: b })}><Eye size={13} /> Preview</SecondaryButton>
              <SecondaryButton aria-label={`Edit ${b.name}`} onClick={() => setModal({ type: 'edit', benefit: b })}><Pencil size={13} /> Edit</SecondaryButton>
              {b.status === 'Active' && !b.autoUnlock && <SecondaryButton disabled={busy} onClick={() => unlock(b)}><Unlock size={13} /> Unlock</SecondaryButton>}
              {b.status === 'Active'
                ? <SecondaryButton disabled={busy} aria-label={`Pause ${b.name}`} onClick={() => run(() => post(`/${b.id}/status`, { status: 'Paused', version: b.version }), `${b.name} is paused.`)}>Pause</SecondaryButton>
                : b.status !== 'Expired' && <PrimaryButton disabled={busy} aria-label={`Activate ${b.name}`} onClick={() => activate(b)}>Activate</PrimaryButton>}
            </div>
          </li>
        ))}
      </ul>
      {modal?.type === 'edit' && <BenefitForm benefit={modal.benefit} ranks={ranks} options={options} onClose={() => setModal(null)} onSaved={async (message) => { setModal(null); onToast(message); await reload(); }} />}
      {modal?.type === 'preview' && <PreviewModal benefit={modal.benefit} ranks={ranks} options={options} onClose={() => setModal(null)} onPreviewed={reload} />}
    </section>
  );
}

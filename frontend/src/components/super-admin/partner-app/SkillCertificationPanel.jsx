import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Archive, ArrowLeft, Pencil, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { apiRequest } from '../../../lib/apiClient';
import { ErrorNote, Field, Modal, PrimaryButton, SecondaryButton, StatusPill, Toggle, inputClass, toolbarControlClass } from '../catalogue/ui';

// Partner App → Skills & Certs: categories with their test rules, each
// category's questions, and the results waiting for a certificate decision.

const API = '/super-admin/certifications';
const STATUSES = ['Pending Approval', 'Approved', 'Rejected', 'Failed'];
const STATUS_TONE = { 'Pending Approval': 'bg-amber-50 text-amber-800', Approved: 'bg-green-50 text-green-700', Rejected: 'bg-red-50 text-red-700', Failed: 'bg-slate-100 text-slate-600' };
const th = 'p-3 text-[11px] font-black uppercase tracking-wider text-slate-500';
const date = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '-');
const needed = (total, percent) => Math.ceil((Number(total) * Number(percent)) / 100);
const retakeText = (a) => (!a.retakeAllowed ? 'No retakes' : `${a.retakeAfterHours ? `Retake after ${a.retakeAfterHours} h` : 'Retake any time'}${a.maxAttempts ? ` · ${a.maxAttempts} attempt${a.maxAttempts === 1 ? '' : 's'} in total` : ''}`);

/** Form with its own saving and error state. */
function useSave(action, onDone) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const run = async (e) => {
    e?.preventDefault();
    setSaving(true);
    setError('');
    try { onDone(await action()); } catch (err) { setError(err.message); setSaving(false); }
  };
  return { saving, error, run };
}

function CategoryForm({ category, onClose, onSaved }) {
  const [form, setForm] = useState({ name: category?.name || '', code: category?.code || '', group: category?.group || '' });
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const { saving, error, run } = useSave(() => apiRequest(category ? `/cms/skills/${category.id}` : '/cms/skills', {
    method: category ? 'PUT' : 'POST', auth: true, silentError: true,
    body: { name: form.name.trim(), code: form.code.trim().toUpperCase(), group: form.group.trim() },
  }), onSaved);
  return (
    <Modal title={category ? 'Edit category' : 'New category'} onClose={onClose}>
      <form onSubmit={run} className="space-y-4">
        <Field label="Category name"><input required maxLength={80} value={form.name} onChange={set('name')} className={inputClass} placeholder="e.g. Air Conditioner" /></Field>
        <Field label="Short code" hint="Must be different for every category."><input required maxLength={30} value={form.code} onChange={set('code')} className={inputClass} placeholder="e.g. AC" /></Field>
        <Field label="Group (optional)"><input maxLength={60} value={form.group} onChange={set('group')} className={inputClass} placeholder="e.g. Cooling" /></Field>
        <ErrorNote message={error} />
        <div className="flex justify-end gap-2"><SecondaryButton type="button" onClick={onClose}>Cancel</SecondaryButton><PrimaryButton type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save category'}</PrimaryButton></div>
      </form>
    </Modal>
  );
}

function TestForm({ category, onClose, onSaved }) {
  const [form, setForm] = useState({ ...category.assessment });
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const { saving, error, run } = useSave(() => apiRequest(`${API}/categories/${category.id}/assessment`, {
    method: 'PUT', auth: true, silentError: true,
    body: {
      enabled: form.enabled, retakeAllowed: form.retakeAllowed,
      ...Object.fromEntries(['totalQuestions', 'marksPerQuestion', 'passPercent', 'retakeAfterHours', 'maxAttempts'].map((k) => [k, Number(form[k])])),
    },
  }), onSaved);
  const number = (key, label, min, max, hint) => <Field label={label} hint={hint}><input type="number" required min={min} max={max} step="1" value={form[key]} onChange={set(key)} className={inputClass} /></Field>;
  return (
    <Modal title={`${category.name} test`} subtitle={`${category.activeQuestions} active question(s) saved`} onClose={onClose} width="max-w-lg">
      <form onSubmit={run} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          {number('totalQuestions', 'Questions in the test', 1, 100, 'Picked at random from this category.')}
          {number('marksPerQuestion', 'Marks per question', 1, 100, `Total: ${(Number(form.totalQuestions) || 0) * (Number(form.marksPerQuestion) || 0)} marks`)}
          {number('passPercent', 'Passing percentage', 1, 100, `Needs ${needed(form.totalQuestions, form.passPercent) || 0} of ${Number(form.totalQuestions) || 0} correct.`)}
        </div>
        <Toggle checked={form.retakeAllowed} onChange={(v) => setForm((f) => ({ ...f, retakeAllowed: v }))} label="Allow retakes" />
        {form.retakeAllowed && <div className="grid grid-cols-2 gap-4">{number('retakeAfterHours', 'Wait before a retake (hours)', 0, 8760, '0 = no wait.')}{number('maxAttempts', 'Total attempts allowed', 0, 100, '0 = no limit. The first try counts.')}</div>}
        <Toggle checked={form.enabled} onChange={(v) => setForm((f) => ({ ...f, enabled: v }))} label="Test open to partners" />
        <p className="text-xs text-slate-500">Changes apply to new tests. A test a partner has already started keeps its own rules.</p>
        <ErrorNote message={error} />
        <div className="flex justify-end gap-2"><SecondaryButton type="button" onClick={onClose}>Cancel</SecondaryButton><PrimaryButton type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save test'}</PrimaryButton></div>
      </form>
    </Modal>
  );
}

function QuestionForm({ category, question, onClose, onSaved }) {
  const [text, setText] = useState(question?.text || '');
  const [options, setOptions] = useState(question?.options || ['', '', '', '']);
  const [correct, setCorrect] = useState(question?.correctIndex ?? null);
  const { saving, error, run } = useSave(() => {
    if (correct === null) throw new Error('Choose the correct answer');
    const clean = options.map((o) => o.trim());
    if (new Set(clean.map((o) => o.toLowerCase())).size !== clean.length) throw new Error('Each option must be different');
    return apiRequest(question ? `${API}/questions/${question.id}` : `${API}/categories/${category.id}/questions`, {
      method: question ? 'PUT' : 'POST', auth: true, silentError: true, body: { text: text.trim(), options: clean, correctIndex: correct },
    });
  }, onSaved);
  function remove(i) {
    setOptions((list) => list.filter((_, n) => n !== i));
    setCorrect((c) => (c === null || c === i ? null : c > i ? c - 1 : c));
  }
  return (
    <Modal title={question ? 'Edit question' : 'New question'} subtitle={category.name} onClose={onClose} width="max-w-xl">
      <form onSubmit={run} className="space-y-4">
        <Field label="Question"><textarea required minLength={3} maxLength={1000} rows={3} value={text} onChange={(e) => setText(e.target.value)} className={inputClass} /></Field>
        <Field label="Options - select the correct answer" group>
          <div className="space-y-2">
            {options.map((option, i) => (
              <div key={i} className="flex items-center gap-2">
                <input type="radio" name="correct" checked={correct === i} onChange={() => setCorrect(i)} aria-label={`Option ${i + 1} is correct`} className="h-5 w-5 shrink-0 accent-[#0D47A1]" />
                <input required maxLength={300} aria-label={`Option ${i + 1}`} value={option} onChange={(e) => setOptions((list) => list.map((o, n) => (n === i ? e.target.value : o)))} className={inputClass} placeholder={`Option ${i + 1}`} />
                {options.length > 2 && <button type="button" onClick={() => remove(i)} aria-label={`Remove option ${i + 1}`} className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"><Trash2 size={16} /></button>}
              </div>
            ))}
          </div>
        </Field>
        {options.length < 6 && <button type="button" onClick={() => setOptions((list) => [...list, ''])} className="text-xs font-bold text-[#0D47A1] cursor-pointer">+ Add option</button>}
        <ErrorNote message={error} />
        <div className="flex justify-end gap-2"><SecondaryButton type="button" onClick={onClose}>Cancel</SecondaryButton><PrimaryButton type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save question'}</PrimaryButton></div>
      </form>
    </Modal>
  );
}

function Questions({ category, onBack }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // null | 'new' | question
  const [archived, setArchived] = useState(false);
  const load = useCallback(() => {
    apiRequest(`${API}/categories/${category.id}/questions`, { auth: true }).then((list) => { setRows(list); setError(''); }).catch((err) => setError(err.message));
  }, [category.id]);
  useEffect(() => { load(); }, [load]);
  const setArchive = async (q, isArchived) => {
    try { await apiRequest(`${API}/questions/${q.id}`, { method: 'PATCH', auth: true, silentError: true, body: { isArchived } }); load(); } catch (err) { setError(err.message); }
  };
  const shown = (rows || []).filter((q) => q.isArchived === archived);
  const active = (rows || []).filter((q) => !q.isArchived).length;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button type="button" onClick={onBack} className="mb-1 flex items-center gap-1 text-xs font-bold text-[#0D47A1] cursor-pointer"><ArrowLeft size={14} /> Categories</button>
          <h3 className="text-base font-extrabold text-slate-800">{category.name} questions</h3>
          <p className="text-xs text-slate-500">{active} active. Each test uses {category.assessment.totalQuestions}.</p>
        </div>
        <div className="flex gap-2">
          <SecondaryButton type="button" onClick={() => setArchived((v) => !v)}>{archived ? 'Show active' : `Show archived (${(rows || []).length - active})`}</SecondaryButton>
          <PrimaryButton type="button" onClick={() => setEditing('new')}><Plus size={14} /> New question</PrimaryButton>
        </div>
      </div>
      {category.assessment.enabled && rows && active < category.assessment.totalQuestions && <p role="status" className="rounded-lg bg-amber-50 p-3 text-xs font-semibold text-amber-900">This test is hidden from new partners until it has {category.assessment.totalQuestions} active questions.</p>}
      <ErrorNote message={error} />
      {rows === null && !error && <p className="text-sm text-slate-500">Loading…</p>}
      {rows && !shown.length && <p className="rounded-xl bg-slate-50 p-8 text-center text-sm text-slate-500">{archived ? 'No archived questions.' : 'No questions yet. Add the first one.'}</p>}
      <ol className="space-y-3">
        {shown.map((q, i) => (
          <li key={q.id} className="rounded-xl border border-slate-200 p-4">
            <div className="flex items-start justify-between gap-3">
              <p className="whitespace-pre-line text-sm font-bold text-slate-800">{i + 1}. {q.text}</p>
              <div className="flex shrink-0 gap-1">
                {!q.isArchived && <button type="button" onClick={() => setEditing(q)} aria-label={`Edit question ${i + 1}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 cursor-pointer"><Pencil size={15} /></button>}
                <button type="button" onClick={() => setArchive(q, !q.isArchived)} aria-label={`${q.isArchived ? 'Restore' : 'Archive'} question ${i + 1}`} title={q.isArchived ? 'Restore' : 'Archive'} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 cursor-pointer">{q.isArchived ? <RotateCcw size={15} /> : <Archive size={15} />}</button>
              </div>
            </div>
            <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">{q.options.map((o, n) => <li key={n} className={`rounded-lg px-3 py-2 text-xs ${n === q.correctIndex ? 'bg-green-50 font-bold text-green-800' : 'bg-slate-50 text-slate-600'}`}>{o}{n === q.correctIndex ? ' (correct)' : ''}</li>)}</ul>
          </li>
        ))}
      </ol>
      {editing && <QuestionForm category={category} question={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}

function Categories({ data, error, reload }) {
  const [editing, setEditing] = useState(null); // null | 'new' | category
  const [testing, setTesting] = useState(null);
  const [openId, setOpenId] = useState('');
  const [actionError, setActionError] = useState('');
  const open = data?.categories.find((c) => c.id === openId);
  if (open) return <Questions category={open} onBack={() => { setOpenId(''); reload(); }} />;

  const act = async (fn) => { setActionError(''); try { await fn(); reload(); } catch (err) { setActionError(err.message); } };
  const testStatus = (c) => {
    if (c.ready) return ['Open', 'text-green-700'];
    if (!c.assessment.enabled) return ['Closed', 'text-slate-500'];
    if (!c.isActive) return ['Hidden: category is off', 'text-amber-700'];
    return [`Hidden: needs ${c.assessment.totalQuestions - c.activeQuestions} more question(s)`, 'text-amber-700'];
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500">Add questions to a category, set its test rules, then open the test. The default pass mark is 85%.</p>
        <PrimaryButton type="button" onClick={() => setEditing('new')}><Plus size={14} /> New category</PrimaryButton>
      </div>
      <ErrorNote message={error || actionError} />
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table aria-label="Skill categories" className="w-full text-left text-sm">
          <thead className="bg-slate-50"><tr><th className={th}>Category</th><th className={th}>Questions</th><th className={th}>Test rules</th><th className={th}>Test</th><th className={th}>Category</th><th className={th}><span className="sr-only">Actions</span></th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {!data && !error && <tr><td colSpan={6} className="p-6 text-center text-slate-500">Loading…</td></tr>}
            {data && !data.categories.length && <tr><td colSpan={6} className="p-6 text-center text-slate-500">No categories yet.</td></tr>}
            {data?.categories.map((c) => {
              const [label, tone] = testStatus(c);
              return (
                <tr key={c.id}>
                  <td className="p-3"><p className="font-bold text-slate-800">{c.name}</p><p className="text-xs text-slate-500">{[c.code, c.group].filter(Boolean).join(' · ')}</p></td>
                  <td className="p-3"><button type="button" onClick={() => setOpenId(c.id)} className="text-xs font-bold text-[#0D47A1] underline cursor-pointer">{c.activeQuestions} active - manage</button></td>
                  <td className="p-3 text-xs text-slate-600"><p>{c.assessment.totalQuestions} questions · {c.assessment.totalQuestions * c.assessment.marksPerQuestion} marks · {c.assessment.passPercent}% ({c.neededToPass} correct)</p><p className="text-slate-500">{retakeText(c.assessment)}</p></td>
                  <td className="p-3"><p className={`text-xs font-bold ${tone}`}>{label}</p><button type="button" onClick={() => setTesting(c)} className="text-xs font-bold text-[#0D47A1] underline cursor-pointer">Test settings</button></td>
                  <td className="p-3"><button type="button" onClick={() => act(() => apiRequest(`/cms/skills/${c.id}`, { method: 'PUT', auth: true, silentError: true, body: { isActive: !c.isActive } }))} aria-label={`${c.isActive ? 'Deactivate' : 'Activate'} ${c.name}`} className="cursor-pointer"><StatusPill active={c.isActive} /></button></td>
                  <td className="whitespace-nowrap p-3 text-right">
                    <button type="button" onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 cursor-pointer"><Pencil size={15} /></button>
                    <button type="button" onClick={() => window.confirm(`Delete "${c.name}"? This only works if it has no questions or results.`) && act(() => apiRequest(`/cms/skills/${c.id}`, { method: 'DELETE', auth: true, silentError: true }))} aria-label={`Delete ${c.name}`} className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"><Trash2 size={15} /></button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editing && <CategoryForm category={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {testing && <TestForm category={testing} onClose={() => setTesting(null)} onSaved={() => { setTesting(null); reload(); }} />}
    </div>
  );
}

function Decision({ result, action, onClose, onSaved }) {
  const [reason, setReason] = useState('');
  const approving = action === 'approve';
  const { saving, error, run } = useSave(() => apiRequest(`${API}/results/${result.id}/${action}`, { method: 'POST', auth: true, silentError: true, ...(approving ? {} : { body: { reason: reason.trim() } }) }), onSaved);
  return (
    <Modal title={approving ? 'Approve certificate?' : 'Reject certificate?'} subtitle={`${result.provider.name} · ${result.provider.code} · ${result.skillName} · ${result.percentage}%`} onClose={onClose}>
      <form onSubmit={run} className="space-y-4">
        {approving
          ? <p className="text-sm text-slate-600">The certificate will be created now and the partner will be told. This cannot be undone here.</p>
          : <Field label="Reason (the partner will see this)"><textarea required minLength={5} maxLength={500} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} /></Field>}
        <ErrorNote message={error} />
        <div className="flex justify-end gap-2"><SecondaryButton type="button" onClick={onClose}>Cancel</SecondaryButton><PrimaryButton type="submit" disabled={saving}>{saving ? 'Saving…' : approving ? 'Approve and issue' : 'Reject certificate'}</PrimaryButton></div>
      </form>
    </Modal>
  );
}

function Results({ categories, onChanged }) {
  const [filter, setFilter] = useState({ status: 'Pending Approval', skill: '', search: '', page: 1 });
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [deciding, setDeciding] = useState(null);
  const [revision, setRevision] = useState(0);
  const set = (key) => (e) => setFilter((f) => ({ ...f, [key]: e.target.value, page: 1 }));
  useEffect(() => {
    let alive = true;
    // Wait for a pause in typing before searching.
    const timer = setTimeout(() => {
      const query = new URLSearchParams(Object.entries(filter).filter(([, v]) => v));
      apiRequest(`${API}/results?${query}`, { auth: true }).then((d) => { if (alive) { setData(d); setError(''); } }).catch((err) => alive && setError(err.message));
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [filter, revision]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <label className="relative min-w-60 flex-1"><Search size={16} className="absolute left-3 top-3 text-slate-400" /><input aria-label="Search results" value={filter.search} onChange={set('search')} placeholder="Partner name, Partner ID or Certificate ID" className={`${inputClass} pl-9`} /></label>
        <select aria-label="Result status" value={filter.status} onChange={set('status')} className={toolbarControlClass}><option value="">All results</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
        <select aria-label="Result category" value={filter.skill} onChange={set('skill')} className={toolbarControlClass}><option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      </div>
      <ErrorNote message={error} />
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table aria-label="Assessment results" className="w-full text-left text-sm">
          <thead className="bg-slate-50"><tr>{['Partner', 'Category', 'Score', 'Result', 'Date', 'Certificate'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {!data && !error && <tr><td colSpan={6} className="p-6 text-center text-slate-500">Loading…</td></tr>}
            {data && !data.items.length && <tr><td colSpan={6} className="p-6 text-center text-slate-500">No results here.</td></tr>}
            {data?.items.map((r) => (
              <tr key={r.id}>
                <td className="p-3"><p className="font-bold text-slate-800">{r.provider.name}</p><p className="text-xs text-slate-500">{r.provider.code}</p></td>
                <td className="p-3">{r.skillName}</td>
                <td className="p-3"><p className="font-bold">{r.percentage}%</p><p className="text-xs text-slate-500">{r.score} / {r.totalMarks} marks</p></td>
                <td className="p-3"><span className={`text-xs font-bold ${r.result === 'Pass' ? 'text-green-700' : 'text-red-700'}`}>{r.result}</span><p className="text-xs text-slate-500">Pass mark {r.passPercent}%</p></td>
                <td className="p-3 text-xs text-slate-600">{date(r.submittedAt)}</td>
                <td className="p-3">
                  <span className={`whitespace-nowrap rounded-full px-2 py-1 text-[11px] font-bold ${STATUS_TONE[r.status]}`}>{r.status === 'Failed' ? 'Not eligible' : r.status}</span>
                  {r.certificateId && <p className="mt-1 whitespace-nowrap text-xs text-slate-500">{r.certificateId}</p>}
                  {r.rejectionReason && <p className="mt-1 max-w-56 text-xs text-slate-500">{r.rejectionReason}</p>}
                  {r.status === 'Pending Approval' && <div className="mt-2 flex gap-2"><PrimaryButton type="button" onClick={() => setDeciding({ result: r, action: 'approve' })}>Approve</PrimaryButton><SecondaryButton type="button" onClick={() => setDeciding({ result: r, action: 'reject' })}>Reject</SecondaryButton></div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data?.pages > 1 && <div className="flex items-center justify-end gap-3 text-xs text-slate-600"><SecondaryButton type="button" disabled={filter.page <= 1} onClick={() => setFilter((f) => ({ ...f, page: f.page - 1 }))}>Previous</SecondaryButton>Page {data.page} of {data.pages}<SecondaryButton type="button" disabled={filter.page >= data.pages} onClick={() => setFilter((f) => ({ ...f, page: f.page + 1 }))}>Next</SecondaryButton></div>}
      {deciding && <Decision {...deciding} onClose={() => setDeciding(null)} onSaved={() => { setDeciding(null); setRevision((n) => n + 1); onChanged(); }} />}
    </div>
  );
}

export default function SkillCertificationPanel() {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'results' ? 'results' : 'categories';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    apiRequest(`${API}/categories`, { auth: true }).then((d) => { setData(d); setError(''); }).catch((err) => setError(err.message));
  }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-5">
      <div><h2 className="text-base font-extrabold text-slate-800">Partner Skills &amp; Certifications</h2><p className="text-xs text-slate-500">A partner passes the test, you approve the result, and the certificate is created.</p></div>
      <div role="tablist" aria-label="Skills and certifications" className="flex w-fit gap-1 rounded-xl bg-slate-100 p-1">
        {[['categories', 'Categories & questions'], ['results', `Results & approvals${data?.pending ? ` (${data.pending})` : ''}`]].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => setParams({ tab: 'skills', view: key })} className={`rounded-lg px-4 py-2 text-xs font-bold cursor-pointer ${view === key ? 'bg-white text-[#0D47A1] shadow-sm' : 'text-slate-500'}`}>{label}</button>)}
      </div>
      {view === 'results' ? <Results categories={data?.categories || []} onChanged={load} /> : <Categories data={data} error={error} reload={load} />}
    </div>
  );
}

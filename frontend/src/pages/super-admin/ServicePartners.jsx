// Service Partner Management: one list for every partner and applicant, with
// the summary cards, filters and the Excel / CSV export.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Headphones, Send, ShieldAlert, CheckCircle2, ChevronRight, Clock, Download, FileSpreadsheet, FileText, LoaderCircle, Plus, RefreshCw, Search, SlidersHorizontal, UserCheck, UserX, Users, X, XCircle } from 'lucide-react';
import AdminFrame from '../../components/provider-onboarding/AdminFrame';
import Pagination from '../../components/common/Pagination';
import { apiRequest } from '../../lib/apiClient';
import { policeDays, policeTone } from '../../components/provider-onboarding/PoliceCard';
import { useAuth } from '../../context/AuthContext';
import { inputClass, buttonClass, secondaryButtonClass, StatusBadge, Field } from '../../components/provider-onboarding/shared';

const TABS = [['all', 'All Service Partners'], ['pending', 'Pending Applications'], ['active', 'Active Partners'], ['inactive', 'Inactive Partners'], ['rejected', 'Rejected Applications'], ['incomplete', 'E-KYC Pending'], ['police', 'Police Verification']];
const POLICE_VIEWS = [['overdue', 'Overdue'], ['check', 'Waiting for check'], ['soon', 'Due soon'], ['all', 'All active partners']];
const STAGES = ['Pending verification', 'Correction required', 'Ready for final approval'];
const FILTER_KEYS = ['search', 'city', 'district', 'state', 'pincode', 'category', 'brand', 'asm', 'from', 'to', 'stage', 'assignee', 'followUp'];
const ekycTone = { Verified: 'green', 'Correction needed': 'red', Rejected: 'red', Submitted: 'blue', 'Under verification': 'blue', 'In progress': 'amber', 'Not started': 'slate' };
const statusTone = { Active: 'green', Pending: 'amber', Inactive: 'slate', Rejected: 'red', Incomplete: 'slate' };
const docTone = s => (s === 'Verified' ? 'green' : ['Rejected', 'Re-upload Required', 'Re-upload required'].includes(s) ? 'red' : ['Not Submitted', 'Not submitted', 'Not Applicable'].includes(s) ? 'slate' : 'amber');
const date = v => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

function AddPartner({ onClose, onCreated }) {
  const [form, setForm] = useState({ name: '', phone: '', email: '', password: '', cityId: '', category: '' }), [cities, setCities] = useState([]), [categories, setCategories] = useState([]), [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => { apiRequest('/super-admin/cities/public').then(setCities).catch(() => {}); apiRequest('/catalog/categories').then(setCategories).catch(() => {}); }, []);
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { const created = await apiRequest('/super-admin/service-providers', { method: 'POST', auth: true, body: { name: form.name.trim(), phone: form.phone, email: form.email.trim(), password: form.password, cityId: form.cityId, specs: [form.category], status: 'Pending' } }); onCreated(created); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-labelledby="add-partner-title">
    <form onSubmit={submit} className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-5 shadow-xl">
      <div className="flex items-start justify-between gap-3"><div><h2 id="add-partner-title" className="text-lg font-bold">Add a partner applicant</h2><p className="mt-1 text-xs leading-5 text-slate-500">This creates their login. They sign in and complete the same 5-step application, and it is verified like any other.</p></div><button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"><X size={18} /></button></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field title="Full name"><input className={inputClass} required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></Field>
        <Field title="Mobile number"><input className={inputClass} required inputMode="numeric" maxLength={10} pattern="\d{10}" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field title="Email (optional)"><input className={inputClass} type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></Field>
        <Field title="Temporary password"><input className={inputClass} required minLength={6} value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /></Field>
        <Field title="Operating city"><select className={inputClass} required value={form.cityId} onChange={e => setForm({ ...form, cityId: e.target.value })}><option value="">Select</option>{cities.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field title="Main service category"><select className={inputClass} required value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}><option value="">Select</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="flex justify-end gap-2"><button type="button" className={secondaryButtonClass} onClick={onClose}>Cancel</button><button className={buttonClass} disabled={busy}>{busy && <LoaderCircle size={15} className="animate-spin" />}Create login</button></div>
    </form>
  </div>;
}

export default function ServicePartners() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const isAsm = user?.role === 'asm';
  const isExec = user?.role === 'onboarding_executive';
  const [selected, setSelected] = useState([]), [assignees, setAssignees] = useState([]), [sending, setSending] = useState(false);
  const [params, setParams] = useSearchParams();
  const tabs = TABS.filter(([k]) => k !== 'police' || !isExec);
  const tab = tabs.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'all';
  const policeView = POLICE_VIEWS.some(([k]) => k === params.get('police')) ? params.get('police') : 'overdue';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const filters = useMemo(() => Object.fromEntries(FILTER_KEYS.map(k => [k, params.get(k) || '']).filter(([, v]) => v)), [params]);
  const [draftSearch, setDraftSearch] = useState(params.get('search') || '');
  const [rows, setRows] = useState([]), [meta, setMeta] = useState({ total: 0 }), [summary, setSummary] = useState(null), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [cities, setCities] = useState([]), [categories, setCategories] = useState([]), [asms, setAsms] = useState([]), [brands, setBrands] = useState([]);
  const [showFilters, setShowFilters] = useState(Object.keys(filters).some(k => k !== 'search')), [exporting, setExporting] = useState(''), [notice, setNotice] = useState(''), [adding, setAdding] = useState(params.has('add') && user?.role === 'super_admin');
  const query = useMemo(() => new URLSearchParams({ ...filters, ...(tab === 'police' ? { police: policeView } : tab !== 'all' ? { status: tab } : {}) }).toString(), [filters, tab, policeView]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, counts] = await Promise.all([
        apiRequest(`/super-admin/service-partners?${query}&page=${page}&limit=20`, { auth: true, envelope: true }),
        apiRequest('/super-admin/service-partners/summary', { auth: true }),
      ]);
      setRows(list.data || []); setMeta(list.meta || { total: 0 }); setSummary(counts); setError('');
    } catch (e) { setError(e.message); } finally { setLoading(false); }
  }, [query, page]);
  useEffect(() => {
    load();
    // Availability and new applications change while the page is open.
    const refresh = () => { if (!document.hidden) load(); };
    const timer = setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [load]);
  useEffect(() => {
    apiRequest('/super-admin/cities/public').then(list => setCities(Array.isArray(list) ? list : [])).catch(() => {});
    apiRequest('/catalog/categories').then(list => setCategories(Array.isArray(list) ? list : [])).catch(() => {});
    apiRequest('/super-admin/service-partners/ekyc/assignees', { auth: true }).then(list => setAssignees(Array.isArray(list) ? list : [])).catch(() => {});
    if (!isAsm && !isExec) apiRequest('/super-admin/warranty-catalog/brands', { auth: true, silentError: true }).then(list => setBrands(Array.isArray(list) ? list : [])).catch(() => {});
    if (!isAsm && !isExec) apiRequest('/super-admin/asms', { auth: true }).then(list => setAsms(Array.isArray(list) ? list : list?.items || [])).catch(() => {});
  }, [isAsm, isExec]);
  useEffect(() => { setDraftSearch(params.get('search') || ''); }, [params]);

  const update = (changes, keepPage = false) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) { if (v) next.set(k, v); else next.delete(k); }
    if (!keepPage) next.delete('page');
    setParams(next);
  };
  const clearFilters = () => { const next = new URLSearchParams(); if (tab !== 'all') next.set('tab', tab); if (tab === 'police') next.set('police', policeView); setParams(next); };
  const states = [...new Set(cities.map(c => c.state).filter(Boolean))].sort();

  async function exportFile(format) {
    setExporting(format); setNotice('');
    try {
      const file = await apiRequest(`/super-admin/service-partners/export?${query}&format=${format}`, { auth: true, responseType: 'blob' });
      const url = URL.createObjectURL(file.blob), a = document.createElement('a');
      a.href = url; a.download = file.filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setNotice(`Exported ${file.count} record${file.count === 1 ? '' : 's'} as ${format === 'csv' ? 'CSV' : 'Excel'}${Object.keys(filters).length || tab !== 'all' ? ', with the current filters' : ''}.`);
    } catch (e) { setError(e.message); } finally { setExporting(''); }
  }

  const cards = [
    { key: 'all', label: 'Total Partners', value: summary?.total, icon: Users, tone: 'bg-blue-50 text-[#0D47A1]' },
    { key: 'active', label: 'Active Partners', value: summary?.active, icon: UserCheck, tone: 'bg-emerald-50 text-emerald-700' },
    { key: 'pending', label: 'Pending Applications', value: summary?.pending, icon: Clock, tone: 'bg-amber-50 text-amber-700' },
    { key: 'inactive', label: 'Inactive Partners', value: summary?.inactive, icon: UserX, tone: 'bg-slate-100 text-slate-600' },
    { key: 'rejected', label: 'Rejected Applications', value: summary?.rejected, icon: XCircle, tone: 'bg-red-50 text-red-700' },
    { key: 'incomplete', label: 'E-KYC Pending', value: summary?.incomplete, icon: Headphones, tone: 'bg-violet-50 text-violet-700' },
  ];
  const ekycTab = tab === 'incomplete', policeTab = tab === 'police';
  const canRemind = policeTab && (!isAsm || user?.permissions?.includes('techs:manage')), selectable = ekycTab || canRemind;
  // A selection belongs to the list it was made in.
  useEffect(() => { setSelected([]); }, [query, page]);
  async function sendPolice(ids) {
    setSending(true); setNotice(''); setError('');
    try { const r = await apiRequest('/super-admin/service-partners/police/remind', { method: 'POST', auth: true, body: { ids } }); setNotice(`Police verification reminder sent to ${r.sent} partner${r.sent === 1 ? '' : 's'}${r.skipped ? ` (${r.skipped} skipped)` : ''}.`); setSelected([]); await load(); } catch (e) { setError(e.message); } finally { setSending(false); }
  }
  async function sendRequests(ids) {
    setSending(true); setNotice(''); setError('');
    try { const r = await apiRequest('/super-admin/service-partners/ekyc/request', { method: 'POST', auth: true, body: { ids } }); setNotice(`E-KYC request sent to ${r.sent} partner${r.sent === 1 ? '' : 's'}${r.skipped ? ` (${r.skipped} already submitted, skipped)` : ''}.`); setSelected([]); await load(); } catch (e) { setError(e.message); } finally { setSending(false); }
  }

  return <AdminFrame title="Service Partner Management" subtitle={isAsm ? 'Partners and applications in your area' : 'Every partner and applicant in one place'}>
    {adding && <AddPartner onClose={() => setAdding(false)} onCreated={created => { setAdding(false); navigate(`/super-admin/service-partners/${created.id}`); }} />}
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#0D47A1]">Service Partner Management</p><h2 className="mt-2 text-2xl font-extrabold tracking-tight">{TABS.find(([k]) => k === tab)[1]}</h2><p className="mt-1 text-sm text-slate-500">{tab === 'pending' ? 'Submitted applications waiting for verification or final approval. Open one to see everything the applicant sent.' : ekycTab ? 'Registered partners who have not finished E-KYC. Send requests, assign a helper and log follow-up calls.' : policeTab ? 'Active partners upload a police verification document every 2 months. The first is due 2 months after they join.' : 'Search by name, Partner ID, Application ID, mobile or email, or use the filters.'}</p></div>
      <div className="flex flex-wrap gap-2">
        <button onClick={load} className={secondaryButtonClass}><RefreshCw size={15} />Refresh</button>
        {!isExec && <><button onClick={() => exportFile('xlsx')} disabled={Boolean(exporting)} className={secondaryButtonClass}>{exporting === 'xlsx' ? <LoaderCircle size={15} className="animate-spin" /> : <FileSpreadsheet size={15} className="text-emerald-700" />}Export Excel</button>
        <button onClick={() => exportFile('csv')} disabled={Boolean(exporting)} className={secondaryButtonClass}>{exporting === 'csv' ? <LoaderCircle size={15} className="animate-spin" /> : <FileText size={15} />}Export CSV</button></>}
        {!isAsm && !isExec && <button onClick={() => setAdding(true)} className={buttonClass}><Plus size={15} />Add applicant</button>}
      </div>
    </div>

    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{cards.map(c => <button key={c.key} onClick={() => update({ tab: c.key === 'all' ? '' : c.key })} aria-pressed={tab === c.key} className={`flex items-center gap-3 rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:border-blue-200 ${tab === c.key ? 'border-[#0D47A1] ring-2 ring-blue-100' : 'border-slate-200'}`}><span className={`rounded-xl p-2.5 ${c.tone}`}><c.icon size={19} /></span><span className="min-w-0"><span className="block text-xs text-slate-500">{c.label}</span><span className="mt-0.5 block text-2xl font-extrabold">{c.value ?? '—'}</span></span></button>)}</div>
    {summary && (summary.followUpsDue > 0 || summary.awaitingApproval > 0 || summary.police?.overdue > 0 || summary.police?.check > 0) && <div className="flex flex-wrap gap-2 text-xs">
      {summary.awaitingApproval > 0 && <button onClick={() => update({ tab: 'pending', stage: 'Ready for final approval' })} className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1.5 font-semibold text-[#0D47A1] ring-1 ring-blue-100"><CheckCircle2 size={13} />{summary.awaitingApproval} ready for your final approval</button>}
      {summary.followUpsDue > 0 && <button onClick={() => update({ tab: 'incomplete', followUp: 'due' })} className="inline-flex items-center gap-1.5 rounded-full bg-violet-50 px-3 py-1.5 font-semibold text-violet-700 ring-1 ring-violet-100"><Headphones size={13} />{summary.followUpsDue} E-KYC follow-up{summary.followUpsDue === 1 ? '' : 's'} due</button>}
      {summary.police?.overdue > 0 && <button onClick={() => update({ tab: 'police', police: 'overdue' })} className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1.5 font-semibold text-red-700 ring-1 ring-red-100"><ShieldAlert size={13} />{summary.police.overdue} police verification overdue</button>}
      {summary.police?.check > 0 && <button onClick={() => update({ tab: 'police', police: 'check' })} className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1.5 font-semibold text-[#0D47A1] ring-1 ring-blue-100"><ShieldAlert size={13} />{summary.police.check} police document{summary.police.check === 1 ? '' : 's'} to check</button>}
    </div>}

    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap gap-1 border-b border-slate-100 px-3 pt-3" role="tablist">{tabs.map(([key, label]) => <button key={key} role="tab" aria-selected={tab === key} onClick={() => update({ tab: key === 'all' ? '' : key, stage: '', police: '' })} className={`rounded-t-lg border-b-2 px-3 py-2 text-xs font-bold ${tab === key ? 'border-[#0D47A1] text-[#0D47A1]' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{label}</button>)}</div>
      <div className="space-y-3 p-4">
        <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); update({ search: draftSearch.trim() }); }}>
          <div className="relative min-w-[16rem] flex-1"><Search size={15} className="absolute left-3 top-3 text-slate-400" /><input aria-label="Search partners" className={`${inputClass} pl-9`} placeholder="Name, Partner ID, Application ID, mobile or email" value={draftSearch} onChange={e => setDraftSearch(e.target.value)} /></div>
          <button className={buttonClass}>Search</button>
          <button type="button" onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters} className={secondaryButtonClass}><SlidersHorizontal size={15} />Filters{Object.keys(filters).filter(k => k !== 'search').length ? ` (${Object.keys(filters).filter(k => k !== 'search').length})` : ''}</button>
          {Object.keys(filters).length > 0 && <button type="button" onClick={clearFilters} className={secondaryButtonClass}><X size={15} />Clear</button>}
        </form>
        {showFilters && <div className="grid gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-4">
          {!isAsm && <Field title="City"><select className={inputClass} value={filters.city || ''} onChange={e => update({ city: e.target.value })}><option value="">All cities</option>{cities.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}</select></Field>}
          <Field title="District"><input className={inputClass} value={filters.district || ''} onChange={e => update({ district: e.target.value })} placeholder="Any district" /></Field>
          {!isAsm && <Field title="State"><select className={inputClass} value={filters.state || ''} onChange={e => update({ state: e.target.value })}><option value="">All states</option>{states.map(s => <option key={s}>{s}</option>)}</select></Field>}
          <Field title="PIN code"><input className={inputClass} inputMode="numeric" maxLength={6} value={filters.pincode || ''} onChange={e => update({ pincode: e.target.value.replace(/\D/g, '') })} placeholder="6 digits" /></Field>
          <Field title="Service category"><select className={inputClass} value={filters.category || ''} onChange={e => update({ category: e.target.value })}><option value="">All categories</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          {!isAsm && !isExec && <Field title="Brand (B2B)"><select className={inputClass} value={filters.brand || ''} onChange={e => update({ brand: e.target.value })}><option value="">Any brand</option>{brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>}
          {!isAsm && <Field title="Assigned ASM"><select className={inputClass} value={filters.asm || ''} onChange={e => update({ asm: e.target.value })}><option value="">Any ASM</option>{asms.map(a => <option key={a.id} value={a.id}>{a.name}{a.city?.name ? ` (${a.city.name})` : ''}</option>)}</select></Field>}
          <Field title="Applied from"><input type="date" className={inputClass} value={filters.from || ''} onChange={e => update({ from: e.target.value })} /></Field>
          <Field title="Applied to"><input type="date" className={inputClass} value={filters.to || ''} onChange={e => update({ to: e.target.value })} /></Field>
          {ekycTab && <Field title="Helping executive"><select className={inputClass} value={filters.assignee || ''} onChange={e => update({ assignee: e.target.value })}><option value="">Anyone</option><option value="me">Assigned to me</option><option value="none">Not assigned</option>{assignees.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}</select></Field>}
          {ekycTab && <Field title="Follow-up"><select className={inputClass} value={filters.followUp || ''} onChange={e => update({ followUp: e.target.value })}><option value="">All</option><option value="due">Due today, overdue or call needed</option></select></Field>}
          {['all', 'pending'].includes(tab) && <Field title="Verification stage"><select className={inputClass} value={filters.stage || ''} onChange={e => update({ stage: e.target.value })}><option value="">Any stage</option>{STAGES.map(s => <option key={s}>{s}</option>)}</select></Field>}
        </div>}
        {notice && <p role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800"><Download size={15} />{notice}</p>}
        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      </div>
      {policeTab && <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 text-xs">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Police verification status">{POLICE_VIEWS.map(([key, label]) => <button key={key} type="button" aria-pressed={policeView === key} onClick={() => update({ police: key })} className={`rounded-full px-3 py-1.5 font-semibold ring-1 ${policeView === key ? 'bg-[#0D47A1] text-white ring-[#0D47A1]' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50'}`}>{label}{summary?.police?.[key] != null ? ` (${summary.police[key]})` : ''}</button>)}</div>
        {canRemind && <button className={`${buttonClass} ml-auto`} disabled={!selected.length || sending} onClick={() => sendPolice(selected)}>{sending ? <LoaderCircle size={14} className="animate-spin" /> : <Send size={14} />}Send reminder{selected.length ? ` (${selected.length})` : ''}</button>}
        <span className="w-full text-slate-500">Reminders also go out automatically 10 days before the due date, on the due date and a week after.</span>
      </div>}
      {ekycTab && <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-violet-50/40 px-4 py-2.5 text-xs"><span className="font-semibold text-slate-600">{selected.length ? `${selected.length} selected` : 'Select partners to send an E-KYC request.'}</span><button className={buttonClass} disabled={!selected.length || sending} onClick={() => sendRequests(selected)}>{sending ? <LoaderCircle size={14} className="animate-spin" /> : <Send size={14} />}Send E-KYC request</button><span className="text-slate-400">Requests also go out automatically on day 0, 3 and 7.</span></div>}
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[980px] text-left text-sm">
          <thead className="border-y border-slate-100 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-500"><tr>{selectable && <th className="w-10 px-4 py-3"><input type="checkbox" aria-label="Select all" className="accent-[#0D47A1]" checked={rows.length > 0 && selected.length === rows.length} onChange={e => setSelected(e.target.checked ? rows.map(r => r.id) : [])} /></th>}<th className="px-4 py-3">Partner</th><th className="px-4 py-3">Contact</th><th className="px-4 py-3">Location</th><th className="px-4 py-3">Categories</th><th className="px-4 py-3">{ekycTab ? 'Helper' : 'Assigned ASM'}</th><th className="px-4 py-3">{ekycTab ? 'Registered' : policeTab ? 'Last uploaded' : 'Applied'}</th><th className="px-4 py-3">{ekycTab ? 'E-KYC' : policeTab ? 'Due by' : 'KYC'}</th><th className="px-4 py-3">{ekycTab ? 'Follow-up' : policeTab ? 'Police verification' : 'Status'}</th><th className="px-4 py-3"><span className="sr-only">Open</span></th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map(r => <tr key={r.id} className="cursor-pointer hover:bg-blue-50/40" onClick={() => navigate(policeTab ? `/super-admin/service-partners/${r.id}?tab=police` : `/super-admin/service-partners/${r.id}${r.partnerStatus === 'Pending' && !isExec ? '/review' : ''}`)}>
              {selectable && <td className="px-4 py-3" onClick={e => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${r.name}`} className="accent-[#0D47A1]" checked={selected.includes(r.id)} onChange={e => setSelected(e.target.checked ? [...selected, r.id] : selected.filter(x => x !== r.id))} /></td>}
              <td className="px-4 py-3"><Link to={`/super-admin/service-partners/${r.id}${policeTab ? '?tab=police' : ''}`} onClick={e => e.stopPropagation()} className="font-bold text-slate-900 hover:text-[#0D47A1]">{r.name}</Link><p className="mt-0.5 text-[11px] text-slate-400">{r.partnerId ? `Partner ${r.partnerId}` : r.applicationId ? `App ${r.applicationId}` : r.humanId}</p></td>
              <td className="px-4 py-3 text-xs text-slate-600"><p>{r.phone || '—'}</p><p className="max-w-[12rem] truncate text-slate-400">{r.email || ''}</p></td>
              <td className="px-4 py-3 text-xs text-slate-600"><p className="font-semibold text-slate-800">{r.city || '—'}</p><p className="text-slate-400">{[r.district, r.state, r.pincode].filter(Boolean).join(' · ')}</p></td>
              <td className="px-4 py-3 text-xs text-slate-600"><p className="max-w-[12rem]">{r.categories.join(', ') || '—'}</p></td>
              <td className="px-4 py-3 text-xs">{ekycTab ? (r.ekycAssignedTo ? <span className="font-semibold text-slate-700">{r.ekycAssignedTo}</span> : <span className="text-slate-400">Not assigned</span>) : r.asm ? <span className="font-semibold text-slate-700">{r.asm.name}</span> : <span className="text-amber-700">Super Admin queue</span>}</td>
              <td className="px-4 py-3 text-xs text-slate-600">{policeTab ? (r.police?.lastUploadedAt ? date(r.police.lastUploadedAt) : 'Never') : date(r.registeredAt)}</td>
              <td className="px-4 py-3">{policeTab && r.police ? <span className="text-xs"><span className="block font-semibold text-slate-800">{date(r.police.dueAt)}</span><span className={r.police.status === 'Overdue' ? 'font-semibold text-red-700' : 'text-slate-400'}>{r.police.status === 'Waiting for check' ? '' : policeDays(r.police)}</span></span> : ekycTab ? <div className="flex flex-col gap-1"><StatusBadge tone={ekycTone[r.ekycStatus] || 'slate'}>{r.ekycStatus}</StatusBadge><span className="text-[11px] text-slate-400">{r.ekycRequests} request{r.ekycRequests === 1 ? '' : 's'} sent</span></div> : <StatusBadge tone={docTone(r.kycStatus)}>{r.kycStatus}</StatusBadge>}</td>
              {ekycTab ? <td className="px-4 py-3 text-xs">{r.needsCall ? <StatusBadge tone="red">Call needed</StatusBadge> : r.nextFollowUpAt ? <span className={new Date(r.nextFollowUpAt) < new Date() ? 'font-semibold text-red-700' : 'text-slate-600'}>{date(r.nextFollowUpAt)}</span> : <span className="text-slate-400">—</span>}</td> : policeTab && r.police ? <td className="px-4 py-3"><div className="flex flex-col gap-1"><StatusBadge tone={policeTone[r.police.status]}>{r.police.status}</StatusBadge>{r.police.remindersSent > 0 && <span className="text-[11px] text-slate-500">{r.police.remindersSent} reminder{r.police.remindersSent === 1 ? '' : 's'}, last {date(r.police.lastReminderAt)}</span>}</div></td> : <td className="px-4 py-3"><div className="flex flex-col gap-1"><StatusBadge tone={statusTone[r.partnerStatus]}>{r.partnerStatus === 'Incomplete' ? 'E-KYC pending' : r.partnerStatus}</StatusBadge>{r.partnerStatus === 'Pending' && r.stage && <span className="text-[11px] text-slate-500">{r.stage}</span>}{r.partnerStatus === 'Active' && <span className={`text-[11px] font-semibold ${r.availability === 'Available' ? 'text-emerald-700' : r.availability === 'Busy' ? 'text-blue-700' : 'text-slate-400'}`}>{r.availability}</span>}</div></td>}
              <td className="px-4 py-3 text-slate-300">{r.partnerStatus === 'Pending' && !isExec ? <Link to={`/super-admin/service-partners/${r.id}/review`} onClick={e => e.stopPropagation()} className="inline-flex items-center gap-1 rounded-lg bg-[#0D47A1] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-blue-800">Review<ChevronRight size={13} /></Link> : <ChevronRight size={16} />}</td>
            </tr>)}
            {!loading && rows.length === 0 && <tr><td colSpan={selectable ? 10 : 9} className="px-4 py-14 text-center text-sm text-slate-400">No partners match this view.</td></tr>}
            {loading && rows.length === 0 && <tr><td colSpan={selectable ? 10 : 9} className="px-4 py-14 text-center text-sm text-slate-400"><LoaderCircle size={18} className="mx-auto animate-spin" /></td></tr>}
          </tbody>
        </table>
      </div>
      <div className="border-t border-slate-100 p-3"><Pagination currentPage={page} totalItems={meta.total || 0} itemsPerPage={20} onPageChange={p => update({ page: String(p) }, true)} /></div>
    </section>
  </AdminFrame>;
}

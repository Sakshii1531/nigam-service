// Super Admin: the onboarding executives who call registered partners and
// help them through E-KYC. They sign in to this panel with access to
// onboarding only.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Headphones, LoaderCircle, Plus, X } from 'lucide-react';
import AdminFrame from '../../components/provider-onboarding/AdminFrame';
import { apiRequest } from '../../lib/apiClient';
import { inputClass, buttonClass, secondaryButtonClass, StatusBadge, Field } from '../../components/provider-onboarding/shared';

export default function OnboardingExecutives() {
  const [rows, setRows] = useState([]), [error, setError] = useState(''), [adding, setAdding] = useState(false), [busy, setBusy] = useState(false), [notice, setNotice] = useState('');
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '' });
  const load = useCallback(() => apiRequest('/super-admin/onboarding-executives', { auth: true }).then(r => { setRows(r); setError(''); }).catch(e => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  async function create(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { await apiRequest('/super-admin/onboarding-executives', { method: 'POST', auth: true, body: form }); setNotice(`${form.name} can now sign in at the Super Admin login with ${form.email}. They will set their own password on first sign-in.`); setForm({ name: '', email: '', phone: '', password: '' }); setAdding(false); await load(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  async function toggle(r) { try { await apiRequest(`/super-admin/onboarding-executives/${r.id}`, { method: 'PATCH', auth: true, body: { status: r.status === 'Active' ? 'Suspended' : 'Active' } }); await load(); } catch (e) { setError(e.message); } }
  return <AdminFrame title="Onboarding Executives" subtitle="Staff who help registered partners complete E-KYC">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><h2 className="text-2xl font-extrabold tracking-tight">Onboarding Executives</h2><p className="mt-1 max-w-2xl text-sm text-slate-500">They see registered partners, send E-KYC requests, log follow-up calls and fill in E-KYC on a partner's behalf. They cannot verify documents, approve, export or open other modules. ASMs can do the same for their own city.</p></div>
      <button className={buttonClass} onClick={() => setAdding(true)}><Plus size={15} />Add executive</button>
    </div>
    {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {adding && <form onSubmit={create} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between"><h3 className="font-bold">New onboarding executive</h3><button type="button" onClick={() => setAdding(false)} aria-label="Close" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"><X size={17} /></button></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field title="Full name"><input className={inputClass} required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></Field>
        <Field title="Email (used to sign in)"><input className={inputClass} type="email" required value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></Field>
        <Field title="Mobile (optional)"><input className={inputClass} inputMode="numeric" maxLength={10} value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field title="Temporary password"><input className={inputClass} required minLength={8} value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /></Field>
      </div>
      <button className={buttonClass} disabled={busy}>{busy && <LoaderCircle size={15} className="animate-spin" />}Create account</button>
    </form>}
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="relative overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b border-slate-100 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Executive</th><th className="px-4 py-3">Contact</th><th className="px-4 py-3">Partners in progress</th><th className="px-4 py-3">Status</th><th className="px-4 py-3"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody className="divide-y divide-slate-100">{rows.map(r => <tr key={r.id}>
          <td className="px-4 py-3 font-semibold"><span className="flex items-center gap-2"><Headphones size={15} className="text-[#0D47A1]" />{r.name}</span></td>
          <td className="px-4 py-3 text-xs text-slate-600">{r.email}<br />{r.phone || ''}</td>
          <td className="px-4 py-3"><Link className="font-bold text-[#0D47A1]" to={`/super-admin/service-partners?tab=incomplete&assignee=${r.id}`}>{r.openPartners}</Link></td>
          <td className="px-4 py-3"><StatusBadge tone={r.status === 'Active' ? 'green' : 'slate'}>{r.status}</StatusBadge></td>
          <td className="px-4 py-3 text-right"><button className={secondaryButtonClass} onClick={() => toggle(r)}>{r.status === 'Active' ? 'Suspend' : 'Reactivate'}</button></td>
        </tr>)}
        {!rows.length && <tr><td colSpan={5} className="px-4 py-12 text-center text-sm text-slate-400">No onboarding executives yet.</td></tr>}</tbody>
      </table></div>
    </section>
  </AdminFrame>;
}

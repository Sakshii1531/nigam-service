import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Download, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/apiClient';
import { AGE_BANDS } from '../components/protection/PlanCoverage';

// NCC Shield / AMC certificate, issued once NCC approves the product
// verification. "Download" uses the browser's Save as PDF.

const date = (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '-');

export default function ProtectionCertificate() {
  const { kind, id } = useParams(), navigate = useNavigate();
  const [data, setData] = useState(null), [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    if (!['amc', 'extended-warranty'].includes(kind)) { setError('Certificate not found'); return undefined; }
    apiRequest(`/warranty-amc/${kind}/${kind === 'amc' ? 'subscriptions' : 'orders'}/${id}`, { auth: true })
      .then((d) => alive && setData(d)).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [kind, id]);
  const p = data?.purchase, amc = kind === 'amc';
  const approved = p?.activation?.status === 'Approved';
  const rows = p ? [
    ['Certificate number', p.activation?.certificateNumber],
    ['Plan', p.planSnapshot?.name || p.plan?.name || p.planName],
    ['Customer', p.contact?.name || p.fullName || '-'],
    ['Mobile', p.contact?.phone || p.mobile || '-'],
    ['Product', [p.brand, p.applianceCategory].filter(Boolean).join(' ')],
    ['Model', p.model || p.modelNumber || '-'],
    [amc ? 'Serial number' : 'Serial number / IMEI', p.activation?.serialNumber || '-'],
    ...(amc ? [['Units covered', p.units || 1], ['Appliance age at purchase', AGE_BANDS[p.ageBand] || '-'], ['Service visits', p.visitsTotal]] : [['Invoice value', p.invoiceValue ? `Rs. ${p.invoiceValue}` : '-'], ['Repair claims', p.claimsTotal]]),
    ['Coverage starts', date(amc ? p.activation?.decidedAt : p.validFrom || p.activation?.decidedAt)],
    ['Coverage ends', date(amc ? p.expiryDate : p.validTill)],
    ['Service address', p.address?.line ? `${p.address.line}, ${p.address.city}, ${p.address.state} ${p.address.pincode || ''}` : p.pincode || '-'],
    ['Order number', p.humanId || p.id],
  ] : [];

  return <main className="min-h-screen bg-[#f4f7fc] px-4 py-6 print:bg-white print:p-0">
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <button onClick={() => navigate(`/protection-plans/${kind}/${id}`)} className="flex min-h-10 items-center gap-2 text-sm font-bold text-slate-500"><ArrowLeft size={18} />Plan details</button>
        {approved && <button onClick={() => window.print()} className="flex min-h-11 items-center gap-2 rounded-xl bg-blue-900 px-4 text-sm font-bold text-white"><Download size={16} />Download / print</button>}
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p>}
      {!data && !error && <p role="status" className="rounded-xl bg-white p-4 text-sm text-slate-500">Loading certificate…</p>}
      {p && !approved && <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">The certificate is issued once NCC verifies your product and activates the plan.</p>}
      {p && approved && <article aria-label="Protection certificate" className="rounded-3xl border-4 border-double border-[#0D47A1] bg-white p-6 shadow-sm sm:p-10 print:rounded-none print:shadow-none">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-5">
          <div><p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#0D47A1]">Nigam Care Company</p><h1 className="mt-2 text-2xl font-extrabold text-slate-900 sm:text-3xl">{amc ? 'AMC Certificate' : 'NCC Shield Certificate'}</h1></div>
          <ShieldCheck size={56} className="shrink-0 text-[#0D47A1]" />
        </div>
        <p className="mt-5 text-sm leading-6 text-slate-600">This certifies that the product below has been verified by Nigam Care Company and is covered under the plan stated, subject to its terms and conditions.</p>
        <dl className="mt-5 grid gap-x-6 gap-y-3 sm:grid-cols-2">{rows.map(([k, v]) => <div key={k} className="border-b border-slate-100 pb-2"><dt className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{k}</dt><dd className="mt-1 break-words text-sm font-bold text-slate-900">{v ?? '-'}</dd></div>)}</dl>
        {p.planSnapshot?.terms && <div className="mt-6"><h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">Terms & conditions</h2><p className="mt-2 whitespace-pre-line text-xs leading-5 text-slate-600">{p.planSnapshot.terms}</p></div>}
        <p className="mt-8 text-xs text-slate-500">Verified on {date(p.activation.decidedAt)}. Keep this certificate with your purchase invoice. For service, open My Plans in the Nigam Care app.</p>
      </article>}
    </div>
  </main>;
}

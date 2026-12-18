// Assisted E-KYC: an onboarding executive, ASM or Super Admin fills in the
// partner's E-KYC with them (usually on a call). Every entry is recorded under
// the staff member's name.
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Headphones } from 'lucide-react';
import AdminFrame from '../../components/provider-onboarding/AdminFrame';
import ApplicationWizard from '../../components/partner-application/ApplicationWizard';
import { apiRequest } from '../../lib/apiClient';

export default function AssistedEkyc() {
  const { id } = useParams();
  const [data, setData] = useState(null), [error, setError] = useState('');
  const load = useCallback(() => apiRequest(`/super-admin/service-partners/${id}/ekyc`, { auth: true }).then(d => { setData(d); setError(''); }).catch(e => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  return <AdminFrame title="Assisted E-KYC" subtitle={data?.provider?.name}>
    <Link to={`/super-admin/service-partners/${id}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D47A1]"><ArrowLeft size={15} />Back to the partner profile</Link>
    <div className="flex gap-3 rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm leading-6 text-blue-900"><Headphones size={18} className="mt-0.5 shrink-0" /><p>You are filling in E-KYC <strong>on behalf of {data?.provider?.name || 'the partner'}</strong> ({data?.provider?.phone}). Ask the partner for each detail and document, for example on a call or WhatsApp. To verify their mobile or email, send the code and ask them to read it to you. Everything you enter is recorded under your name.</p></div>
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>}
    {data && data.editable && <div className="max-w-3xl"><ApplicationWizard key={data.application.revision} data={data} onChange={setData} base={`/super-admin/service-partners/${id}/ekyc`} assisted /></div>}
    {data && !data.editable && <p className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800"><CheckCircle2 size={17} />E-KYC is submitted ({data.ekyc?.status}). Verification continues on the partner profile.</p>}
  </AdminFrame>;
}

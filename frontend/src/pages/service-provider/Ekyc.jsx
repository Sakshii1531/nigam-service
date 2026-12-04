// E-KYC for a registered partner: the same verification steps, opened when
// the partner is ready (or filled in with an NCC executive's help).
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../lib/apiClient';
import ApplicationWizard from '../../components/partner-application/ApplicationWizard';
import { DocStatus } from '../../components/partner-application/parts';

export default function Ekyc() {
  const { user, updateUser } = useAuth();
  const providerAccess = user?.providerAccess;
  const [data, setData] = useState(null), [error, setError] = useState('');
  const apply = useCallback(result => {
    setData(result); setError('');
    if (JSON.stringify(providerAccess) !== JSON.stringify(result.eligibility)) updateUser({ providerAccess: result.eligibility });
  }, [updateUser, providerAccess]);
  useEffect(() => { apiRequest('/service-provider/application', { auth: true }).then(apply).catch(e => setError(e.message)); }, [apply]);
  const app = data?.application;
  return <main className="min-h-screen bg-[#F5F7FB] text-slate-900">
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:py-10">
      <Link to="/service-provider/onboarding" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D47A1]"><ArrowLeft size={15} />Back to my dashboard</Link>
      <div><h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">E-KYC</h1><p className="mt-1 text-sm text-slate-500">{data?.editable ? 'Your progress is saved at every step. You can stop and come back any time.' : 'Your identity verification with NCC.'}</p></div>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>}
      {data && data.editable && <ApplicationWizard key={app.revision} data={data} onChange={apply} />}
      {data && !data.editable && <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-800"><CheckCircle2 size={17} className="text-emerald-600" />{data.ekyc?.status === 'Verified' ? 'Your E-KYC is verified.' : app ? 'Your E-KYC is submitted. NCC is checking it.' : 'No E-KYC is needed for your account.'}</p>
        {app && <ul className="divide-y divide-slate-100">{Object.values(app.documents).filter(d => d.required || d.uploaded.length).map(d => <li key={d.key} className="flex items-center justify-between gap-3 py-2.5"><span className="text-sm">{d.label}</span><DocStatus status={d.status} /></li>)}</ul>}
      </section>}
    </div>
  </main>;
}

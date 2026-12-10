// E-KYC for a registered partner: five short screens, then a confirmation and
// what happens next. NCC executives can fill the same screens for the partner.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, Check, ClipboardCheck, FileSearch, Package, Rocket } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../lib/apiClient';
import ApplicationWizard from '../../components/partner-application/ApplicationWizard';
import { DocStatus, NEXT_STEPS } from '../../components/partner-application/parts';

const ICONS = { verification: FileSearch, assessment: ClipboardCheck, approval: BadgeCheck, kit: Package, active: Rocket };
const CONFETTI = ['#0D47A1', '#FFD100', '#16A34A', '#E11D48', '#0EA5E9', '#F59E0B'];

/** Done / current marks come from the partner's journey on the dashboard. */
function WhatHappensNext({ progress }) {
  const done = key => {
    const p = Object.fromEntries((progress || []).map(s => [s.key, s.done]));
    return { verification: p.ekyc, assessment: p.assessment && p.certification, approval: p.approval, kit: p.kit, active: p.active }[key];
  };
  return <section className="rounded-3xl border border-blue-100 bg-white p-5 shadow-sm">
    <h2 className="text-base font-extrabold text-[#0D47A1]">What happens next?</h2>
    <ol className="mt-4 space-y-0">{NEXT_STEPS.map(([key, title, note], i) => {
      const Icon = ICONS[key], complete = Boolean(done(key));
      return <li key={key} className="relative flex gap-3 pb-5 last:pb-0">
        {i < NEXT_STEPS.length - 1 && <span className="absolute left-5 top-10 h-[calc(100%-2.5rem)] w-px bg-blue-100" aria-hidden="true" />}
        <span className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${complete ? 'bg-emerald-500 text-white' : 'bg-[#FFD100] text-[#0D47A1]'}`}>{complete ? <Check size={18} /> : <Icon size={18} />}</span>
        <div className="pt-1"><p className="text-sm font-bold text-slate-900">{title}</p><p className="text-xs text-slate-500">{complete ? 'Done' : note}</p></div>
      </li>;
    })}</ol>
  </section>;
}

function Submitted({ data, fresh }) {
  const app = data.application;
  if (data.ekyc?.status === 'Rejected') return <section className="rounded-3xl border border-red-200 bg-white p-5 shadow-sm">
    <h1 className="text-lg font-extrabold text-slate-900">Your application was not approved</h1>
    {app.decisionReason && <p className="mt-2 text-sm leading-6 text-slate-600">{app.decisionReason}</p>}
    <p className="mt-2 text-xs text-slate-500">Application ID {app.applicationId}. Contact NCC support if you have questions.</p>
  </section>;
  return <div className="space-y-4">
    <section className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white px-5 pb-6 pt-8 text-center shadow-sm">
      {fresh && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-28">{Array.from({ length: 18 }, (_, i) => <span key={i} className="absolute h-2 w-1 rounded-sm" style={{ left: `${(i * 53) % 100}%`, top: `${(i * 37) % 80}%`, background: CONFETTI[i % CONFETTI.length], transform: `rotate(${i * 40}deg)` }} />)}</div>}
      <span className="relative mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg shadow-emerald-500/30 ring-8 ring-emerald-50"><Check size={40} strokeWidth={3} /></span>
      <h1 className="relative mt-5 text-xl font-extrabold leading-snug text-slate-900">{data.ekyc?.status === 'Verified' ? 'Your E-KYC is verified' : 'Your E-KYC Application Has Been Submitted Successfully!'}</h1>
      <p className="mt-2 text-sm text-slate-500">{data.ekyc?.status === 'Verified' ? 'NCC has checked your documents.' : 'Your application is now under NCC verification.'}</p>
      <p className="mt-1 text-xs text-slate-400">Application ID <strong className="text-slate-700">{app.applicationId}</strong></p>
      <Link to="/service-provider/onboarding" className="mt-5 flex w-full items-center justify-center rounded-2xl bg-[#FFD100] py-3.5 text-[15px] font-bold text-[#0D47A1] shadow-sm transition hover:bg-[#F5C400]">Go to Dashboard</Link>
    </section>
    <WhatHappensNext progress={data.progress} />
    <details className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <summary className="cursor-pointer text-sm font-bold text-slate-800">Your documents</summary>
      <ul className="mt-2 divide-y divide-slate-100">{Object.values(app.documents).filter(d => d.required || d.uploaded.length).map(d => <li key={d.key} className="flex items-center justify-between gap-3 py-2.5"><span className="text-sm">{d.label}</span><DocStatus status={d.status} /></li>)}</ul>
    </details>
  </div>;
}

export default function Ekyc() {
  const { user, updateUser } = useAuth();
  const providerAccess = user?.providerAccess;
  const [data, setData] = useState(null), [error, setError] = useState(''), [fresh, setFresh] = useState(false);
  const apply = useCallback(result => {
    setData(result); setError('');
    if (JSON.stringify(providerAccess) !== JSON.stringify(result.eligibility)) updateUser({ providerAccess: result.eligibility });
  }, [updateUser, providerAccess]);
  useEffect(() => { apiRequest('/service-provider/application', { auth: true }).then(apply).catch(e => setError(e.message)); }, [apply]);
  const app = data?.application;
  return <main className="min-h-screen bg-[#F5F7FB] text-slate-900">
    <div className="mx-auto max-w-lg space-y-4 px-4 py-5 sm:py-8">
      <Link to="/service-provider/onboarding" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0D47A1]"><ArrowLeft size={15} />My dashboard</Link>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>}
      {data && data.editable && <ApplicationWizard key={app.revision} data={data} onChange={apply} onSubmitted={() => { setFresh(true); window.scrollTo({ top: 0 }); }} />}
      {data && !data.editable && app && <Submitted data={data} fresh={fresh} />}
      {data && !app && <p className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600 shadow-sm">No E-KYC is needed for your account.</p>}
    </div>
  </main>;
}

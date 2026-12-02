import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, ClipboardCheck, FileCheck2, History, LogOut, Package, RefreshCw, ShieldCheck, Wrench, XCircle } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../lib/apiClient';
import { buttonClass, secondaryButtonClass, Timeline, Panel, StatusBadge, JourneyProgress, dateTime } from '../../components/provider-onboarding/shared';
import ApplicationWizard from '../../components/partner-application/ApplicationWizard';
import { DocumentCard, DocStatus } from '../../components/partner-application/parts';

const REJECTED = ['ASM_REJECTED', 'SUPER_ADMIN_REJECTED'];

export default function OnboardingJourney() {
  const { user, updateUser, logout } = useAuth(), navigate = useNavigate();
  const providerAccess = user?.providerAccess;
  const [data, setData] = useState(null), [orders, setOrders] = useState([]), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const apply = useCallback(result => {
    setData(result); setError('');
    if (JSON.stringify(providerAccess) !== JSON.stringify(result.eligibility)) updateUser({ providerAccess: result.eligibility });
  }, [updateUser, providerAccess]);
  const refresh = useCallback(async () => {
    try {
      const [result, history] = await Promise.all([apiRequest('/service-provider/application', { auth: true }), apiRequest('/service-provider/kits/orders', { auth: true }).catch(() => [])]);
      setOrders(Array.isArray(history) ? history : []);
      apply(result);
    } catch (e) { setError(e.message); }
  }, [apply]);
  const editable = data?.editable;
  useEffect(() => {
    refresh();
    // While the applicant is filling the form, polling would only fight their typing.
    if (editable) return undefined;
    const timer = setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [refresh, editable]);

  const app = data?.application, ready = data?.eligibility?.eligible;
  async function online() { setBusy(true); try { await apiRequest('/service-provider/profile/availability', { method: 'PATCH', auth: true, body: { availability: 'Available' } }); navigate('/service-provider/dashboard'); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  const rejected = REJECTED.includes(app?.state), approved = app?.state === 'APPROVED';
  const statusTitle = ready ? 'You are ready for jobs' : rejected ? 'Your application was not approved' : approved ? 'Approved! Complete your onboarding kit' : app?.state === 'SUPER_ADMIN_REVIEW' ? 'Verified, waiting for final approval' : 'NCC is verifying your application';
  const statusText = ready ? 'You can receive jobs in your approved service categories. Choose Go Online when you are ready.'
    : rejected ? 'NCC could not approve your application. The reason is below. Contact NCC support if you think this is a mistake.'
      : approved ? `Your Partner ID is ${data.provider.humanId}. Buy your onboarding kit and confirm delivery with the code inside the parcel to start receiving jobs.`
        : app?.state === 'SUPER_ADMIN_REVIEW' ? 'Your area manager has checked your documents. A Super Admin will now give the final approval.'
          : 'Your area manager (or NCC head office) is checking each document. You will be told here if anything needs to be corrected.';
  const attention = app ? Object.values(app.documents).filter(d => d.status === 'Re-upload Required') : [];

  return <main className="min-h-screen bg-[#F5F7FB] text-slate-900">
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-7 sm:px-6 lg:px-8 lg:py-10">
      <header className="flex items-start justify-between gap-4"><div><p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-[#0D47A1]">Nigam Care Partner</p><h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{editable ? 'Complete your application' : 'My application'}</h1><p className="mt-2 text-sm text-slate-500">{editable ? 'Your progress is saved at every step.' : 'Follow your application from verification to your first job.'}</p></div><button aria-label="Sign out" onClick={() => logout()} className={secondaryButtonClass}><LogOut size={15} /><span className="hidden sm:inline">Sign out</span></button></header>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>}
      {!data && !error && <p className="rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">Loading your application…</p>}
      {data && editable && <ApplicationWizard key={app.revision} data={data} onChange={apply} />}
      {data && !editable && <>
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center gap-3"><div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-lg font-bold text-[#0D47A1]">{data.provider.name?.split(' ').map(n => n[0]).slice(0, 2).join('')}</div><div><h2 className="font-bold">{data.provider.name}</h2><p className="mt-1 text-xs text-slate-400">{approved && data.provider.humanId ? `Partner ID ${data.provider.humanId} · ` : ''}Application {app?.applicationId || '—'} · {data.provider.city || 'Service partner'}</p></div></div><StatusBadge tone={ready ? 'green' : rejected ? 'red' : 'amber'}>{ready ? <Check size={12} /> : rejected ? <XCircle size={12} /> : <ClipboardCheck size={12} />}{ready ? 'Eligible for jobs' : app?.stateLabel || 'In progress'}</StatusBadge></section>
        {!rejected && <JourneyProgress application={app} orders={orders} ready={ready} legacy={data.eligibility.legacy} />}
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-6">
            <section className={`overflow-hidden rounded-2xl border shadow-sm ${ready ? 'border-emerald-200 bg-emerald-50/60' : rejected ? 'border-red-200 bg-red-50/50' : 'border-blue-100 bg-gradient-to-br from-blue-50/90 to-white'}`}><div className="p-5 sm:p-6"><span className="text-[10px] font-bold uppercase tracking-wider text-[#0D47A1]">{ready ? 'You’re all set' : 'Where things stand'}</span><h2 className="mt-2 text-xl font-bold tracking-tight">{statusTitle}</h2><p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">{statusText}</p>{app?.interviewAt && !approved && <p className="mt-3 text-xs font-medium text-slate-500">Interview with your area manager: {dateTime(app.interviewAt)}</p>}<div className="mt-5 flex flex-wrap gap-3">{ready && <button disabled={busy} onClick={online} className={buttonClass}>Go Online <ArrowRight size={15} /></button>}{data.canBuyKits && <Link className={ready ? secondaryButtonClass : buttonClass} to="/service-provider/kits"><Package size={16} />Shop kits &amp; track orders</Link>}<button className={secondaryButtonClass} onClick={refresh}><RefreshCw size={14} />Refresh status</button></div></div>{app?.decisionReason && <div className="border-t border-blue-100/70 bg-white/60 px-5 py-4 sm:px-6"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Latest message from NCC</p><p className="mt-1.5 break-words text-sm text-slate-700">{app.decisionReason}</p></div>}</section>
            {attention.length > 0 && <div className="space-y-3"><h2 className="text-sm font-bold text-amber-800">Please upload again</h2>{attention.map(d => <DocumentCard key={d.key} doc={d} onUpload={async (key, body) => apply(await apiRequest(`/service-provider/application/documents/${key}`, { method: 'POST', auth: true, body }))} base="/service-provider/application/documents" />)}</div>}
            {app && <Panel title="Document verification" description="Each document is checked on its own." icon={FileCheck2}><ul className="divide-y divide-slate-100">{Object.values(app.documents).filter(d => d.required || d.uploaded.length || d.status !== 'Not Submitted').map(d => <li key={d.key} className="flex items-center justify-between gap-3 py-3 first:pt-0"><span className="min-w-0 text-sm font-medium">{d.label}</span><DocStatus status={d.expired && d.status === 'Verified' ? 'Expired' : d.status} /></li>)}</ul></Panel>}
            <Panel title="Your service categories" description="Only categories NCC approves become available for jobs." icon={Wrench} action={app && <StatusBadge tone="slate">{app.approvedCategories.length} approved</StatusBadge>}>
              {app ? <ul className="divide-y divide-slate-100">{app.requestedCategories.map(c => { const ok = app.approvedCategories.some(x => x.id === c.id); return <li key={c.id} className="flex items-center justify-between gap-3 py-3 first:pt-0"><span className="min-w-0 text-sm font-medium">{c.name}</span><StatusBadge tone={ok ? 'green' : 'slate'}>{ok ? 'Approved' : approved || rejected ? 'Not approved' : 'Requested'}</StatusBadge></li>; })}</ul> : <p className="text-sm text-slate-500">Your previously approved categories remain on your profile.</p>}
            </Panel>
          </div>
          <aside className="min-w-0 space-y-6">
            <Panel title="Before you receive jobs" icon={ShieldCheck}><ul className="space-y-4">{[
              { text: 'Submit your application', done: Boolean(app?.submittedAt) || data.eligibility.legacy },
              { text: 'Documents verified by NCC', done: ['SUPER_ADMIN_REVIEW', 'APPROVED'].includes(app?.state) || data.eligibility.legacy },
              { text: 'Final approval by NCC', done: approved || data.eligibility.legacy },
              { text: 'Pay for a qualifying kit and confirm delivery', done: ready || orders.some(o => o.status === 'ReceiptVerified' && o.paymentStatus === 'Paid' && o.items?.some(i => i.qualifiesForOnboarding)) },
            ].map(item => <li key={item.text} className="flex items-start gap-2.5 text-xs leading-5"><Check className={`mt-0.5 shrink-0 rounded-full p-0.5 ${item.done ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-300'}`} size={17} /><span className={item.done ? 'text-slate-700' : 'text-slate-500'}>{item.text}</span></li>)}</ul>{data.provider.legacyExemption?.recordedAt && <p className="mt-4 text-xs leading-5 text-blue-800">Your existing active account is covered by the recorded legacy onboarding exemption.</p>}</Panel>
            <Panel title="History" description="Every update on your application." icon={History}><Timeline events={app?.events} /></Panel>
          </aside>
        </div>
      </>}
    </div>
  </main>;
}

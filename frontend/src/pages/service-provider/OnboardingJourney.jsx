// The partner's home until they are approved: onboarding progress, the next
// step, and the parts of the app that are open (profile, skill tests, Academy,
// E-KYC). Work features stay locked until activation.
import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Award, BadgeCheck, BookOpen, Check, ChevronRight, ClipboardCheck, FileCheck2, History, Lock, LogOut, Package, RefreshCw, ShieldCheck, ShoppingCart, Star, User, Wallet, Wrench, Boxes, XCircle } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiRequest, resolveMediaUrl } from '../../lib/apiClient';
import serviceProviderAvatar from '../../assets/service_provider_avatar.png';
import { buttonClass, secondaryButtonClass, Timeline, Panel, StatusBadge } from '../../components/provider-onboarding/shared';
import { DocumentCard, DocStatus } from '../../components/partner-application/parts';

const REJECTED = ['ASM_REJECTED', 'SUPER_ADMIN_REJECTED'];
const ekycTone = { Verified: 'green', 'Correction needed': 'red', Rejected: 'red', Submitted: 'blue', 'Under verification': 'blue' };

function Tracker({ steps }) {
  const current = steps.findIndex(s => !s.done);
  return <ol aria-label="Onboarding progress" className="grid grid-cols-5 gap-1 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
    {steps.map((s, i) => <li key={s.key} aria-current={i === current ? 'step' : undefined} className="flex min-w-0 flex-col items-center gap-1.5 text-center">
      <span className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${s.done ? 'bg-emerald-500 text-white' : i === current ? 'bg-[#0D47A1] text-white ring-4 ring-blue-100' : 'bg-slate-100 text-slate-400'}`}>{s.done ? <Check size={15} /> : i + 1}</span>
      <span className={`text-[10px] font-semibold leading-tight sm:text-[11px] ${s.done ? 'text-emerald-700' : i === current ? 'text-[#0D47A1]' : 'text-slate-400'}`}>{s.label}</span>
    </li>)}
  </ol>;
}

function Tile({ to, icon: Icon, title, text, badge, locked }) {
  const body = <><span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${locked ? 'bg-slate-100 text-slate-400' : 'bg-blue-50 text-[#0D47A1]'}`}>{locked ? <Lock size={18} /> : <Icon size={19} />}</span>
    <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">{title}{badge}</span><span className="mt-0.5 block text-xs leading-5 text-slate-500">{text}</span></span>
    {!locked && <ArrowRight size={16} className="shrink-0 text-slate-300" />}</>;
  const cls = 'flex items-center gap-3 rounded-2xl border bg-white p-4 shadow-sm';
  return locked ? <div className={`${cls} border-dashed border-slate-200 opacity-75`} aria-disabled="true">{body}</div> : <Link to={to} className={`${cls} border-slate-200 transition hover:border-blue-200 hover:shadow`}>{body}</Link>;
}

export default function OnboardingJourney() {
  const { user, updateUser, logout } = useAuth(), navigate = useNavigate();
  const providerAccess = user?.providerAccess;
  const [data, setData] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [onboardingKit, setOnboardingKit] = useState(null);
  const [selfiePhotoUrl, setSelfiePhotoUrl] = useState('');
  const apply = useCallback(result => {
    setData(result); setError('');
    if (JSON.stringify(providerAccess) !== JSON.stringify(result.eligibility)) updateUser({ providerAccess: result.eligibility });
  }, [updateUser, providerAccess]);
  const refresh = useCallback(async () => { try { apply(await apiRequest('/service-provider/application', { auth: true })); } catch (e) { setError(e.message); } }, [apply]);
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 20000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [refresh]);

  const app = data?.application, ready = data?.eligibility?.eligible, ekyc = data?.ekyc?.status;
  const needsKit = Boolean(data && ekyc === 'Verified' && !data.kit?.paid && !ready && !REJECTED.includes(app?.state));

  // Fetch the live qualifying onboarding kit so Step 3 shows real contents & pricing.
  useEffect(() => {
    if (!needsKit) return;
    let active = true;
    apiRequest('/service-provider/kits', { auth: true })
      .then((list) => {
        if (!active) return;
        const kits = Array.isArray(list) ? list : [];
        const match = kits.find((k) => k.qualifiesForOnboarding && k.isActive !== false) || kits[0] || null;
        setOnboardingKit(match);
      })
      .catch(() => {});
    // Also load the verified live selfie as photo fallback when no separate avatarUrl is set.
    const selfieSide = app?.documents?.selfie?.uploaded?.[0];
    if (!data?.provider?.avatarUrl && !user?.avatarUrl && selfieSide) {
      apiRequest(`/service-provider/application/documents/selfie/${selfieSide}`, { auth: true })
        .then((res) => { if (active && res?.url) setSelfiePhotoUrl(res.url); })
        .catch(() => {});
    }
    return () => { active = false; };
  }, [needsKit, data?.provider?.avatarUrl, user?.avatarUrl, app?.documents?.selfie?.uploaded]);
  const progress = data?.progress || [];
  const rejected = REJECTED.includes(app?.state), approved = app?.state === 'APPROVED';
  async function online() { setBusy(true); try { await apiRequest('/service-provider/profile/availability', { method: 'PATCH', auth: true, body: { availability: 'Available' } }); navigate('/service-provider/dashboard'); } catch (e) { setError(e.message); } finally { setBusy(false); } }

  const skillTest = <Link to="/service-provider/skills-certifications" className={buttonClass}><Award size={16} />Take a skill test</Link>;
  let next;
  if (!data) next = null;
  else if (ready) next = { title: 'You are ready for jobs', text: 'Choose Go Online when you want to receive jobs in your approved categories.', action: <button disabled={busy} onClick={online} className={buttonClass}>Go Online <ArrowRight size={15} /></button> };
  else if (rejected) next = { title: 'Your application was not approved', text: app.decisionReason || 'Please contact NCC support.', tone: 'red' };
  else if (!app) next = { title: 'Welcome back', text: 'Your account is set up.' };
  else if (app.profile?.waitingForCity?.city && app.state === 'DRAFT') next = { title: `NCC is coming soon to ${app.profile.waitingForCity.city}`, text: `You are on the list. We will send you a message the day NCC starts in ${app.profile.waitingForCity.city}, and you can finish your E-KYC then. Meanwhile, you can learn in the NCC Academy. If you can work in a city NCC already serves, choose it in your E-KYC.`, action: <Link to="/service-provider/ekyc" className={buttonClass}><ShieldCheck size={16} />Open E-KYC</Link> };
  else if (['Not started', 'In progress'].includes(ekyc)) next = { title: ekyc === 'Not started' ? 'Next: complete your E-KYC' : 'Continue your E-KYC', text: `Upload your selfie, Aadhaar, PAN, address and bank details so NCC can verify you. It takes about 10 minutes and saves as you go.${data.ekyc.assignedName ? ` ${data.ekyc.assignedName} from NCC can help you.` : ' Our team can also call and help you.'}`, action: <Link to="/service-provider/ekyc" className={buttonClass}><ShieldCheck size={16} />{ekyc === 'Not started' ? 'Start E-KYC' : 'Continue E-KYC'}</Link> };
  else if (ekyc === 'Correction needed') next = { title: 'NCC asked you to correct your E-KYC', text: app.decisionReason || 'Open your E-KYC to see what to change.', tone: 'red', action: <Link to="/service-provider/ekyc" className={buttonClass}>Correct E-KYC <ArrowRight size={15} /></Link> };
  else if (ekyc !== 'Verified') next = { title: 'NCC is verifying your E-KYC', text: `Our team is checking your documents. You will be told here if anything needs to change. After that you can order your partner kit.${data.certified ? '' : ' Meanwhile, you can take your skill test.'}`, action: data.certified ? null : skillTest };
  else if (!data.kit?.paid) {
    const partnerName = data?.provider?.name?.trim() || user?.name?.trim() || 'Service Partner';
    const rawPhoto = data?.provider?.avatarUrl || selfiePhotoUrl || user?.avatarUrl || '';
    const photoSrc = rawPhoto ? resolveMediaUrl(rawPhoto) : serviceProviderAvatar;
    next = {
      tone: 'kit-welcome',
      content: (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_12px_35px_rgba(6,33,77,0.10)]">
            {/* Curved Navy Blue & Yellow Header */}
            <div className="relative bg-gradient-to-b from-[#06214D] to-[#0D47A1] px-4 pt-6 pb-16 text-center">
              <div className="inline-flex items-center gap-2 rounded-full border-2 border-[#FFD400] bg-[#06214D]/90 px-5 py-1.5 shadow-md">
                <span className="h-2 w-2 rounded-full bg-[#FFD400]" />
                <span className="text-sm font-black tracking-wide text-white sm:text-base">
                  Welcome to Onboard
                </span>
                <span className="h-2 w-2 rounded-full bg-[#FFD400]" />
              </div>
              {/* Yellow + White curved wave */}
              <svg
                viewBox="0 0 1200 120"
                preserveAspectRatio="none"
                className="pointer-events-none absolute bottom-0 left-0 h-14 w-full sm:h-16"
                aria-hidden="true"
              >
                <path d="M0,45 C300,115 900,-15 1200,55 L1200,120 L0,120 Z" fill="#FFD400" />
                <path d="M0,65 C300,130 900,5 1200,72 L1200,120 L0,120 Z" fill="#FFFFFF" />
              </svg>
            </div>

            {/* Partner Photo, Name, E-KYC Badge & Congrats */}
            <div className="relative z-10 -mt-14 px-5 pb-6 text-center sm:px-8">
              <div className="relative mx-auto h-28 w-28 sm:h-32 sm:w-32">
                <img
                  src={photoSrc}
                  alt={partnerName}
                  onError={(e) => { e.currentTarget.src = serviceProviderAvatar; }}
                  className="h-full w-full rounded-full border-4 border-white object-cover shadow-lg ring-4 ring-[#FFD400]"
                />
                <span
                  className="absolute right-0 bottom-0 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-[#0D47A1] text-white shadow-md"
                  title="E-KYC Verified"
                >
                  <BadgeCheck size={20} />
                </span>
              </div>

              <h2 className="mt-3 text-xl font-black tracking-tight text-[#06214D] sm:text-2xl">
                {partnerName}
              </h2>

              <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3.5 py-1 text-xs font-bold text-[#0D47A1] ring-1 ring-blue-100">
                <Check size={14} className="rounded-full bg-[#0D47A1] p-0.5 text-white" />
                Your E-KYC is verified
              </div>

              <div className="mx-auto my-3.5 flex max-w-xs items-center justify-center gap-2 text-[#FFD400]">
                <span className="h-px flex-1 bg-slate-200" />
                <Star size={12} fill="currentColor" />
                <Star size={15} fill="currentColor" />
                <Star size={12} fill="currentColor" />
                <span className="h-px flex-1 bg-slate-200" />
              </div>

              <h3 className="text-2xl font-black tracking-tight text-[#06214D]">
                {approved ? 'Approved & Ready!' : 'Congratulations!'}
              </h3>
              <p className="mt-1 text-sm text-slate-600 sm:text-base">
                You are now a <span className="font-extrabold text-[#0D47A1]">Service Partner</span> of{' '}
                <span className="font-extrabold text-[#06214D]">Nigam Care Company</span>
              </p>
              <p className="mx-auto mt-1.5 max-w-md text-xs text-slate-500">
                Order your official joining kit to complete this step. Steps 4 &amp; 5 continue immediately after payment, and customer jobs unlock once NCC marks your kit as delivered.
              </p>

              {/* Main CTA Button */}
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <Link
                  to="/service-provider/kits"
                  className="inline-flex w-full max-w-md items-center justify-between gap-3 rounded-full border-2 border-[#FFD400] bg-gradient-to-r from-[#06214D] to-[#0D47A1] px-5 py-3 text-sm font-extrabold text-white shadow-lg shadow-blue-900/20 transition hover:brightness-110 active:scale-[0.99] sm:text-base"
                >
                  <span className="flex items-center gap-3 border-r border-white/25 pr-3">
                    <ShoppingCart size={20} className="text-[#FFD400]" />
                  </span>
                  <span className="flex-1 text-center">Order My Joining Kit</span>
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FFD400] text-[#06214D]">
                    <ChevronRight size={20} strokeWidth={3} />
                  </span>
                </Link>
              </div>

              {/* Compact Live Kit Preview Strip */}
              {onboardingKit && (
                <div className="mx-auto mt-4 max-w-xl rounded-2xl border border-blue-100 bg-slate-50/80 p-3.5 text-left text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-extrabold text-[#06214D]">
                      <Package size={15} className="text-[#0D47A1]" />
                      {onboardingKit.name}
                    </span>
                    <span className="font-black text-[#0D47A1]">
                      ₹{Number(onboardingKit.price || 0).toLocaleString('en-IN')}{' '}
                      <span className="text-[10px] font-semibold text-slate-500">
                        ({onboardingKit.gstInclusive !== false ? 'Incl.' : 'Excl.'} {onboardingKit.gstPercent ?? 18}% GST
                        {onboardingKit.shippingCharge ? ` + ₹${Number(onboardingKit.shippingCharge).toLocaleString('en-IN')} shipping` : ''})
                      </span>
                    </span>
                  </div>
                  {Array.isArray(onboardingKit.contents) && onboardingKit.contents.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {onboardingKit.contents.map((item) => (
                        <span
                          key={item}
                          className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800"
                        >
                          <Check size={11} /> {item}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="mt-4 flex justify-center">
                <button className={secondaryButtonClass} onClick={refresh}>
                  <RefreshCw size={14} /> Refresh Status
                </button>
              </div>
            </div>
          </div>

          {/* Payment Methods Info Card (Option A — Real Razorpay UPI/QR Checkout on /kits) */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-center bg-white pt-3">
              <span className="rounded-full bg-[#06214D] px-6 py-1 text-xs font-extrabold tracking-wide text-white">
                Make Payment
              </span>
            </div>
            <div className="mx-5 mt-2 h-0.5 bg-[#FFD400]" />
            <div className="flex flex-col items-center justify-between gap-4 px-5 py-4 sm:flex-row">
              <div className="text-center sm:text-left">
                <p className="text-sm font-extrabold text-[#06214D]">
                  UPI, QR Code &amp; Online Payments Accepted
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Pay securely via Razorpay Checkout after entering your shipping address &amp; ID card photo.
                </p>
                <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                  {['GPay', 'PhonePe', 'Paytm', 'BHIM UPI', 'QR Scan'].map((appName) => (
                    <span
                      key={appName}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-[#06214D]"
                    >
                      {appName}
                    </span>
                  ))}
                </div>
              </div>
              <Link
                to="/service-provider/kits"
                className="shrink-0 rounded-xl border border-[#0D47A1] bg-blue-50 px-4 py-2.5 text-xs font-extrabold text-[#0D47A1] transition hover:bg-blue-100"
              >
                Continue to Pay →
              </Link>
            </div>
          </div>

          {/* Trust Footnote Bar */}
          <div className="flex flex-col items-center justify-between gap-2 rounded-2xl border border-blue-100 bg-blue-50/70 px-4 py-3 text-xs text-slate-700 sm:flex-row">
            <p className="flex items-center gap-2 font-semibold">
              <ShieldCheck size={16} className="shrink-0 text-[#0D47A1]" />
              Once payment is successful, your order will be confirmed shortly.
            </p>
            <p className="font-bold text-[#06214D]">Thank you for being with NCC!</p>
          </div>
        </div>
      ),
    };
  }
  else if (!data.kit.received) next = { title: data.kit.status === 'Ordered' ? 'Your partner kit is being prepared' : 'Your partner kit is on the way', text: `${approved ? 'Your application is approved! Jobs will unlock automatically once NCC marks your kit as delivered.' : 'Your onboarding continues while your kit is delivered.'}${data.certified ? '' : ' Meanwhile, you can take your skill test.'}`, action: <><Link to="/service-provider/kits" className={buttonClass}><Package size={16} />Track partner kit</Link>{!data.certified && <Link to="/service-provider/skills-certifications" className={secondaryButtonClass}><Award size={15} />Take a skill test</Link>}</> };
  else if (approved) next = { title: 'Jobs are paused on your account', text: 'Please contact NCC support to open them again.' };
  else if (!data.certified) next = data.testPassed
    ? { title: 'Skill test passed. NCC is checking it', text: 'Your NCC certificate will be ready once our team approves your result.' }
    : { title: 'Kit received. Next: get certified', text: 'Pass the skill test for your category to earn your NCC certificate. Learn in the NCC Academy first if you like.', action: skillTest };
  else next = { title: 'Waiting for final approval', text: 'Your E-KYC, kit and certificate are done. NCC is completing the last checks. Jobs open as soon as you are approved.' };
  const attention = app && approved ? Object.values(app.documents).filter(d => d.status === 'Re-upload Required') : [];

  return <main className="min-h-screen bg-[#F5F7FB] text-slate-900">
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-7 sm:px-6 lg:py-10">
      <header className="flex items-start justify-between gap-4"><div><p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-[#0D47A1]">Nigam Care Partner</p><h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Hi{data?.provider?.name ? `, ${data.provider.name.split(' ')[0]}` : ''}</h1><p className="mt-1 text-sm text-slate-500">{approved && data?.provider?.humanId ? `Partner ID ${data.provider.humanId}` : app?.applicationId ? `Application ${app.applicationId}` : 'Your onboarding'}</p></div><button aria-label="Sign out" onClick={() => logout()} className={secondaryButtonClass}><LogOut size={15} /><span className="hidden sm:inline">Sign out</span></button></header>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>}
      {!data && !error && <p className="rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">Loading…</p>}
      {data && <>
        {progress.length > 0 && !rejected && <Tracker steps={progress} />}
        {next && (next.tone === 'kit-welcome' ? next.content : <section className={`rounded-2xl border p-5 shadow-sm sm:p-6 ${next.tone === 'red' ? 'border-red-200 bg-red-50/60' : ready ? 'border-emerald-200 bg-emerald-50/60' : 'border-blue-100 bg-gradient-to-br from-blue-50/90 to-white'}`}><span className="text-[10px] font-bold uppercase tracking-wider text-[#0D47A1]">{next.eyebrow || 'Your next step'}</span><h2 className="mt-2 text-xl font-bold tracking-tight">{next.title}</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">{next.text}</p>{next.extra}<div className="mt-4 flex flex-wrap gap-3">{next.action}<button className={secondaryButtonClass} onClick={refresh}><RefreshCw size={14} />Refresh</button></div></section>)}
        {attention.length > 0 && <div className="space-y-3"><h2 className="text-sm font-bold text-amber-800">Please upload again</h2>{attention.map(d => <DocumentCard key={d.key} doc={d} onUpload={async (key, body) => apply(await apiRequest(`/service-provider/application/documents/${key}`, { method: 'POST', auth: true, body }))} base="/service-provider/application/documents" />)}</div>}
        <section aria-label="Your app" className="grid gap-3 sm:grid-cols-2">
          <Tile to="/service-provider/ekyc" icon={ShieldCheck} title="E-KYC" text={ekyc === 'Verified' ? 'Your identity is verified.' : 'Identity, address and bank verification.'} badge={app && <StatusBadge tone={ekycTone[ekyc] || 'amber'}>{ekyc === 'Not started' || ekyc === 'In progress' ? `Pending · ${ekyc}` : ekyc}</StatusBadge>} />
          <Tile to="/service-provider/skills-certifications" icon={Award} title="Skill & Certification" text="Take skill tests and earn NCC certificates." badge={data.certified ? <StatusBadge tone="green">Certified</StatusBadge> : null} />
          <Tile to="/service-provider/academy" icon={BookOpen} title="NCC Academy" text="Training videos to prepare for your skill tests." />
          <Tile to="/service-provider/profile" icon={User} title="Profile" text="Your details, password and settings." />
          <Tile icon={Wrench} title="Jobs" text={ready ? 'Job offers and your jobs in progress.' : 'Opens after activation.'} locked={!ready} to="/service-provider/dashboard" />
          <Tile icon={Wallet} title="Earnings & payouts" text={ready ? 'What you have earned and your payouts.' : 'Opens after activation.'} locked={!ready} to="/service-provider/earnings" />
          <Tile icon={Boxes} title="Inventory & parts" text={ready ? 'Your spare parts and stock.' : 'Opens after activation.'} locked={!ready} to="/service-provider/inventory" />
          <Tile icon={Package} title="Partner kit" text={data.canBuyKits ? 'Order your kit and track delivery.' : 'Opens after your E-KYC is verified.'} locked={!data.canBuyKits} to="/service-provider/kits" />
        </section>
        {app && app.submittedAt && <div className="grid items-start gap-6 lg:grid-cols-2">
          <Panel title="E-KYC documents" description="Each one is checked on its own." icon={FileCheck2}><ul className="divide-y divide-slate-100">{Object.values(app.documents).filter(d => d.required || d.uploaded.length || d.status !== 'Not Submitted').map(d => <li key={d.key} className="flex items-center justify-between gap-3 py-2.5 first:pt-0"><span className="min-w-0 text-sm font-medium">{d.label}</span><DocStatus status={d.expired && d.status === 'Verified' ? 'Expired' : d.status} /></li>)}</ul></Panel>
          <Panel title="History" icon={History}><Timeline events={app.events} /></Panel>
        </div>}
        {rejected && <p className="flex items-center gap-2 text-sm text-red-700"><XCircle size={16} />{app.decisionReason}</p>}
        {app && !app.submittedAt && <p className="flex items-center gap-2 text-xs text-slate-500"><ClipboardCheck size={14} />Registered for: {app.requestedCategories.map(c => c.name).join(', ') || '—'}</p>}
      </>}
    </div>
  </main>;
}

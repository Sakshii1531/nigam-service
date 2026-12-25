import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, ChevronRight, FileText, Loader2, Lock, Paperclip, X } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import { useAppLogo } from '../../context/LogoContext';
import { goBack } from '../../lib/navigation';
import { Skeleton } from '../../components/common/Skeleton';
import ServiceProviderBottomNav from '../../components/ServiceProviderBottomNav';
import { Criteria, day, DocumentPreview, FREQUENCY, GrowthIcon, jobRange, money, Progress, RankEmblem, StatusChip } from '../../components/service-provider/growth/shared';

const TABS = [
  ['ranks', 'Career Ranks'],
  ['loyalty', 'Loyalty Journey'],
  ['benefits', 'My Benefits'],
  ['achievements', 'Achievements'],
  ['claims', 'Benefit Claims'],
];
const PRIMARY = 'w-full rounded-2xl bg-[#0B4FC4] py-3.5 text-sm font-bold text-white hover:bg-[#083D9A] disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2';
const CARD = 'rounded-3xl border border-slate-200 bg-white p-4 shadow-sm';
const INPUT = 'mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-[#0B4FC4] focus:ring-2 focus:ring-blue-100';

function List({ title, items }) {
  if (!items?.length) return null;
  return (
    <div>
      <h3 className="mb-2 text-sm font-black text-[#0A2257]">{title}</h3>
      <ul className="flex flex-col gap-2">
        {items.map((x) => (
          <li key={x} className="flex gap-2.5 text-sm text-slate-700">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={3} aria-hidden="true" /> {x}
          </li>
        ))}
      </ul>
    </div>
  );
}

function BenefitRow({ benefit, onOpen }) {
  return (
    <button type="button" onClick={() => onOpen(benefit.id)} className={`flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 text-left cursor-pointer hover:border-blue-300 ${['Locked', 'Expired'].includes(benefit.status) ? 'bg-slate-50' : ''}`}>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-700"><GrowthIcon name={benefit.icon} className="h-6 w-6" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-[#0A2257]">{benefit.name}</span>
        <span className="block text-xs text-slate-600">{benefit.valueText || FREQUENCY[benefit.frequency]}</span>
        {benefit.unlockHint && <span className="mt-0.5 block text-xs font-semibold text-sky-800">{benefit.unlockHint}</span>}
      </span>
      <StatusChip status={benefit.status} />
      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
    </button>
  );
}

// ─── Career ranks ─────────────────────────────────────────────────────────

function RanksTab({ data, onOpen }) {
  const { rank, profile } = data;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-4 rounded-3xl bg-linear-to-br from-[#061A44] to-[#0D3A8C] p-4 text-white">
        <RankEmblem abbr={rank.current.abbr} size={104} className="shrink-0" />
        <div className="min-w-0">
          <p className="text-lg font-black leading-tight">{rank.current.name}</p>
          <p className="mt-1 text-xs text-blue-100">{profile.jobs.toLocaleString('en-IN')} eligible completed jobs</p>
          <p className="mt-2 text-xs font-bold text-[#FFD966]">{rank.next ? `${rank.jobsToGo.toLocaleString('en-IN')} more to ${rank.next.abbr}` : 'You hold the highest rank'}</p>
        </div>
      </div>
      <ol className="flex flex-col gap-2.5" aria-label="Career ranks">
        {rank.list.map((r) => (
          <li key={r.key}>
            <button type="button" onClick={() => onOpen(r.key)} aria-current={r.state === 'current' ? 'step' : undefined} className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left cursor-pointer ${r.state === 'current' ? 'border-[#D9A520] bg-amber-50' : 'border-slate-200 bg-white hover:border-blue-300'}`}>
              <RankEmblem abbr={r.abbr} size={56} locked={r.state === 'locked'} className="shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-[#0A2257]">{r.name}</span>
                <span className="block text-xs text-slate-600">{jobRange(r)}</span>
                {r.state === 'locked' && r.jobsToGo > 0 && <span className="text-xs text-slate-600">{r.jobsToGo.toLocaleString('en-IN')} jobs to go</span>}
              </span>
              {r.state === 'current' && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">Current</span>}
              {r.state === 'completed' && <span className="flex items-center gap-1 text-xs font-bold text-emerald-700"><Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" /> Completed</span>}
              {r.state === 'locked' && <Lock className="h-4 w-4 text-slate-400" aria-label="Locked" />}
            </button>
          </li>
        ))}
      </ol>
      <p className="text-xs text-slate-600">Only eligible, successfully completed jobs count. Cancelled or disqualified jobs do not.</p>
    </div>
  );
}

function RankDetail({ data, rank, onBenefit, onAll }) {
  const [tab, setTab] = useState('Overview');
  const { next, jobsToGo, ratingNeeded, percent } = data.rank;
  const current = rank.state === 'current';
  const benefits = data.benefits.filter((b) => b.rankKeys.includes(rank.key));
  const message = current ? (next ? 'This is your current rank' : 'You are at the highest level in our Professional Service Network!') : rank.state === 'completed' ? 'You have completed this rank' : 'A future milestone in your career';
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-col items-center bg-linear-to-b from-[#061A44] to-[#0D3A8C] px-4 pb-10 text-center text-white">
        <RankEmblem abbr={rank.abbr} size={150} locked={rank.state === 'locked'} />
        <h2 className="mt-2 text-xl font-black text-white">{rank.name}</h2>
        <p className="mt-1 text-sm text-blue-100">{jobRange(rank)}</p>
        <p className={`mt-4 w-full max-w-md rounded-xl px-4 py-3 text-sm font-bold ${rank.state === 'locked' ? 'bg-slate-200 text-slate-800' : 'bg-linear-to-r from-[#E5B53A] to-[#FFDD75] text-[#0A2257]'}`}>{message}</p>
      </div>
      <div className="mx-auto -mt-6 flex w-full max-w-2xl flex-1 flex-col gap-4 px-4 pb-6">
        <div role="tablist" aria-label="Rank details" className="grid grid-cols-3 rounded-2xl border border-slate-200 bg-white shadow-sm">
          {['Overview', 'Benefits', 'Requirements'].map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`border-b-2 py-3 text-sm font-bold cursor-pointer ${tab === t ? 'border-[#0B4FC4] text-[#0B4FC4]' : 'border-transparent text-slate-600'}`}>{t}</button>
          ))}
        </div>
        {tab === 'Overview' && (
          <>
            {current && next && (
              <div className={`${CARD} flex flex-col gap-3`}>
                <div className="flex justify-between gap-2 text-sm font-bold text-[#0A2257]"><span>Next Rank: {next.abbr}</span><span>{next.minJobs.toLocaleString('en-IN')} Jobs</span></div>
                <Progress percent={percent} label="Progress to next rank" />
                <p className="text-sm text-slate-700">{jobsToGo.toLocaleString('en-IN')} more jobs required{ratingNeeded ? `, and a rating of ${ratingNeeded}` : ''}</p>
              </div>
            )}
            <div className={`${CARD} flex flex-col gap-4`}>
              <div>
                <h3 className="mb-1 text-sm font-black text-[#0A2257]">About This Rank</h3>
                <p className="text-sm leading-relaxed text-slate-700">{rank.description || 'Part of the NCC partner career path.'}</p>
              </div>
              <List title="Recognition" items={rank.perks} />
              <List title="Responsibilities" items={rank.responsibilities} />
            </div>
          </>
        )}
        {tab === 'Benefits' && (
          <div className="flex flex-col gap-2.5">
            {rank.state === 'locked' && <p className="text-xs text-slate-600">Benefits here depend on their own conditions. Reaching this rank does not guarantee them.</p>}
            {benefits.length ? benefits.map((b) => <BenefitRow key={b.id} benefit={b} onOpen={onBenefit} />) : <p className={`${CARD} text-sm text-slate-600`}>No active benefits start at this rank right now.</p>}
          </div>
        )}
        {tab === 'Requirements' && (
          <div className={`${CARD} flex flex-col gap-4`}>
            <List title="To reach this rank" items={[...new Set([`${rank.minJobs.toLocaleString('en-IN')} eligible completed jobs`, ...(rank.minRating ? [`A rating of ${rank.minRating} or above`] : []), ...rank.requirements])]} />
          </div>
        )}
        <button type="button" onClick={onAll} className={`${PRIMARY} mt-auto`}>View All Ranks</button>
      </div>
    </div>
  );
}

// ─── Loyalty ──────────────────────────────────────────────────────────────

function LoyaltyTab({ data, onBenefit }) {
  const { loyalty, history } = data;
  const past = history.filter((h) => h.kind === 'loyalty');
  const benefits = data.benefits.filter((b) => b.loyalty);
  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-3xl bg-linear-to-br from-[#061A44] to-[#0D3A8C] p-5 text-white">
        <p className="text-3xl font-black text-[#FFD966]">{loyalty.years} year{loyalty.years === 1 ? '' : 's'}</p>
        <p className="mt-1 text-sm font-bold">{loyalty.current?.title || 'Your journey has begun'}</p>
        <p className="mt-2 text-xs text-blue-100">Joined {day(loyalty.joinedAt)}</p>
        {loyalty.next && <p className="mt-3 border-t border-white/20 pt-3 text-sm">Next: <strong>{loyalty.next.title}</strong> in {loyalty.daysToGo.toLocaleString('en-IN')} days ({day(loyalty.nextDate)})</p>}
      </div>
      <ol className={`${CARD} flex flex-col`} aria-label="Loyalty milestones">
        {loyalty.list.map((m, i) => (
          <li key={m.key} className="relative flex gap-3 pb-5 last:pb-0">
            {i < loyalty.list.length - 1 && <span className={`absolute left-[19px] top-10 h-full w-0.5 ${m.reached ? 'bg-[#D9A520]' : 'bg-slate-200'}`} aria-hidden="true" />}
            <span className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-black ${m.reached ? 'bg-[#0A2257] text-[#FFD966] ring-2 ring-[#D9A520]' : 'bg-slate-200 text-slate-600'}`}>{m.years}</span>
            <span className="pt-0.5">
              <span className="block text-sm font-bold text-[#0A2257]">{m.title}</span>
              <span className="block text-xs text-slate-600">{m.reached ? 'Reached' : 'On'} {day(m.date)}</span>
              {m.description && <span className="mt-1 block text-xs text-slate-600">{m.description}</span>}
            </span>
          </li>
        ))}
      </ol>
      <p className="text-xs text-slate-600">Loyalty depends only on your time with NCC, not on your career rank.</p>
      {benefits.length > 0 && <h2 className="text-sm font-black text-[#0A2257]">Loyalty benefits</h2>}
      {benefits.map((b) => <BenefitRow key={b.id} benefit={b} onOpen={onBenefit} />)}
      {past.length > 0 && (
        <div className={CARD}>
          <h2 className="mb-2 text-sm font-black text-[#0A2257]">Loyalty history</h2>
          <ul className="flex flex-col gap-2 text-sm text-slate-700">{past.map((h) => <li key={h.id}>{h.title} · {h.detail}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

// ─── Benefits ─────────────────────────────────────────────────────────────

function BenefitsTab({ data, onOpen }) {
  const [view, setView] = useState('rank');
  const list = data.benefits.filter((b) => (view === 'loyalty' ? b.loyalty : !b.loyalty));
  const upcoming = data.loyalty.list.filter((m) => !m.reached).slice(0, 3);
  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" aria-label="Benefit type" className="grid grid-cols-2 rounded-2xl bg-slate-200 p-1">
        {[['rank', 'Rank Benefits'], ['loyalty', 'Loyalty Benefits']].map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => setView(key)} className={`rounded-xl py-2.5 text-sm font-bold cursor-pointer ${view === key ? 'bg-white text-[#0B4FC4] shadow-sm' : 'text-slate-700'}`}>{label}</button>
        ))}
      </div>
      <div className="flex items-center gap-3 rounded-3xl bg-linear-to-br from-[#061A44] to-[#0D3A8C] p-4 text-white">
        <RankEmblem abbr={data.rank.current.abbr} size={92} className="shrink-0" />
        <div>
          <p className="text-base font-black">{view === 'rank' ? `${data.rank.current.abbr} Benefits` : data.loyalty.current?.title || 'Loyalty Benefits'}</p>
          <p className="mt-1 text-xs text-blue-100">{view === 'rank' ? 'What your work with NCC can unlock' : `${data.loyalty.years} years with NCC`}</p>
        </div>
      </div>
      {list.map((b) => <BenefitRow key={b.id} benefit={b} onOpen={onOpen} />)}
      {!list.length && <p className={`${CARD} text-sm text-slate-600`}>No active {view} benefits right now. When NCC opens one, it will appear here.</p>}
      {view === 'loyalty' && upcoming.length > 0 && (
        <p className="rounded-2xl bg-blue-100 p-3 text-center text-xs font-semibold text-blue-900">Your next loyalty milestones: {upcoming.map((m) => `${m.years} years`).join(', ')}</p>
      )}
    </div>
  );
}

function FilePicker({ files, setFiles, label, max = 10 }) {
  return (
    <div>
      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-blue-300 bg-blue-50 p-4 text-sm font-bold text-blue-800 focus-within:ring-2 focus-within:ring-blue-300">
        <Paperclip className="h-4 w-4" aria-hidden="true" /> {label}
        <input type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" aria-label={label} onChange={(e) => { setFiles([...files, ...e.target.files].slice(0, max)); e.target.value = ''; }} />
      </label>
      <p className="mt-1 text-xs text-slate-600">JPG, PNG, WebP or PDF, up to 5 MB each. Only you and the NCC claims team can open them.</p>
      <ul className="mt-2 flex flex-col gap-1">
        {files.map((f, i) => (
          <li key={`${f.name}-${i}`} className="flex items-center gap-2 text-sm text-slate-700">
            <FileText className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0 flex-1 truncate">{f.name}</span>
            <button type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`} className="p-2 text-slate-500 cursor-pointer"><X className="h-4 w-4" /></button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BenefitDetail({ benefit, onApplied, onClaim }) {
  const [applying, setApplying] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [files, setFiles] = useState([]);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reimbursement = benefit.financial && benefit.claimType === 'reimbursement';
  const steps = ['Apply for the benefit', ...(benefit.requiredDocuments.length ? [`Upload: ${benefit.requiredDocuments.join(', ')}`] : []), 'NCC verification', 'Receive the benefit'];

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const body = new FormData();
    body.append('note', note);
    body.append('acceptTerms', String(accept));
    body.append('requestedAmount', reimbursement ? amount : '0');
    files.forEach((f) => body.append('documents', f));
    try {
      const claim = await apiRequest(`/service-provider/growth/benefits/${benefit.id}/claims`, { method: 'POST', auth: true, body, silentError: true });
      await onApplied(claim);
    } catch (err) {
      setError(err.message || 'Could not send your application.');
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-4">
      <div className={`${CARD} flex gap-4`}>
        <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-orange-50 text-orange-700"><GrowthIcon name={benefit.icon} className="h-12 w-12" /></span>
        <div className="min-w-0">
          <h2 className="text-base font-black text-[#0A2257]">{benefit.name}</h2>
          {benefit.valueText && <p className="text-xl font-black text-[#0A2257]">{benefit.valueText}</p>}
          <StatusChip status={benefit.status} className="mt-1" />
          {benefit.unlockHint && <p className="mt-1 text-xs font-semibold text-sky-800">{benefit.unlockHint}</p>}
        </div>
      </div>
      {benefit.description && <p className="text-sm leading-relaxed text-slate-700">{benefit.description}</p>}
      <dl className={`${CARD} grid grid-cols-2 gap-3 text-sm`}>
        <div><dt className="text-xs text-slate-600">How often</dt><dd className="font-bold text-[#0A2257]">{benefit.frequency === 'custom' ? `Every ${benefit.customDays} days` : FREQUENCY[benefit.frequency]}</dd></div>
        <div><dt className="text-xs text-slate-600">{benefit.endDate ? 'Available until' : 'Validity'}</dt><dd className="font-bold text-[#0A2257]">{benefit.endDate ? day(benefit.endDate) : 'Ongoing'}</dd></div>
      </dl>
      <section className={CARD}>
        <h3 className="mb-3 text-base font-black text-[#0A2257]">Eligibility Criteria</h3>
        <Criteria rules={benefit.rules} />
        {benefit.otherConditions && <p className="mt-3 text-sm text-slate-700">{benefit.otherConditions}</p>}
      </section>
      {benefit.claimRequired && (
        <section className={CARD}>
          <h3 className="mb-3 text-base font-black text-[#0A2257]">Claim Process</h3>
          <ol className="flex flex-col gap-3">
            {steps.map((s, i) => <li key={s} className="flex items-center gap-3 text-sm text-slate-700"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0B4FC4] text-xs font-black text-white">{i + 1}</span>{s}</li>)}
          </ol>
        </section>
      )}

      {applying ? (
        <form onSubmit={submit} className={`${CARD} flex flex-col gap-4`} aria-label="Claim form">
          {reimbursement && (
            <label className="text-sm font-bold text-[#0A2257]">Amount you are claiming
              <input type="number" inputMode="decimal" min="1" max={benefit.maxClaim} step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} className={INPUT} />
              <span className="text-xs font-normal text-slate-600">Up to {money(benefit.maxClaim)}. NCC may approve a lower amount.</span>
            </label>
          )}
          <FilePicker files={files} setFiles={setFiles} label={benefit.requiredDocuments.length ? 'Add documents' : 'Add documents (optional)'} />
          <label className="text-sm font-bold text-[#0A2257]">Note (optional)
            <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={INPUT} />
          </label>
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} className="mt-0.5 h-5 w-5 accent-[#0B4FC4]" /> I have read and accept the policy terms
          </label>
          {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm font-semibold text-rose-800">{error}</p>}
          <button type="submit" disabled={busy || !accept || files.length < benefit.requiredDocuments.length} className={PRIMARY}>{busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Submit claim</button>
        </form>
      ) : benefit.canApply ? (
        <button type="button" onClick={() => setApplying(true)} className={PRIMARY}>{benefit.status === 'Rejected' ? 'Apply Again' : 'Apply Now'}</button>
      ) : benefit.claimId ? (
        <button type="button" onClick={() => onClaim(benefit.claimId)} className={PRIMARY}>Track your claim</button>
      ) : null}

      <button type="button" aria-expanded={showTerms} onClick={() => setShowTerms(!showTerms)} className="py-1 text-sm font-bold text-blue-700 cursor-pointer">{showTerms ? 'Hide Policy Details' : 'View Policy Details'}</button>
      {showTerms && <p className={`${CARD} whitespace-pre-wrap text-sm leading-relaxed text-slate-700`}>{benefit.terms}</p>}
    </div>
  );
}

// ─── Achievements and claims ──────────────────────────────────────────────

function AchievementsTab({ history }) {
  const badges = history.filter((h) => ['jobs', 'award', 'recognition', 'certification'].includes(h.kind));
  const ICON = { rank: 'shield', jobs: 'medal', loyalty: 'award', benefit: 'gift', claim: 'certificate', payment: 'wallet', award: 'crown', certification: 'certificate', recognition: 'star', admin: 'safety' };
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-sm font-black text-[#0A2257]">Achievements &amp; certifications</h2>
      {badges.length ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {badges.map((b) => (
            <li key={b.id} className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-white p-4 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#0A2257] text-[#FFD966] ring-2 ring-[#D9A520]"><GrowthIcon name={ICON[b.kind]} className="h-6 w-6" /></span>
              <span className="text-xs font-bold text-[#0A2257]">{b.title}</span>
              {b.hallOfFame && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">Hall of Fame</span>}
            </li>
          ))}
        </ul>
      ) : <p className={`${CARD} text-sm text-slate-600`}>Your first achievement unlocks when you complete your first job.</p>}
      <h2 className="text-sm font-black text-[#0A2257]">Career &amp; benefit history</h2>
      {history.length ? (
        <ol className={`${CARD} flex flex-col gap-4`}>
          {history.map((h) => (
            <li key={h.id} className="flex gap-3">
              <GrowthIcon name={ICON[h.kind]} className="mt-0.5 h-4 w-4 shrink-0 text-[#0B4FC4]" />
              <span><span className="block text-sm font-bold text-[#0A2257]">{h.title}</span>{h.detail && <span className="block text-xs text-slate-600">{h.detail}</span>}<span className="text-xs text-slate-600">{day(h.at)}</span></span>
            </li>
          ))}
        </ol>
      ) : <p className={`${CARD} text-sm text-slate-600`}>Nothing here yet.</p>}
    </div>
  );
}

function ClaimsTab({ claims, onOpen }) {
  if (!claims) return <Skeleton className="h-28 w-full" />;
  if (!claims.length) return <p className={`${CARD} text-sm text-slate-600`}>You have not claimed a benefit yet. Open My Benefits to see what is available.</p>;
  return (
    <div className="flex flex-col gap-2.5">
      {claims.map((c) => (
        <button key={c.id} type="button" onClick={() => onOpen(c.id)} className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 text-left cursor-pointer">
          <GrowthIcon name={c.icon} className="h-6 w-6 shrink-0 text-orange-700" />
          <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-[#0A2257]">{c.name}</span><span className="text-xs text-slate-600">{c.humanId} · {day(c.createdAt)}</span></span>
          <StatusChip status={c.status} />
        </button>
      ))}
    </div>
  );
}

function ClaimDetail({ claim, onChanged }) {
  const [files, setFiles] = useState([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);

  const open = async (doc) => {
    setError('');
    try {
      setPreview(await apiRequest(`/service-provider/growth/claims/${claim.id}/documents/${doc.id}`, { auth: true, silentError: true }));
    } catch (err) {
      setError(err.message || 'Could not open the document.');
    }
  };
  const respond = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const body = new FormData();
    body.append('note', note);
    files.forEach((f) => body.append('documents', f));
    try {
      await apiRequest(`/service-provider/growth/claims/${claim.id}/respond`, { method: 'POST', auth: true, body, silentError: true });
      setFiles([]);
      setNote('');
      await onChanged();
    } catch (err) {
      setError(err.message || 'Could not send your reply.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-4">
      <div className={CARD}>
        <div className="flex items-start justify-between gap-3"><h2 className="text-base font-black text-[#0A2257]">{claim.name}</h2><StatusChip status={claim.status} /></div>
        <p className="mt-1 text-sm text-slate-600">Claim ID: <strong className="text-[#0A2257]">{claim.humanId}</strong></p>
        {claim.financial && <p className="mt-2 text-sm text-slate-700">Claimed {money(claim.requestedAmount)}{claim.approvedAmount > 0 ? ` · Approved ${money(claim.approvedAmount)}` : ''}</p>}
        {claim.payout && <p className="mt-2 text-sm text-emerald-800">{claim.financial ? `Paid by ${claim.payout.method}` : 'Provided'} on {day(claim.payout.at)}{claim.payout.reference ? ` · Ref ${claim.payout.reference}` : ''}</p>}
        {claim.rejectionReason && <p className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-900"><strong>Reason:</strong> {claim.rejectionReason}</p>}
      </div>
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm font-semibold text-rose-800">{error}</p>}
      {claim.status === 'Information Required' && (
        <form onSubmit={respond} className="flex flex-col gap-3 rounded-3xl border border-orange-200 bg-orange-50 p-4" aria-label="Reply to NCC">
          <p className="text-sm text-orange-950"><strong>NCC needs more information:</strong> {claim.infoRequest}</p>
          <FilePicker files={files} setFiles={setFiles} label="Add documents" max={Math.max(0, 10 - claim.documents.length)} />
          <label className="text-sm font-bold text-[#0A2257]">Your reply<textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={INPUT} /></label>
          <button type="submit" disabled={busy || (!note.trim() && !files.length)} className={PRIMARY}>{busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Send</button>
        </form>
      )}
      <section className={CARD}>
        <h3 className="mb-3 text-sm font-black text-[#0A2257]">Status</h3>
        <ol className="flex flex-col gap-4">
          {claim.timeline.map((t, i) => (
            <li key={`${t.status}-${t.at}`} className="flex gap-3">
              <span className={`mt-1 h-3 w-3 shrink-0 rounded-full ${i === claim.timeline.length - 1 ? 'bg-emerald-500' : 'bg-blue-300'}`} aria-hidden="true" />
              <span><span className="block text-sm font-bold text-[#0A2257]">{t.status}</span><span className="block text-sm text-slate-700">{t.message}</span><span className="text-xs text-slate-600">{t.by} · {new Date(t.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span></span>
            </li>
          ))}
        </ol>
      </section>
      {claim.documents.length > 0 && (
        <section className={CARD}>
          <h3 className="mb-2 text-sm font-black text-[#0A2257]">Your documents</h3>
          <ul>{claim.documents.map((d) => <li key={d.id}><button type="button" onClick={() => open(d)} className="flex w-full items-center gap-2 py-2 text-left text-sm font-semibold text-blue-700 cursor-pointer"><FileText className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="truncate">{d.name}</span></button></li>)}</ul>
        </section>
      )}
      {preview && <DocumentPreview document={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────

export default function Growth() {
  const navigate = useNavigate();
  const { logoUrl } = useAppLogo();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [claims, setClaims] = useState(null);
  const [claimsPage, setClaimsPage] = useState(1);
  const [claimsMeta, setClaimsMeta] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async (page = claimsPage) => {
    try {
      const [growth, listRes] = await Promise.all([
        apiRequest('/service-provider/growth', { auth: true }),
        apiRequest(`/service-provider/growth/claims?page=${page}&limit=25`, { auth: true, envelope: true }),
      ]);
      setData(growth);
      setClaims(Array.isArray(listRes) ? listRes : (listRes?.data || []));
      setClaimsMeta(listRes?.meta || null);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load Growth & Welfare.');
    }
  }, [claimsPage]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(claimsPage); }, [load, claimsPage]);

  const tab = TABS.some(([key]) => key === params.get('tab')) ? params.get('tab') : 'ranks';
  const rank = data?.rank.list.find((r) => r.key === params.get('rank'));
  const benefit = data?.benefits.find((b) => b.id === params.get('benefit'));
  const claim = claims?.find((c) => c.id === params.get('claim'));
  // Detail screens live in the address, so the phone's Back button closes them.
  const open = (kind, id) => { setParams({ tab, [kind]: id }); window.scrollTo(0, 0); };
  const detail = rank || benefit || claim;
  const title = rank ? 'Rank Details' : benefit ? 'Claim Benefit' : claim ? 'Claim Status' : tab === 'benefits' ? 'Benefits & Welfare' : 'Growth & Welfare';

  return (
    <div className="flex min-h-screen flex-col bg-[#F3F6FC] pb-24 text-left">
      <header className="sticky top-0 z-30 flex items-center gap-3 bg-[#061A44] px-4 py-3 text-white">
        <button type="button" onClick={() => (detail ? setParams({ tab }, { replace: true }) : goBack(navigate, '/service-provider/profile'))} aria-label="Back" className="rounded-full bg-white/10 p-2.5 cursor-pointer"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="flex-1 text-center text-base font-black text-white">{title}</h1>
        <img src={logoUrl} alt="NCC" className="h-10 w-10 object-contain" />
      </header>

      {!detail && (
        <nav aria-label="Growth & Welfare" className="sticky top-[64px] z-20 overflow-x-auto border-b border-slate-200 bg-white">
          <div role="tablist" className="mx-auto flex w-max min-w-full max-w-3xl px-2">
            {TABS.map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setParams({ tab: key }, { replace: true })} className={`whitespace-nowrap border-b-[3px] px-3 py-3 text-sm font-bold cursor-pointer ${tab === key ? 'border-[#FFD400] text-[#0A2257]' : 'border-transparent text-slate-600'}`}>{label}</button>
            ))}
          </div>
        </nav>
      )}

      {error && !data ? (
        <div className="p-6 text-center"><p className="text-sm text-slate-700">{error}</p><button type="button" onClick={load} className="mt-3 text-sm font-bold text-blue-700 cursor-pointer">Try again</button></div>
      ) : !data ? (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 p-4"><Skeleton className="h-32 w-full" /><Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" /></div>
      ) : rank ? (
        <RankDetail key={rank.key} data={data} rank={rank} onBenefit={(id) => open('benefit', id)} onAll={() => setParams({ tab: 'ranks' }, { replace: true })} />
      ) : benefit ? (
        <BenefitDetail key={benefit.id} benefit={benefit} onClaim={(id) => open('claim', id)} onApplied={async (c) => { await load(); setParams({ tab: 'claims', claim: c.id }, { replace: true }); window.scrollTo(0, 0); }} />
      ) : claim ? (
        <ClaimDetail key={claim.id} claim={claim} onChanged={load} />
      ) : (
        <main className="mx-auto w-full max-w-2xl p-4">
          {tab === 'ranks' && <RanksTab data={data} onOpen={(key) => open('rank', key)} />}
          {tab === 'loyalty' && <LoyaltyTab data={data} onBenefit={(id) => open('benefit', id)} />}
          {tab === 'benefits' && <BenefitsTab data={data} onOpen={(id) => open('benefit', id)} />}
          {tab === 'achievements' && <AchievementsTab history={data.history} />}
          {tab === 'claims' && (
            <>
              <ClaimsTab claims={claims} onOpen={(id) => open('claim', id)} />
              {claimsMeta && claimsMeta.totalPages > 1 && (
                <div className="mt-4 flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                  <span>Page {claimsMeta.page} of {claimsMeta.totalPages} ({claimsMeta.total} claims)</span>
                  <div className="flex gap-2">
                    <button type="button" disabled={claimsMeta.page <= 1} onClick={() => setClaimsPage((p) => Math.max(1, p - 1))} className="rounded border border-slate-200 px-2.5 py-1 font-semibold disabled:opacity-40 cursor-pointer">Previous</button>
                    <button type="button" disabled={claimsMeta.page >= claimsMeta.totalPages} onClick={() => setClaimsPage((p) => Math.min(claimsMeta.totalPages, p + 1))} className="rounded border border-slate-200 px-2.5 py-1 font-semibold disabled:opacity-40 cursor-pointer">Next</button>
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      )}
      <ServiceProviderBottomNav activeTab="profile" />
    </div>
  );
}

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, Check, ChevronRight, Lock } from 'lucide-react';
import { apiRequest } from '../../../lib/apiClient';
import { useAppLogo } from '../../../context/LogoContext';
import { Skeleton } from '../../common/Skeleton';
import { day, GrowthIcon, jobRange, Progress, RankPill } from './shared';

/** Partner Profile: rank, progress and loyalty at a glance, and the way in to Growth & Welfare. */
export default function ProfileGrowthCard() {
  const navigate = useNavigate();
  const { logoUrl } = useAppLogo();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    apiRequest('/service-provider/growth', { auth: true, silentError: true }).then(setData).catch(() => setFailed(true));
  }, []);

  const open = (tab) => navigate(`/service-provider/growth?tab=${tab}`);
  const { rank, loyalty, profile } = data || {};
  // The next few ranks above this one, highest first, as in the client's design.
  const at = rank ? rank.list.findIndex((r) => r.state === 'current') : -1;
  const timeline = rank ? rank.list.slice(Math.max(0, at), at + 4).reverse() : [];

  return (
    <section aria-label="NCC Partner Growth & Welfare" className="flex flex-col gap-3">
      <button type="button" onClick={() => open('ranks')} className="flex w-full items-center gap-3 rounded-3xl bg-linear-to-br from-[#061A44] to-[#0D3A8C] p-4 text-left text-white shadow-lg cursor-pointer">
        <img src={logoUrl} alt="NCC" className="h-16 w-16 shrink-0 object-contain" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-black leading-tight">NCC Partner Growth &amp; Welfare</span>
          <span className="mt-1 block text-xs text-blue-100">Your Career • Your Support • Your Future</span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-[#FFD400]" aria-hidden="true" />
      </button>

      {failed && <p className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600">We could not load your career progress. Please reopen this page.</p>}
      {!data && !failed && <div className="rounded-3xl border border-slate-200 bg-white p-4"><Skeleton className="h-40 w-full" /></div>}

      {data && rank.current && (
        <div className="flex flex-col gap-4 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <RankPill abbr={rank.current.abbr} />
            <span className="text-sm font-bold text-slate-700">{rank.current.name}</span>
          </div>

          <div>
            <div className="mb-2 flex items-baseline justify-between gap-2 text-sm">
              <span className="font-bold text-[#0A2257]">{rank.next ? `Next rank: ${rank.next.abbr}` : 'Highest rank reached'}</span>
              <span className="text-xs font-semibold text-slate-600">{profile.jobs.toLocaleString('en-IN')} eligible jobs</span>
            </div>
            <Progress percent={rank.percent} label="Progress to next rank" />
            {rank.next && (
              <p className="mt-2 text-xs text-slate-600">
                {rank.jobsToGo > 0 ? `${rank.jobsToGo.toLocaleString('en-IN')} more jobs required` : 'Jobs completed'}
                {rank.ratingNeeded ? ` · rating of ${rank.ratingNeeded} needed` : ''}
              </p>
            )}
          </div>

          <button type="button" onClick={() => open('loyalty')} className="flex items-center gap-3 rounded-2xl bg-amber-50 p-3 text-left cursor-pointer">
            <CalendarDays className="h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
            <span className="text-xs text-slate-700">
              <span className="block font-bold text-[#0A2257]">{loyalty.years} year{loyalty.years === 1 ? '' : 's'} with NCC</span>
              {loyalty.next ? `Next: ${loyalty.next.title} on ${day(loyalty.nextDate)}` : 'Highest loyalty milestone reached'}
            </span>
          </button>

          <div>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-black text-[#0A2257]">Career Rank Progress</h3>
              <button type="button" onClick={() => open('ranks')} className="text-xs font-bold text-blue-700 cursor-pointer">View all</button>
            </div>
            <ol className="flex flex-col">
              {timeline.map((r, i) => (
                <li key={r.key} className="relative flex items-center gap-3 pb-4 last:pb-0">
                  {i < timeline.length - 1 && <span className="absolute left-[9px] top-6 h-full w-0.5 bg-slate-200" aria-hidden="true" />}
                  <span className={`relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${r.state === 'current' ? 'bg-emerald-500 text-white' : 'border-2 border-slate-300 bg-white'}`}>
                    {r.state === 'current' && <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />}
                  </span>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100" style={{ color: r.color }}><GrowthIcon name={r.icon} className="h-5 w-5" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-bold text-[#0A2257]">{r.name} ({r.abbr})</span>
                    <span className="text-[11px] text-slate-600">{jobRange(r)}</span>
                  </span>
                  {r.state === 'current'
                    ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">Current</span>
                    : <Lock className="h-4 w-4 shrink-0 text-slate-400" aria-label="Locked" />}
                </li>
              ))}
            </ol>
          </div>

          <button type="button" onClick={() => open('ranks')} className="rounded-2xl bg-[#0B4FC4] py-3 text-sm font-bold text-white hover:bg-[#083D9A] cursor-pointer">View Career &amp; Benefits</button>
        </div>
      )}
    </section>
  );
}

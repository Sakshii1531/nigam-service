import {
  Award, BadgeCheck, Crown, Fuel, Gem, Gift, GraduationCap, HeartPulse, Medal, Package, PartyPopper,
  Shield, ShieldCheck, ShieldPlus, Star, Umbrella, Wallet, Wrench, X,
} from 'lucide-react';

// Shared by the partner app's Growth & Welfare screens and the admin page.

// eslint-disable-next-line react-refresh/only-export-components
export const ICONS = {
  gift: Gift, fuel: Fuel, package: Package, education: GraduationCap, health: ShieldPlus, medical: HeartPulse,
  umbrella: Umbrella, tool: Wrench, safety: ShieldCheck, party: PartyPopper, wallet: Wallet, award: Award,
  certificate: BadgeCheck, shield: Shield, star: Star, medal: Medal, crown: Crown, gem: Gem,
};

export function GrowthIcon({ name, ...props }) {
  const Icon = ICONS[name] || Gift;
  return <Icon aria-hidden="true" {...props} />;
}

// eslint-disable-next-line react-refresh/only-export-components
export const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
// eslint-disable-next-line react-refresh/only-export-components
export const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—');
// eslint-disable-next-line react-refresh/only-export-components
export const jobRange = (r) => `${r.minJobs.toLocaleString('en-IN')}${r.maxJobs == null ? '+' : ` – ${r.maxJobs.toLocaleString('en-IN')}`} Jobs`;
// eslint-disable-next-line react-refresh/only-export-components
export const FREQUENCY = { one_time: 'One time', monthly: 'Every month', quarterly: 'Every quarter', annual: 'Every year', custom: 'Custom' };

const STATUS_STYLE = {
  Locked: 'bg-slate-100 text-slate-600',
  'Not Eligible': 'bg-slate-100 text-slate-600',
  Upcoming: 'bg-sky-100 text-sky-800',
  Eligible: 'bg-emerald-100 text-emerald-800',
  Available: 'bg-emerald-100 text-emerald-800',
  Applied: 'bg-blue-100 text-blue-800',
  Submitted: 'bg-blue-100 text-blue-800',
  'Eligibility Check': 'bg-blue-100 text-blue-800',
  'Under Review': 'bg-amber-100 text-amber-900',
  'Information Required': 'bg-orange-100 text-orange-900',
  Approved: 'bg-emerald-100 text-emerald-800',
  'Finance Processing': 'bg-violet-100 text-violet-800',
  Disbursed: 'bg-emerald-600 text-white',
  'Paid/Fulfilled': 'bg-emerald-600 text-white',
  Rejected: 'bg-rose-100 text-rose-800',
  Expired: 'bg-slate-200 text-slate-600',
  Closed: 'bg-slate-200 text-slate-700',
  Draft: 'bg-slate-100 text-slate-700',
  Active: 'bg-emerald-100 text-emerald-800',
  Paused: 'bg-amber-100 text-amber-900',
};

export function StatusChip({ status, className = '' }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${STATUS_STYLE[status] || 'bg-slate-100 text-slate-700'} ${className}`}>{status}</span>;
}

// One side of the laurel wreath: leaf centres and angles, mirrored for the other.
const LEAVES = [[20, 92, -50], [12, 79, -25], [9, 64, -5], [11, 49, 15], [17, 35, 35]];

/** The rank emblem from the client's design: crown, navy shield and gold laurel. */
export function RankEmblem({ abbr, size = 120, locked = false, className = '' }) {
  const long = abbr.length > 4;
  const gold = locked ? '#94A3B8' : '#D9A520';
  const goldLight = locked ? '#CBD5E1' : '#FFD966';
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={`${abbr} rank emblem${locked ? ', locked' : ''}`} className={className}>
      {[false, true].map((flip) => (
        <g key={String(flip)} transform={flip ? 'translate(120 0) scale(-1 1)' : undefined}>
          <path d="M34 106 C10 96 2 66 17 32" fill="none" stroke={gold} strokeWidth="1.6" />
          {LEAVES.map(([x, y, angle], i) => (
            <g key={angle} transform={`translate(${x} ${y}) rotate(${angle})`}>
              <ellipse rx="3.6" ry="8" fill={i % 2 ? goldLight : gold} transform="translate(-4 0) rotate(-28)" />
              <ellipse rx="3.2" ry="7" fill={i % 2 ? gold : goldLight} transform="translate(6 -2) rotate(32)" />
            </g>
          ))}
        </g>
      ))}
      <path d="M46 21 L43 7 L52 14 L60 4 L68 14 L77 7 L74 21 Z" fill={goldLight} stroke={gold} strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M60 24 L94 34 V62 C94 84 80 98 60 108 C40 98 26 84 26 62 V34 Z" fill={locked ? '#475569' : '#0A2257'} stroke={gold} strokeWidth="4" strokeLinejoin="round" />
      <path d="M60 31 L87 39 V62 C87 80 76 91 60 100 C44 91 33 80 33 62 V39 Z" fill="none" stroke={goldLight} strokeWidth="1" opacity="0.6" />
      {long ? (
        <text textAnchor="middle" fill={goldLight} fontWeight="900" fontSize="15">
          {abbr.split(' ').map((word, i, all) => <tspan key={word} x="60" y={68 + (i - (all.length - 1) / 2) * 17}>{word}</tspan>)}
        </text>
      ) : (
        <text x="60" y="71" textAnchor="middle" fill={goldLight} fontWeight="900" fontSize={abbr.length > 3 ? 18 : 23}>{abbr}</text>
      )}
    </svg>
  );
}

export function RankPill({ abbr }) {
  return <span className="inline-flex items-center rounded-full border-2 border-[#D9A520] bg-[#0A2257] px-3 py-0.5 text-xs font-black tracking-wide text-[#FFD966]">{abbr}</span>;
}

export function Progress({ percent, label }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="h-2.5 overflow-hidden rounded-full bg-slate-200">
      <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${percent}%` }} />
    </div>
  );
}

/** Eligibility conditions, with their AND / OR spelled out. */
export function Criteria({ rules }) {
  const line = (c, key) => (
    <li key={key} className="flex items-start gap-2.5 text-sm text-slate-700">
      <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-black ${c.met ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-500'}`}>{c.met ? '✓' : '–'}</span>
      <span>{c.label}<span className="sr-only">{c.met ? ' (met)' : ' (not met yet)'}</span></span>
    </li>
  );
  return (
    <div className="flex flex-col gap-2">
      <ul>{line(rules.active, 'active')}</ul>
      {rules.groups.map((g, i) => (
        <div key={i} className="flex flex-col gap-2">
          {i > 0 && rules.logic === 'OR' && <p className="text-xs font-bold text-slate-500">Or</p>}
          <div className={g.logic === 'OR' && g.conditions.length > 1 ? 'rounded-xl border border-slate-200 p-3' : ''}>
            {g.logic === 'OR' && g.conditions.length > 1 && <p className="mb-2 text-xs font-bold text-slate-500">Any one of these</p>}
            <ul className="flex flex-col gap-2">{g.conditions.map((c, j) => line(c, j))}</ul>
          </div>
        </div>
      ))}
    </div>
  );
}

/** A private document, opened from its one-minute link. */
export function DocumentPreview({ document: doc, onClose }) {
  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-black/80 p-3" role="dialog" aria-modal="true" aria-label={doc.name}>
      <div className="flex items-center justify-between gap-3 pb-3 text-white"><span className="truncate text-sm font-bold">{doc.name}</span><button type="button" autoFocus onClick={onClose} aria-label="Close document" className="rounded-full bg-white/15 p-2 cursor-pointer"><X className="h-5 w-5" /></button></div>
      {doc.contentType === 'application/pdf'
        ? <iframe src={doc.url} title={doc.name} className="w-full flex-1 rounded-xl bg-white" />
        : <div className="flex min-h-0 flex-1 items-center justify-center"><img src={doc.url} alt={doc.name} className="max-h-full max-w-full rounded-xl object-contain" /></div>}
    </div>
  );
}

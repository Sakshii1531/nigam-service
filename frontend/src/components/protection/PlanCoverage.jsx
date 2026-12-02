import { Check, ChevronDown, X } from 'lucide-react';

// What a NCC Shield / AMC plan gives, as shown on the plan card, the review
// step and My Plans. Works with a live plan or the snapshot a purchase keeps.

export const AGE_BANDS = { under2: 'Less than 2 years', from2to5: '2 to 5 years', over5: 'More than 5 years' };
export const CONDITIONS = ['Working well', 'Needs minor repair', 'Not working'];

const count = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;

/** The headline entitlements: visits, gas/jet services, filters, parts, labour. */
export function planHighlights(plan, amc) {
  if (!plan) return [];
  if (!amc) {
    return [
      plan.claimsTotal ? `${count(plan.claimsTotal, 'repair claim')} during cover` : null,
      plan.cashlessRepair ? 'Cashless repairs at your doorstep' : null,
      plan.genuineParts ? 'Genuine spare parts only' : null,
      plan.pickupDrop ? 'Free pickup and drop where needed' : null,
    ].filter(Boolean);
  }
  return [
    plan.preventiveServices != null ? `${count(plan.preventiveServices, 'preventive service')}` : null,
    plan.gasServices ? `${count(plan.gasServices, 'gas / jet service')}` : null,
    plan.filterChanges ? `${count(plan.filterChanges, 'pre-filter replacement')} with service` : null,
    plan.breakdownVisits === 0 ? null : plan.breakdownVisits != null ? `Up to ${count(plan.breakdownVisits, 'breakdown visit')}` : 'Breakdown repair visits as needed',
    plan.labourCovered === false ? 'Labour charged separately' : 'Labour charges covered',
    plan.partsCovered ? 'Eligible spare parts covered' : 'Spare parts charged separately',
  ].filter(Boolean);
}

function Section({ title, items, tone, children }) {
  if (!items?.length && !children) return null;
  return (
    <details className="group rounded-xl border border-slate-200 bg-white">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-bold text-slate-800">
        {title}<ChevronDown size={16} className="shrink-0 text-slate-500 transition group-open:rotate-180" />
      </summary>
      <div className="border-t border-slate-100 px-3 py-3">
        {children || (
          <ul className="space-y-2">
            {items.map((item, i) => (
              <li key={i} className="flex gap-2 text-sm leading-5 text-slate-600">
                {tone === 'no' ? <X size={16} className="mt-0.5 shrink-0 text-red-500" /> : <Check size={16} className="mt-0.5 shrink-0 text-emerald-600" />}{item}
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}

/** Expandable What's Covered / What's Not Covered / Terms. */
export function CoverageSections({ plan }) {
  if (!plan) return null;
  const hasAny = plan.covered?.length || plan.notCovered?.length || plan.terms;
  if (!hasAny) return null;
  return (
    <div className="mt-3 space-y-2">
      <Section title="What's covered" items={plan.covered} />
      <Section title="What's not covered" items={plan.notCovered} tone="no" />
      {plan.terms && <Section title="Terms & conditions"><p className="whitespace-pre-line text-xs leading-5 text-slate-600">{plan.terms}</p></Section>}
    </div>
  );
}

export function HighlightList({ plan, amc }) {
  const items = [...planHighlights(plan, amc), ...((amc ? plan?.benefits : plan?.features) || [])];
  if (!items.length) return null;
  return (
    <ul className="space-y-2">
      {items.map((b, i) => <li key={i} className="flex gap-2 text-sm leading-5 text-slate-600"><Check size={17} className="mt-0.5 shrink-0 text-emerald-600" />{b}</li>)}
    </ul>
  );
}

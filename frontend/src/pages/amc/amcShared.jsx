// Shared bits of the AMC screens (customer). AMC is its own section, separate
// from NCC Shield: its own pages, API (/amc) and "My AMC".
import { Check, X } from 'lucide-react';

export const money = (n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(n) || 0);
export const dateOf = (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const AGE = [['under2', 'Less than 2 years'], ['from2to5', '2 to 5 years'], ['over5', 'More than 5 years']];
export const priceFor = (plan, age) => (age && plan?.agePrices?.[age] != null ? plan.agePrices[age] : plan?.price);
export const card = 'rounded-3xl border border-slate-200 bg-white p-5 shadow-sm';
export const yellowBtn = 'min-h-12 w-full rounded-2xl bg-[#FFC400] px-5 text-sm font-extrabold text-[#102e59] shadow-sm transition hover:bg-[#ffcf33] disabled:opacity-50';
export const blueBtn = 'min-h-12 w-full rounded-2xl bg-[#102e59] px-5 text-sm font-extrabold text-white transition hover:bg-[#1b3f78] disabled:opacity-50';

const TONE = {
  Active: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  'Expiring Soon': 'bg-amber-50 text-amber-800 ring-amber-200',
  Expired: 'bg-rose-50 text-rose-700 ring-rose-200',
  'Visits used': 'bg-slate-100 text-slate-700 ring-slate-200',
  'Book first visit': 'bg-amber-50 text-amber-800 ring-amber-200',
  'First visit booked': 'bg-blue-50 text-blue-800 ring-blue-200',
  'Payment pending': 'bg-slate-100 text-slate-600 ring-slate-200',
  'Not accepted': 'bg-red-50 text-red-700 ring-red-200',
};
export function StageChip({ stage }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${TONE[stage] || 'bg-slate-100 text-slate-600 ring-slate-200'}`}>{stage}</span>;
}

/** One row of a plan's inclusions, as a tick or a cross. */
export function Inclusion({ yes, children }) {
  return <li className="flex items-start gap-2 text-[13px] leading-5 text-slate-700">{yes ? <Check size={16} className="mt-0.5 shrink-0 text-emerald-600" /> : <X size={16} className="mt-0.5 shrink-0 text-slate-300" />}<span className={yes ? '' : 'text-slate-400'}>{children}</span></li>;
}
export function inclusions(p) {
  const n = (v, one, many) => (v == null ? null : v === 0 ? null : `${v} ${v === 1 ? one : many}`);
  return [
    [p.preventiveServices > 0 || p.visitsTotal > 0, n(p.preventiveServices ?? p.visitsTotal, 'preventive service', 'preventive services') || 'Preventive service'],
    [p.gasServices > 0, p.gasServices > 0 ? n(p.gasServices, 'gas / jet service', 'gas / jet services') : 'Gas / jet service'],
    ...(p.filterChanges > 0 ? [[true, n(p.filterChanges, 'filter change', 'filter changes')]] : []),
    [p.breakdownVisits !== 0, p.breakdownVisits == null ? 'Breakdown visits as needed' : p.breakdownVisits > 0 ? n(p.breakdownVisits, 'breakdown visit', 'breakdown visits') : 'Breakdown visits'],
    [p.labourCovered !== false, 'Labour charges'],
    [Boolean(p.partsCovered), 'Spare parts'],
  ];
}

/** Where an AMC is: paid → first visit → active. */
export function Progress({ stage }) {
  const at = stage === 'Payment pending' ? 0 : ['Book first visit', 'First visit booked'].includes(stage) ? 1 : 2;
  const steps = ['Paid', 'First visit & check', 'AMC active'];
  return <ol className="grid grid-cols-3 gap-2" aria-label="AMC progress">{steps.map((s, i) => <li key={s} className={`border-t-4 pt-2 text-[11px] font-bold ${i < at || (i === at && ['Active', 'Expiring Soon'].includes(stage)) ? 'border-emerald-500 text-emerald-700' : i === at ? 'border-[#FFC400] text-[#102e59]' : 'border-slate-200 text-slate-400'}`}>{s}</li>)}</ol>;
}

/** Opens the booking flow for a visit under this AMC (the first visit, or a later service). */
export function bookFirstVisit(navigate, order) {
  const search = new URLSearchParams({ planKind: 'amc', planId: order.id, brand: order.brand || '' });
  if (order.appliance) search.set('appliance', order.appliance);
  sessionStorage.removeItem('ncc_last_booking_flow');
  navigate(`/book/${encodeURIComponent(order.applianceCategory)}?${search}`, { state: { appliance: order.appliance ? { id: order.appliance, category: order.applianceCategory, brand: order.brand } : undefined, issueDescription: order.stage === 'Active' ? undefined : 'AMC first visit: appliance check and first service' } });
}


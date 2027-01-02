import { useCallback, useEffect, useState } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { apiRequest } from '../../../lib/apiClient';
import { formatINR } from '../../../lib/catalogueAdminApi';
import { Modal, Field, inputClass, ErrorNote, PrimaryButton, SecondaryButton, StatusPill, Toggle } from '../catalogue/ui';

// AMC plans (membership merged in, docs/master-catalogue Phase 12). Age limit,
// invoice and serial-photo settings are no longer asked here: the technician
// checks the appliance on the first visit (modules/amc). What a
// customer sees on the AMC page — which appliances, "from" prices, plan cards,
// benefits — is exactly this list.

const BLANK = {
  maxApplianceAgeMonths: '',
  requiresInvoice: false,
  name: '',
  tier: '',
  planType: 'single',
  activationMode: 'first_visit_check',
  serviceType: '',
  applianceCategory: '',
  price: '',
  visitsTotal: '',
  durationMonths: 12,
  frequencyMonths: '',
  leadTimeDays: 7,
  partnerPayoutPerVisit: '',
  comboItems: [],
  availablePinCodes: '',
  carryForwardPolicy: 'expire',
  graceDays: 0,
  description: '',
  benefits: '',
  preventiveServices: '',
  gasServices: '',
  filterChanges: '',
  breakdownVisits: '',
  labourCovered: true,
  partsCovered: false,
  under2: '',
  from2to5: '',
  over5: '',
  maxUnits: 5,
  requiresSerialPhoto: false,
  covered: '',
  notCovered: '',
  terms: '',
  displayOrder: 0,
  isPopular: false,
  isActive: true,
};

const toForm = (plan) => ({
  ...BLANK,
  ...plan,
  planType: plan.planType || 'single',
  activationMode: plan.activationMode || 'first_visit_check',
  serviceType: plan.serviceType || '',
  applianceCategory: plan.applianceCategory || '',
  frequencyMonths: plan.frequencyMonths ?? '',
  leadTimeDays: plan.leadTimeDays ?? 7,
  partnerPayoutPerVisit: plan.partnerPayoutPerVisit ?? '',
  comboItems: Array.isArray(plan.comboItems)
    ? plan.comboItems.map((ci) => ({
        categoryKey: ci.categoryKey || '',
        label: ci.label || '',
        visitsTotal: ci.visitsTotal ?? 1,
        frequencyMonths: ci.frequencyMonths ?? '',
        partnerPayoutPerVisit: ci.partnerPayoutPerVisit ?? '',
      }))
    : [],
  availablePinCodes: Array.isArray(plan.availablePinCodes) ? plan.availablePinCodes.join(', ') : '',
  carryForwardPolicy: plan.carryForwardPolicy || 'expire',
  graceDays: plan.graceDays ?? 0,
  benefits: (plan.benefits || []).join('\n'),
  preventiveServices: plan.preventiveServices ?? '',
  gasServices: plan.gasServices ?? '',
  filterChanges: plan.filterChanges ?? '',
  breakdownVisits: plan.breakdownVisits ?? '',
  under2: plan.agePrices?.under2 ?? '',
  from2to5: plan.agePrices?.from2to5 ?? '',
  over5: plan.agePrices?.over5 ?? '',
  covered: (plan.covered || []).join('\n'),
  notCovered: (plan.notCovered || []).join('\n'),
  terms: plan.terms || '',
});

const lines = (text) => text.split('\n').map((b) => b.trim()).filter(Boolean);
const optional = (v) => (v === '' || v == null ? null : Number(v));
const parsePins = (text) =>
  String(text || '')
    .split(/[\s,;]+/)
    .map((p) => p.trim())
    .filter(Boolean);

const toBody = (form) => {
  const comboItems =
    form.planType === 'combo'
      ? (form.comboItems || [])
          .filter((ci) => ci.categoryKey)
          .map((ci) => ({
            categoryKey: ci.categoryKey,
            label: (ci.label || '').trim(),
            visitsTotal: Number(ci.visitsTotal) || 1,
            frequencyMonths: optional(ci.frequencyMonths),
            partnerPayoutPerVisit: optional(ci.partnerPayoutPerVisit),
          }))
      : [];
  const computedComboVisits = comboItems.reduce((sum, ci) => sum + ci.visitsTotal, 0);
  return {
    maxApplianceAgeMonths: form.maxApplianceAgeMonths === '' || form.maxApplianceAgeMonths == null ? null : Number(form.maxApplianceAgeMonths),
    requiresInvoice: Boolean(form.requiresInvoice),
    name: form.name.trim(),
    tier: form.tier.trim(),
    planType: form.planType || 'single',
    activationMode: form.activationMode || 'first_visit_check',
    serviceType: (form.serviceType || '').trim(),
    applianceCategory: form.planType === 'combo' ? null : (form.applianceCategory || null),
    price: Number(form.price),
    visitsTotal: form.planType === 'combo' ? computedComboVisits : Number(form.visitsTotal),
    durationMonths: Number(form.durationMonths) || 12,
    frequencyMonths: optional(form.frequencyMonths),
    leadTimeDays: Number(form.leadTimeDays ?? 7),
    partnerPayoutPerVisit: optional(form.partnerPayoutPerVisit),
    comboItems,
    availablePinCodes: parsePins(form.availablePinCodes),
    carryForwardPolicy: form.carryForwardPolicy || 'expire',
    graceDays: Number(form.graceDays || 0),
    description: form.description.trim(),
    benefits: lines(form.benefits),
    preventiveServices: optional(form.preventiveServices),
    gasServices: optional(form.gasServices),
    filterChanges: optional(form.filterChanges),
    breakdownVisits: optional(form.breakdownVisits),
    labourCovered: Boolean(form.labourCovered),
    partsCovered: Boolean(form.partsCovered),
    agePrices: { under2: optional(form.under2), from2to5: optional(form.from2to5), over5: optional(form.over5) },
    maxUnits: Number(form.maxUnits) || 5,
    requiresSerialPhoto: Boolean(form.requiresSerialPhoto),
    covered: lines(form.covered),
    notCovered: lines(form.notCovered),
    terms: form.terms.trim(),
    displayOrder: Number(form.displayOrder) || 0,
    isPopular: Boolean(form.isPopular),
    isActive: Boolean(form.isActive),
  };
};

function PlanEditor({ plan, categories, onClose, onSaved }) {
  const [form, setForm] = useState(() => (plan ? toForm(plan) : BLANK));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const body = toBody(form);
      const saved = plan
        ? await apiRequest(`/super-admin/plans/amc/${plan.id}`, { method: 'PUT', auth: true, body })
        : await apiRequest('/super-admin/plans/amc', { method: 'POST', auth: true, body });
      onSaved(saved);
    } catch (err) {
      setError(err.message || 'Could not save the plan.');
      setSaving(false);
    }
  };

  return (
    <Modal title={plan ? 'Edit AMC plan' : 'New AMC plan'} subtitle={plan?.subscribers ? `${plan.subscribers} customer(s) bought this plan — they keep what they bought` : undefined} onClose={onClose} width="max-w-2xl">
      <form onSubmit={save} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Plan name" className="col-span-2">
            <input required minLength={2} value={form.name} onChange={set('name')} className={inputClass} placeholder="e.g. AC Gold AMC" />
          </Field>
          <Field label="Plan type">
            <select value={form.planType} onChange={set('planType')} className={inputClass}>
              <option value="single">Single product package</option>
              <option value="multi_visit">Multiple visit package</option>
              <option value="combo">Combo package (multi-appliance)</option>
            </select>
          </Field>
          <Field label="Activation mode" hint="Instant activates right after payment; First-visit waits for technician check.">
            <select value={form.activationMode} onChange={set('activationMode')} className={inputClass}>
              <option value="instant">Instant after payment</option>
              <option value="first_visit_check">After first-visit check</option>
            </select>
          </Field>
          {form.planType !== 'combo' && (
            <Field label="Appliance" hint="Leave on 'Any appliance' for a plan that covers every appliance.">
              <select value={form.applianceCategory} onChange={set('applianceCategory')} className={inputClass}>
                <option value="">Any appliance</option>
                {categories.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Service type" hint="e.g. Preventive Servicing, Filter Replacement">
            <input value={form.serviceType} onChange={set('serviceType')} className={inputClass} placeholder="Preventive Servicing" />
          </Field>
          <Field label="Tier label" hint="Customers compare plans side by side by tier, e.g. Silver (basic) and Gold (comprehensive, with parts).">
            <input value={form.tier} onChange={set('tier')} className={inputClass} placeholder="Gold" />
          </Field>
          <Field label="Base price per unit (₹)" hint="Including GST.">
            <input required type="number" min="0" step="1" value={form.price} onChange={set('price')} className={inputClass} />
          </Field>
          {form.planType !== 'combo' && (
            <Field label="Total covered visits per unit" hint="Used up as services are booked.">
              <input required type="number" min="0" max="52" step="1" value={form.visitsTotal} onChange={set('visitsTotal')} className={inputClass} />
            </Field>
          )}
          <Field label="Validity (months)">
            <input required type="number" min="1" max="60" step="1" value={form.durationMonths} onChange={set('durationMonths')} className={inputClass} />
          </Field>
          {form.planType !== 'combo' && (
            <Field label="Service frequency (months)" hint="Auto-schedule gap, e.g. 3 or 4 months.">
              <input type="number" min="1" max="60" step="1" value={form.frequencyMonths} onChange={set('frequencyMonths')} className={inputClass} placeholder="e.g. 4" />
            </Field>
          )}
          <Field label="Ticket lead time (days)" hint="Days before due date to generate ticket.">
            <input type="number" min="0" max="60" step="1" value={form.leadTimeDays} onChange={set('leadTimeDays')} className={inputClass} />
          </Field>
          {form.planType !== 'combo' && (
            <Field label="Partner payout per visit (₹)" hint="Fixed rate paid to technician per approved visit.">
              <input type="number" min="0" step="1" value={form.partnerPayoutPerVisit} onChange={set('partnerPayoutPerVisit')} className={inputClass} placeholder="e.g. 200" />
            </Field>
          )}
          {form.planType !== 'combo' && (() => {
            const perVisit = Number(form.partnerPayoutPerVisit) || 0;
            const totalVisits = Number(form.visitsTotal) || 0;
            const totalPayout = perVisit * totalVisits;
            const basePrice = Number(form.price) || 0;
            if (perVisit <= 0 || totalVisits <= 0) return null;
            const isLoss = totalPayout > basePrice;
            return (
              <div className={`col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${isLoss ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
                <span>Total partner payout: <strong>{totalVisits} visit{totalVisits === 1 ? '' : 's'} × {formatINR(perVisit)} = {formatINR(totalPayout)}</strong></span>
                {isLoss ? (
                  <span className="font-bold text-amber-800">
                    Warning: Payout ({formatINR(totalPayout)}) exceeds base price ({formatINR(basePrice)})
                  </span>
                ) : (
                  <span className="font-semibold text-emerald-700">
                    Gross margin: {formatINR(basePrice - totalPayout)}
                  </span>
                )}
              </div>
            );
          })()}
          <Field label="Expiry / unused visits policy">
            <select value={form.carryForwardPolicy} onChange={set('carryForwardPolicy')} className={inputClass}>
              <option value="expire">Expire unused visits</option>
              <option value="carry_forward_once">Carry forward once</option>
              <option value="grace_30_days">30-day grace window</option>
            </select>
          </Field>
          <Field label="Grace days" hint="Extra days after expiry (if policy allows).">
            <input type="number" min="0" max="90" step="1" value={form.graceDays} onChange={set('graceDays')} className={inputClass} />
          </Field>
          <Field label="Display order" hint="Lower shows first.">
            <input type="number" step="1" value={form.displayOrder} onChange={set('displayOrder')} className={inputClass} />
          </Field>
          <Field label="Available PIN codes (optional)" className="col-span-2" hint="Comma-separated 6-digit PIN codes (e.g. 273001, 273004). Leave blank for ALL India.">
            <textarea rows={2} value={form.availablePinCodes} onChange={set('availablePinCodes')} className={inputClass} placeholder="Leave blank for all PIN codes, or e.g. 273001, 273004, 273005" />
          </Field>
          {form.planType === 'combo' && (
            <div className="col-span-2 rounded-xl border border-blue-200 bg-blue-50/50 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-extrabold text-[#0D47A1]">Combo appliances (separate schedule &amp; ticket per appliance)</p>
                <SecondaryButton
                  type="button"
                  onClick={() => setForm((f) => ({
                    ...f,
                    comboItems: [...(f.comboItems || []), { categoryKey: categories[0]?.key || '', label: '', visitsTotal: 1, frequencyMonths: '', partnerPayoutPerVisit: '' }],
                  }))}
                >
                  <Plus size={12} /> Add appliance
                </SecondaryButton>
              </div>
              {(form.comboItems || []).length === 0 && (
                <p className="text-[11px] text-slate-500">No appliances added yet. Click &ldquo;Add appliance&rdquo; (e.g. AC 1, Chimney 1, RO 1).</p>
              )}
              {(form.comboItems || []).map((ci, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-end bg-white p-2.5 rounded-lg border border-blue-100">
                  <div className="col-span-4">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Appliance</label>
                    <select
                      value={ci.categoryKey}
                      onChange={(e) => setForm((f) => ({ ...f, comboItems: f.comboItems.map((x, i) => (i === idx ? { ...x, categoryKey: e.target.value } : x)) }))}
                      className={inputClass}
                    >
                      <option value="">Select…</option>
                      {categories.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Visits</label>
                    <input
                      type="number" min="1" max="52"
                      value={ci.visitsTotal}
                      onChange={(e) => setForm((f) => ({ ...f, comboItems: f.comboItems.map((x, i) => (i === idx ? { ...x, visitsTotal: e.target.value } : x)) }))}
                      className={inputClass}
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Every (mo)</label>
                    <input
                      type="number" min="1" max="60" placeholder="Auto"
                      value={ci.frequencyMonths}
                      onChange={(e) => setForm((f) => ({ ...f, comboItems: f.comboItems.map((x, i) => (i === idx ? { ...x, frequencyMonths: e.target.value } : x)) }))}
                      className={inputClass}
                    />
                  </div>
                  <div className="col-span-3">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Payout ₹/visit</label>
                    <input
                      type="number" min="0" placeholder="Default"
                      value={ci.partnerPayoutPerVisit}
                      onChange={(e) => setForm((f) => ({ ...f, comboItems: f.comboItems.map((x, i) => (i === idx ? { ...x, partnerPayoutPerVisit: e.target.value } : x)) }))}
                      className={inputClass}
                    />
                  </div>
                  <div className="col-span-1 text-right">
                    <button
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, comboItems: f.comboItems.filter((_, i) => i !== idx) }))}
                      className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                      aria-label="Remove appliance"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
              {(form.comboItems || []).length > 0 && (() => {
                const totalComboVisits = form.comboItems.reduce((s, ci) => s + (Number(ci.visitsTotal) || 0), 0);
                const totalComboPayout = form.comboItems.reduce((s, ci) => s + (Number(ci.visitsTotal) || 0) * (Number(ci.partnerPayoutPerVisit) || 0), 0);
                const basePrice = Number(form.price) || 0;
                const isLoss = totalComboPayout > basePrice;
                return (
                  <div className={`rounded-lg border px-3 py-2 text-[11px] font-semibold flex flex-wrap items-center justify-between gap-2 ${isLoss ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-blue-200 bg-white text-slate-700'}`}>
                    <span>Total: <strong>{totalComboVisits} visit(s)</strong> · Partner payout sum: <strong>{formatINR(totalComboPayout)}</strong></span>
                    {isLoss && (
                      <span className="font-bold text-amber-800">
                        Warning: Payout ({formatINR(totalComboPayout)}) exceeds base price ({formatINR(basePrice)})
                      </span>
                    )}
                  </div>
                );
              })()}
            </div>
          )}
          <Field label="Short description" className="col-span-2">
            <input value={form.description} onChange={set('description')} className={inputClass} placeholder="Year-round care for your AC" />
          </Field>
          <Field label="Preventive services" hint="Blank = not shown."><input type="number" min="0" max="52" step="1" value={form.preventiveServices} onChange={set('preventiveServices')} className={inputClass} /></Field>
          <Field label="Gas / jet services"><input type="number" min="0" max="52" step="1" value={form.gasServices} onChange={set('gasServices')} className={inputClass} /></Field>
          <Field label="Pre-filter replacements"><input type="number" min="0" max="52" step="1" value={form.filterChanges} onChange={set('filterChanges')} className={inputClass} /></Field>
          <Field label="Breakdown visit limit" hint="Blank = as many as needed."><input type="number" min="0" max="52" step="1" value={form.breakdownVisits} onChange={set('breakdownVisits')} className={inputClass} /></Field>
          <Field label="Price if under 2 years (₹)" hint="Per unit. Blank = base price."><input type="number" min="0" step="1" value={form.under2} onChange={set('under2')} className={inputClass} /></Field>
          <Field label="Price if 2-5 years (₹)"><input type="number" min="0" step="1" value={form.from2to5} onChange={set('from2to5')} className={inputClass} /></Field>
          <Field label="Price if over 5 years (₹)"><input type="number" min="0" step="1" value={form.over5} onChange={set('over5')} className={inputClass} /></Field>
          <Field label="Most units in one purchase"><input type="number" min="1" max="20" step="1" value={form.maxUnits} onChange={set('maxUnits')} className={inputClass} /></Field>
          <Field label="Other benefits (one per line)" className="col-span-2" hint="Shown on the plan card exactly as written.">
            <textarea rows={4} value={form.benefits} onChange={set('benefits')} className={inputClass} placeholder={'Priority booking\nFree annual health check'} />
          </Field>
          <Field label="What's covered (one per line)" className="col-span-2" hint={`Expandable section on the AMC card.`}>
            <textarea rows={4} value={form.covered} onChange={set('covered')} className={inputClass} placeholder={'Electrical and mechanical breakdowns\nLabour for covered repairs'} />
          </Field>
          <Field label="What's not covered (one per line)" className="col-span-2">
            <textarea rows={4} value={form.notCovered} onChange={set('notCovered')} className={inputClass} placeholder={'Physical or liquid damage\nCosmetic parts and accessories'} />
          </Field>
          <Field label="Terms & conditions" className="col-span-2" hint="Customers must accept these before paying. Shown on the certificate.">
            <textarea rows={5} value={form.terms} onChange={set('terms')} className={inputClass} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-5">
          <Toggle checked={form.labourCovered} onChange={(v) => setForm((f) => ({ ...f, labourCovered: v }))} label="Labour covered" />
          <Toggle checked={form.partsCovered} onChange={(v) => setForm((f) => ({ ...f, partsCovered: v }))} label="Spare parts covered (comprehensive)" />
          <Toggle checked={form.isPopular} onChange={(v) => setForm((f) => ({ ...f, isPopular: v }))} label="Mark as most popular" />
          <Toggle checked={form.isActive} onChange={(v) => setForm((f) => ({ ...f, isActive: v }))} label="Live (customers can buy it)" />
        </div>
        <ErrorNote message={error} />
        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
          <SecondaryButton type="button" onClick={onClose}>Cancel</SecondaryButton>
          <PrimaryButton type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save plan'}</PrimaryButton>
        </div>
      </form>
    </Modal>
  );
}

export default function AmcPlansTab({ categories }) {
  const [plans, setPlans] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // null | 'new' | plan
  const nameOf = (key) => (key ? categories.find((c) => c.key === key)?.name || key : 'Any appliance');

  const load = useCallback(() => {
    apiRequest('/super-admin/plans/amc', { auth: true })
      .then((list) => {
        setPlans(Array.isArray(list) ? list : []);
        setError('');
      })
      .catch((err) => setError(err.message || 'Could not load AMC plans.'));
  }, []);
  useEffect(load, [load]);

  const toggle = async (plan) => {
    try {
      await apiRequest(`/super-admin/plans/amc/${plan.id}`, { method: 'PUT', auth: true, body: { isActive: !plan.isActive } });
      load();
    } catch (err) {
      setError(err.message);
    }
  };
  const remove = async (plan) => {
    if (!window.confirm(`Delete "${plan.name}"?`)) return;
    try {
      await apiRequest(`/super-admin/plans/amc/${plan.id}`, { method: 'DELETE', auth: true });
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm overflow-x-auto">
      <div className="p-5 border-b border-slate-100 flex items-center justify-between gap-3">
        <div>
          <h3 className="font-extrabold text-sm text-[#1E293B]">AMC plans</h3>
          <p className="text-xs text-slate-500 mt-0.5">Customers pick an appliance, then one of its plans (plus any "Any appliance" plans). Buying a plan gives its visits for its validity.</p>
        </div>
        <PrimaryButton type="button" onClick={() => setEditing('new')}>
          <Plus size={14} /> New AMC plan
        </PrimaryButton>
      </div>
      <ErrorNote message={error} />
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="bg-slate-50 text-[11px] uppercase font-black tracking-wider text-slate-400">
            <th className="p-3 pl-5">Plan</th>
            <th className="p-3">Appliance</th>
            <th className="p-3 text-right">Price</th>
            <th className="p-3 text-right">Visits</th>
            <th className="p-3 text-right">Validity</th>
            <th className="p-3 text-right">Sold</th>
            <th className="p-3">Status</th>
            <th className="p-3 pr-5" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {plans === null && (
            <tr>
              <td colSpan={8} className="p-6 text-center text-slate-400 font-semibold">Loading…</td>
            </tr>
          )}
          {plans?.length === 0 && (
            <tr>
              <td colSpan={8} className="p-6 text-center text-slate-400 font-semibold">No AMC plans yet — customers see nothing to buy.</td>
            </tr>
          )}
          {plans?.map((plan) => (
            <tr key={plan.id} className="hover:bg-slate-50">
              <td className="p-3 pl-5">
                <p className="font-bold text-slate-800">
                  {plan.name}{' '}
                  {plan.isPopular && <span className="ml-1 text-[10px] font-black uppercase text-amber-700 bg-amber-50 px-1.5 rounded">Popular</span>}
                  {plan.planType === 'combo' && <span className="ml-1 text-[10px] font-black uppercase text-indigo-700 bg-indigo-50 px-1.5 rounded">Combo</span>}
                  {plan.activationMode === 'instant' && <span className="ml-1 text-[10px] font-black uppercase text-emerald-700 bg-emerald-50 px-1.5 rounded">Instant</span>}
                </p>
                <p className="text-[11px] text-slate-500">
                  {[
                    plan.tier,
                    plan.planType === 'combo'
                      ? (() => {
                          const totalPay = (plan.comboItems || []).reduce((s, ci) => s + (Number(ci.visitsTotal) || 0) * (Number(ci.partnerPayoutPerVisit) || 0), 0);
                          return totalPay > 0 ? `Per-item schedule · Total payout ₹${totalPay}` : 'Per-item schedule & payout';
                        })()
                      : plan.frequencyMonths ? `Every ${plan.frequencyMonths} mo` : null,
                    plan.planType !== 'combo' && plan.partnerPayoutPerVisit != null ? `Payout ₹${plan.partnerPayoutPerVisit}/visit` : null,
                    plan.availablePinCodes?.length ? `${plan.availablePinCodes.length} PIN(s)` : 'All India',
                  ].filter(Boolean).join(' · ')}
                </p>
              </td>
              <td className="p-3 text-slate-700">
                {plan.planType === 'combo'
                  ? (plan.comboItems || []).map((ci) => `${ci.label || ci.categoryKey} (${ci.visitsTotal})`).join(', ') || 'Combo'
                  : nameOf(plan.applianceCategory)}
              </td>
              <td className="p-3 text-right font-bold">{formatINR(plan.price)}</td>
              <td className="p-3 text-right">{plan.visitsTotal}</td>
              <td className="p-3 text-right">{plan.durationMonths} mo</td>
              <td className="p-3 text-right">{plan.subscribers}</td>
              <td className="p-3">
                <button type="button" onClick={() => toggle(plan)} aria-label={`${plan.isActive ? 'Switch off' : 'Switch on'} ${plan.name}`} className="cursor-pointer">
                  <StatusPill active={plan.isActive} />
                </button>
              </td>
              <td className="p-3 pr-5 text-right whitespace-nowrap">
                <button type="button" onClick={() => setEditing(plan)} aria-label={`Edit ${plan.name}`} className="p-1.5 text-slate-500 hover:text-[#0D47A1] hover:bg-slate-100 rounded-lg cursor-pointer">
                  <Pencil size={14} />
                </button>
                {plan.subscribers === 0 && (
                  <button type="button" onClick={() => remove(plan)} aria-label={`Delete ${plan.name}`} className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer">
                    <Trash2 size={14} />
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {editing && (
        <PlanEditor
          plan={editing === 'new' ? null : editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

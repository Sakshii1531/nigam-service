// Buy an AMC in three short steps (client asked for an Onsitego-like flow):
//   1. /amc                      which appliance
//   2. /amc/:appliance           age, plan (Silver / Gold side by side), how many
//   3. /amc/:appliance/checkout  brand, address, condition, terms, pay
// then /amc/order/:id            paid → book the first visit.
// No photos or serial numbers: the technician checks the appliance on the first
// visit and the AMC starts that day. Separate from NCC Shield (its own API).
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarCheck, CheckCircle2, ChevronDown, Clock3, Minus, Plus, ShieldCheck, Sparkles, Wrench } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import { payWithRazorpay } from '../../lib/razorpayCheckout';
import { useAuth } from '../../context/AuthContext';
import CustomerBottomNav from '../../components/CustomerBottomNav';
import AppliancePhoto from '../../components/appliances/AppliancePhoto';
import AddressSection, { addressFromSaved } from '../../components/booking/AddressSection';
import MapLocationPickerModal from '../../components/booking/MapLocationPickerModal';
import { INDIAN_STATES, getCitiesForState } from '../../utils/indiaGeoData';
import { AGE, Inclusion, blueBtn, bookFirstVisit, card, inclusions, money, priceFor, yellowBtn } from './amcShared';

function stateForCity(city) {
  const wanted = String(city || '').trim().toLowerCase();
  if (wanted.length < 3) return '';
  const matches = INDIAN_STATES.filter((s) => getCitiesForState(s).some((c) => String(c).toLowerCase() === wanted));
  return matches.length === 1 ? matches[0] : '';
}

function Shell({ back, title, subtitle, children, step }) {
  const navigate = useNavigate();
  return <main className="min-h-screen bg-[#f4f7fc] pb-48 lg:pb-28"><div className="mx-auto max-w-3xl px-4 py-5 sm:px-6">
    <button onClick={() => (typeof back === 'string' ? navigate(back) : navigate(-1))} className="mb-3 flex min-h-10 items-center gap-2 text-sm font-bold text-slate-500"><ArrowLeft size={18} />Back</button>
    <header className="rounded-3xl bg-gradient-to-br from-[#102e59] to-[#1b5197] p-5 text-white shadow-lg shadow-blue-950/10">
      <p className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.18em] text-blue-200"><Wrench size={15} />NCC AMC · Annual Maintenance</p>
      <h1 className="mt-2 text-2xl font-extrabold text-white">{title}</h1>
      {subtitle && <p className="mt-1.5 text-sm leading-6 text-blue-100">{subtitle}</p>}
      {step && <ol className="mt-4 grid grid-cols-3 gap-2" aria-label="Steps">{['Appliance', 'Plan', 'Checkout'].map((s, i) => <li key={s} className={`border-t-[3px] pt-1.5 text-[11px] font-bold ${i < step ? 'border-[#FFC400] text-white' : 'border-white/25 text-blue-200'}`}>{i + 1}. {s}</li>)}</ol>}
    </header>
    {children}
  </div><CustomerBottomNav activePage="buy" /></main>;
}

function Appliances() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const initialPin = params.get('pincode') || sessionStorage.getItem('ncc_amc_pincode') || '';
  const [pinInput, setPinInput] = useState(initialPin);
  const activePin = /^[1-9]\d{5}$/.test(pinInput.trim()) ? pinInput.trim() : '';
  const [rows, setRows] = useState(null), [allPlansList, setAllPlansList] = useState([]), [planFilter, setPlanFilter] = useState('all'), [error, setError] = useState('');

  useEffect(() => {
    const q = activePin ? `?pincode=${encodeURIComponent(activePin)}` : '';
    if (activePin) {
      sessionStorage.setItem('ncc_amc_pincode', activePin);
      if (params.get('pincode') !== activePin) {
        const next = new URLSearchParams(params);
        next.set('pincode', activePin);
        setParams(next, { replace: true });
      }
    }
    setRows(null);
    Promise.all([
      apiRequest(`/amc/appliances${q}`),
      apiRequest(`/amc/plans${q}`).catch(() => []),
    ])
      .then(([appList, planList]) => {
        setRows(Array.isArray(appList) ? appList : []);
        setAllPlansList(Array.isArray(planList) ? planList : []);
        setError('');
      })
      .catch((e) => { setRows([]); setAllPlansList([]); setError(e.message); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePin]);

  const pinQuery = activePin ? `?pincode=${encodeURIComponent(activePin)}` : '';
  const typeCounts = useMemo(() => {
    const c = { all: allPlansList.length, single: 0, multi_visit: 0, combo: 0 };
    for (const p of allPlansList) {
      const t = p.planType === 'combo' ? 'combo' : p.planType === 'multi_visit' ? 'multi_visit' : 'single';
      c[t] += 1;
    }
    return c;
  }, [allPlansList]);
  const visiblePlans = useMemo(() => (
    planFilter === 'all'
      ? allPlansList
      : allPlansList.filter((p) => (p.planType === 'combo' ? 'combo' : p.planType === 'multi_visit' ? 'multi_visit' : 'single') === planFilter)
  ), [allPlansList, planFilter]);

  return <Shell back="/buy" title="AMC for your appliances" subtitle="Regular servicing, breakdown visits and labour covered for a year." step={1}>
    <div className={`${card} mt-5 flex flex-wrap items-center justify-between gap-3`}>
      <div>
        <p className="text-xs font-extrabold text-slate-900">Check availability by PIN code</p>
        <p className="text-[11px] text-slate-500">{activePin ? `Showing AMC plans available in ${activePin}` : 'Enter your 6-digit PIN code to see area-specific packages.'}</p>
      </div>
      <div className="flex items-center gap-2">
        <input
          type="text"
          inputMode="numeric"
          maxLength={6}
          value={pinInput}
          onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="e.g. 273001"
          aria-label="Service PIN code"
          className="w-32 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold tracking-wider outline-none focus:border-[#1b5197]"
        />
        {activePin && (
          <button
            type="button"
            onClick={() => { setPinInput(''); sessionStorage.removeItem('ncc_amc_pincode'); setParams({}, { replace: true }); }}
            className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            Clear
          </button>
        )}
      </div>
    </div>

    {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

    {allPlansList.length > 0 && (
      <section className="mt-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold text-slate-900">All Available Plans</h2>
          <span className="text-xs font-bold text-slate-500">
            {visiblePlans.length} plan{visiblePlans.length === 1 ? '' : 's'}{activePin ? ` in PIN ${activePin}` : ' (All India)'}
          </span>
        </div>
        <div className="mb-4 flex flex-wrap gap-2">
          {[
            ['all', 'All'],
            ['single', 'Single'],
            ['multi_visit', 'Multi-visit'],
            ['combo', 'Combo'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={planFilter === key}
              onClick={() => setPlanFilter(key)}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                planFilter === key
                  ? 'border-[#102e59] bg-[#102e59] text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
              }`}
            >
              {label} ({typeCounts[key] || 0})
            </button>
          ))}
        </div>
        {visiblePlans.length === 0 ? (
          <p className={`${card} text-sm text-slate-500`}>No plans match this filter.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {visiblePlans.map((p) => {
              const targetAppliance = p.planType === 'combo'
                ? p.comboItems?.[0]?.categoryKey
                : (p.applianceCategory || rows?.[0]?.appliance);
              const scopeLabel = p.planType === 'combo'
                ? (p.comboItems || []).map((ci) => `${ci.label || ci.categoryKey} (${ci.visitsTotal})`).join(', ')
                : (p.applianceCategory || 'Any appliance');
              return (
                <div
                  key={p.id}
                  className={`flex flex-col justify-between rounded-3xl border bg-white p-4 shadow-sm ${
                    p.planType === 'combo' ? 'border-2 border-indigo-200' : 'border-slate-200'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                            p.planType === 'combo' ? 'bg-indigo-50 text-indigo-700' :
                            p.planType === 'multi_visit' ? 'bg-teal-50 text-teal-700' :
                            'bg-slate-100 text-slate-600'
                          }`}>
                            {p.planType === 'combo' ? 'Combo' : p.planType === 'multi_visit' ? 'Multi-visit' : 'Single'}
                          </span>
                          {p.activationMode === 'instant' && (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold uppercase text-emerald-700">Instant</span>
                          )}
                        </div>
                        <h3 className="mt-1.5 text-sm font-extrabold text-slate-900">{p.name}</h3>
                      </div>
                      <p className="text-base font-extrabold text-[#102e59] shrink-0">{money(p.fromPrice ?? p.price)}</p>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {scopeLabel} · {p.durationMonths} mo · {p.visitsTotal} visit{p.visitsTotal === 1 ? '' : 's'}
                    </p>
                    <p className="mt-1 text-[11px] font-semibold text-slate-400">
                      {p.availablePinCodes?.length ? `PINs: ${p.availablePinCodes.join(', ')}` : 'Available All India'}
                    </p>
                  </div>
                  {targetAppliance && (
                    <button
                      type="button"
                      onClick={() => navigate(`/amc/${encodeURIComponent(targetAppliance)}?plan=${p.id}${activePin ? `&pincode=${activePin}` : ''}`)}
                      className={`mt-3 min-h-10 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                        p.planType === 'combo'
                          ? 'bg-[#FFC400] text-[#102e59] hover:bg-[#ffcf33]'
                          : 'bg-slate-100 text-[#102e59] hover:bg-[#102e59] hover:text-white'
                      }`}
                    >
                      {p.planType === 'combo' ? 'Choose Combo' : 'Select plan'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    )}

    <h2 className="mb-3 mt-8 text-lg font-extrabold text-slate-900">Or browse by appliance</h2>
    {!rows ? <p className={card}>Loading…</p> : !rows.length ? <p className={`${card} text-sm text-slate-500`}>{activePin ? `No AMC plans are available in PIN code ${activePin} yet.` : 'No AMC plans are available right now. Please check back soon.'}</p>
      : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{rows.map((a) => <button key={a.appliance} onClick={() => navigate(`/amc/${encodeURIComponent(a.appliance)}${pinQuery}`)} className="flex flex-col items-center gap-2 rounded-3xl border border-slate-200 bg-white p-4 text-center shadow-sm transition hover:border-blue-300">
        <AppliancePhoto appliance={{ id: a.appliance, category: a.appliance, imageUrl: a.imageUrl }} className="h-16 w-16" />
        <span className="text-sm font-extrabold text-slate-900">{a.name}</span>
        <span className="text-xs font-bold text-[#1b5197]">From {money(a.fromPrice)}/year</span>
      </button>)}</div>}
    <ul className="mt-6 grid gap-2 rounded-3xl bg-white p-5 text-sm text-slate-600 shadow-sm sm:grid-cols-3">
      <li className="flex gap-2"><CalendarCheck size={18} className="shrink-0 text-[#1b5197]" />Preventive services through the year</li>
      <li className="flex gap-2"><Wrench size={18} className="shrink-0 text-[#1b5197]" />Breakdown visits and labour covered</li>
      <li className="flex gap-2"><ShieldCheck size={18} className="shrink-0 text-[#1b5197]" />Scheduled care &amp; easy tracking</li>
    </ul>
  </Shell>;
}

function PlanCard({ plan, age, selected, onPick }) {
  const [open, setOpen] = useState(false);
  const typeLabel = plan.planType === 'combo' ? 'Combo' : plan.planType === 'multi_visit' ? 'Multi-visit' : null;
  return <article className={`flex flex-col rounded-3xl border-2 bg-white p-4 shadow-sm transition ${selected ? 'border-[#1b5197] ring-4 ring-blue-100' : 'border-slate-200'}`}>
    <button type="button" onClick={onPick} className="text-left" aria-pressed={selected}>
      <div className="flex items-start justify-between gap-2"><div><div className="flex flex-wrap items-center gap-1.5"><p className="text-[11px] font-extrabold uppercase tracking-wide text-amber-700">{plan.tier || 'Plan'}</p>{typeLabel && <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${plan.planType === 'combo' ? 'bg-indigo-50 text-indigo-700' : 'bg-teal-50 text-teal-700'}`}>{typeLabel}</span>}{plan.activationMode === 'instant' && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold uppercase text-emerald-700">Instant</span>}</div><h3 className="text-base font-extrabold leading-tight text-slate-900">{plan.name}</h3></div>{plan.isPopular && <span className="flex shrink-0 items-center gap-1 rounded-full bg-[#FFC400] px-2 py-0.5 text-[10px] font-extrabold text-[#102e59]"><Sparkles size={11} />Popular</span>}</div>
      <p className="mt-3 text-2xl font-extrabold text-[#102e59]">{money(priceFor(plan, age))}<span className="text-xs font-bold text-slate-500"> /{plan.durationMonths === 12 ? 'year' : `${plan.durationMonths} months`}</span></p>
      <p className="text-[11px] text-slate-500">per appliance · incl. GST{!age && plan.agePrices && Object.values(plan.agePrices).some((v) => v != null) ? ' · depends on age' : ''}</p>
      <ul className="mt-3 space-y-1.5">{inclusions(plan).map(([yes, label]) => <Inclusion key={label} yes={yes}>{label}</Inclusion>)}</ul>
    </button>
    <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="mt-3 flex items-center gap-1 text-xs font-bold text-[#1b5197]">What's covered and not covered<ChevronDown size={14} className={open ? 'rotate-180' : ''} /></button>
    {open && <div className="mt-2 space-y-2 rounded-2xl bg-slate-50 p-3 text-xs leading-5 text-slate-600">
      {plan.covered.length > 0 && <div><p className="font-bold text-slate-800">Covered</p><ul className="list-disc pl-4">{plan.covered.map((c) => <li key={c}>{c}</li>)}</ul></div>}
      {plan.notCovered.length > 0 && <div><p className="font-bold text-slate-800">Not covered</p><ul className="list-disc pl-4">{plan.notCovered.map((c) => <li key={c}>{c}</li>)}</ul></div>}
      {plan.terms && <div><p className="font-bold text-slate-800">Terms</p><p className="whitespace-pre-line">{plan.terms}</p></div>}
    </div>}
    <button type="button" onClick={onPick} className={`mt-4 min-h-11 rounded-2xl text-sm font-extrabold ${selected ? 'bg-[#1b5197] text-white' : 'bg-slate-100 text-[#102e59]'}`}>{selected ? 'Selected' : 'Choose'}</button>
  </article>;
}

function Plans() {
  const { appliance } = useParams(), navigate = useNavigate(), [params, setParams] = useSearchParams();
  const activePin = params.get('pincode') || sessionStorage.getItem('ncc_amc_pincode') || '';
  const validPin = /^[1-9]\d{5}$/.test(activePin) ? activePin : '';
  const pinQuery = validPin ? `?pincode=${encodeURIComponent(validPin)}` : '';
  const [data, setData] = useState(null), [error, setError] = useState('');
  const [allAppliances, setAllAppliances] = useState([]);
  // Remember whether the user arrived with a specific ?plan=... pre-selected so
  // we show that chosen plan prominently at the top instead of burying it below
  // other plans (while still keeping normal browsing untouched when no ?plan= was passed).
  const [directPlanId] = useState(() => params.get('plan') || '');
  const [showAllPlans, setShowAllPlans] = useState(() => !params.get('plan'));
  useEffect(() => {
    setData(null);
    setError('');
    apiRequest(`/amc/appliances/${encodeURIComponent(appliance)}${pinQuery}`).then(setData).catch((e) => setError(e.message));
  }, [appliance, pinQuery]);
  const age = params.get('age') || '', planId = params.get('plan') || data?.plans?.find((p) => p.isPopular)?.id || data?.plans?.[0]?.id || '';
  const plan = data?.plans.find((p) => p.id === planId);
  const isAnyAppliancePlan = Boolean(plan && !plan.applianceCategory && plan.planType !== 'combo');
  const isComboPlan = Boolean(plan && plan.planType === 'combo');
  useEffect(() => {
    if (!isAnyAppliancePlan) return;
    apiRequest(`/amc/appliances${pinQuery}`).then((list) => setAllAppliances(Array.isArray(list) ? list : [])).catch(() => {});
  }, [isAnyAppliancePlan, pinQuery]);
  const units = Math.min(Math.max(1, Number(params.get('units')) || 1), plan?.maxUnits || 5);
  const set = (k, v) => { const n = new URLSearchParams(params); n.set(k, v); setParams(n, { replace: true }); };
  const switchAppliance = (nextKey) => {
    if (!nextKey || nextKey === appliance) return;
    const n = new URLSearchParams(params);
    if (plan?.id) n.set('plan', plan.id);
    if (validPin) n.set('pincode', validPin);
    navigate(`/amc/${encodeURIComponent(nextKey)}?${n.toString()}`, { replace: true });
  };
  const total = plan && age ? priceFor(plan, age) * units : null;
  const focusedMode = Boolean(directPlanId && plan && !showAllPlans);
  const headerTitle = focusedMode
    ? plan.name
    : (data ? `${data.appliance.name} AMC` : 'AMC plans');
  const headerSubtitle = focusedMode
    ? (isComboPlan
      ? `Covers ${(plan.comboItems || []).map((ci) => `${ci.label || ci.categoryKey} (${ci.visitsTotal})`).join(', ')} · choose appliance age to continue.`
      : isAnyAppliancePlan
        ? 'Valid on any appliance · select your appliance and age to continue.'
        : 'Choose the age of your appliance to continue. Prices include GST.')
    : 'Choose the age of your appliance and a plan. Prices include GST.';
  return <Shell back={`/amc${pinQuery}`} title={headerTitle} subtitle={headerSubtitle} step={2}>
    {error && <p role="alert" className="mt-5 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {!data ? !error && <p className={`${card} mt-5`}>Loading plans…</p> : <>
      {focusedMode && (
        <section className="mt-5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-slate-900">Selected Plan</h2>
            {data.plans.length > 1 && (
              <button
                type="button"
                onClick={() => setShowAllPlans(true)}
                className="text-xs font-extrabold text-[#1b5197] hover:underline cursor-pointer"
              >
                Change plan ({data.plans.length})
              </button>
            )}
          </div>
          <PlanCard plan={plan} age={age} selected onPick={() => {}} />
        </section>
      )}
      {focusedMode && isAnyAppliancePlan && allAppliances.length > 1 && (
        <section className="mt-5">
          <h2 className="text-sm font-extrabold text-slate-900">Which appliance is this plan for?</h2>
          <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Select appliance for this plan">
            {allAppliances.map((a) => (
              <button
                key={a.appliance}
                type="button"
                role="radio"
                aria-checked={a.appliance === appliance}
                onClick={() => switchAppliance(a.appliance)}
                className={`min-h-10 rounded-full px-4 text-xs font-bold ring-1 cursor-pointer transition ${
                  a.appliance === appliance
                    ? 'bg-[#102e59] text-white ring-[#102e59]'
                    : 'bg-white text-slate-700 ring-slate-200 hover:border-blue-300'
                }`}
              >
                {a.name}
              </button>
            ))}
          </div>
        </section>
      )}
      <section className="mt-5"><h2 className="text-sm font-extrabold text-slate-900">How old is your {data.appliance.name}?</h2>
        <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Appliance age">{AGE.map(([k, label]) => <button key={k} type="button" role="radio" aria-checked={age === k} onClick={() => set('age', k)} className={`min-h-12 rounded-2xl px-2 text-xs font-bold ring-1 ${age === k ? 'bg-[#102e59] text-white ring-[#102e59]' : 'bg-white text-slate-700 ring-slate-200'}`}>{label}</button>)}</div>
      </section>
      {!focusedMode && (
        <section className="mt-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-slate-900">Choose a plan</h2>
            {directPlanId && plan && (
              <button
                type="button"
                onClick={() => setShowAllPlans(false)}
                className="text-xs font-extrabold text-[#1b5197] hover:underline cursor-pointer"
              >
                Show only selected
              </button>
            )}
          </div>
          {!data.plans.length ? <p className={`${card} mt-2 text-sm text-slate-500`}>No plans for this appliance yet.</p>
            : <div className={`mt-2 grid gap-3 ${data.plans.length > 1 ? 'grid-cols-2' : ''}`}>{data.plans.map((p) => <PlanCard key={p.id} plan={p} age={age} selected={p.id === planId} onPick={() => set('plan', p.id)} />)}</div>}
        </section>
      )}
      {plan && <section className="mt-5 flex items-center justify-between rounded-3xl bg-white p-4 shadow-sm"><div><h2 className="text-sm font-extrabold text-slate-900">How many {data.appliance.name}s?</h2><p className="text-xs text-slate-500">Same brand, at the same address</p></div>
        <div className="flex items-center gap-3"><button type="button" aria-label="One less" disabled={units <= 1} onClick={() => set('units', units - 1)} className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-[#102e59] disabled:opacity-40"><Minus size={16} /></button><span aria-label="Number of appliances" className="w-5 text-center text-lg font-extrabold">{units}</span><button type="button" aria-label="One more" disabled={units >= (plan.maxUnits || 5)} onClick={() => set('units', units + 1)} className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-[#102e59] disabled:opacity-40"><Plus size={16} /></button></div>
      </section>}
      <div className="fixed inset-x-0 bottom-16 z-40 border-t border-slate-200 bg-white/95 p-3 backdrop-blur lg:bottom-0"><div className="mx-auto flex max-w-3xl items-center gap-3">
        <div className="min-w-0 flex-1"><p className="text-[11px] font-bold text-slate-500">{age ? `${units} × ${plan?.name || ''}` : 'Choose the appliance age to see the price'}</p><p className="text-xl font-extrabold text-[#102e59]">{total != null ? money(total) : '—'}</p></div>
        <button type="button" disabled={!plan || !age} onClick={() => navigate(`/amc/${encodeURIComponent(appliance)}/checkout?plan=${plan.id}&age=${age}&units=${units}${validPin ? `&pincode=${encodeURIComponent(validPin)}` : ''}`)} className={`${yellowBtn.replace("w-full", "")} w-40 shrink-0`}>Continue</button>
      </div></div>
    </>}
  </Shell>;
}

function Checkout() {
  const { appliance } = useParams(), [params] = useSearchParams(), navigate = useNavigate(), location = useLocation(), { user } = useAuth();
  const planId = params.get('plan'), age = params.get('age'), units = Number(params.get('units')) || 1;
  const [data, setData] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const saved = user?.addresses?.find((a) => a.isDefault) || user?.addresses?.[0];
  const [address, setAddress] = useState(() => (saved ? addressFromSaved(saved) : { house: '', area: '', city: '', state: '', pincode: '' }));
  const [addrId, setAddrId] = useState(() => saved?._id || saved?.id || null), [map, setMap] = useState(false);
  const [f, setF] = useState(() => ({ brand: '', model: '', condition: '', name: user?.name || '', phone: String(user?.phone || '').replace(/\D/g, '').slice(-10), terms: false }));
  useEffect(() => { apiRequest(`/amc/appliances/${encodeURIComponent(appliance)}`).then(setData).catch((e) => setError(e.message)); }, [appliance]);
  const plan = data?.plans.find((p) => p.id === planId);
  const total = plan ? priceFor(plan, age) * units : 0;
  const set = (patch) => { setF((x) => ({ ...x, ...patch })); setError(''); };
  const key = useMemo(() => { const k = `ncc_amc_key_${planId}_${age}_${units}`; let v = sessionStorage.getItem(k); if (!v) { v = crypto.randomUUID(); sessionStorage.setItem(k, v); } return v; }, [planId, age, units]);

  if (!user) return <Shell back={`/amc/${appliance}?plan=${planId}&age=${age}&units=${units}`} title="Almost there" step={3}><section className={`${card} mt-5 text-center`}><ShieldCheck size={40} className="mx-auto text-[#1b5197]" /><h2 className="mt-3 text-lg font-extrabold">Sign in with your mobile number</h2><p className="mt-1 text-sm text-slate-500">We use it for your AMC and visit updates.</p><button onClick={() => navigate('/login', { state: { from: location.pathname + location.search } })} className={`${blueBtn} mt-4`}>Sign in to continue</button></section></Shell>;

  async function pay(e) {
    e.preventDefault(); setError('');
    const line = [address.house, address.area].filter(Boolean).join(', ');
    if (!f.brand) return setError('Choose your appliance brand');
    if (!f.condition) return setError('Tell us whether the appliance is working');
    if (line.length < 5 || !address.city || !address.state || !/^\d{6}$/.test(address.pincode || '')) return setError('Add the full service address with a 6-digit PIN code');
    if (!f.terms) return setError('Accept the AMC terms and conditions');
    setBusy(true);
    try {
      const order = await apiRequest('/amc/orders', { method: 'POST', auth: true, silentError: true, body: { key, appliance, plan: planId, ageBand: age, units, brand: f.brand, model: f.model.trim(), condition: f.condition, contact: { name: f.name.trim(), phone: f.phone.trim(), email: user?.email || '' }, address: { line, city: address.city, state: address.state, pincode: address.pincode }, acceptTerms: true, expectedPrice: total } });
      if (!order.paid) {
        const started = await apiRequest(`/amc/orders/${order.id}/payment`, { method: 'POST', auth: true, silentError: true });
        if (started.razorpay) await payWithRazorpay({ razorpay: started.razorpay, verifyPath: `/amc/orders/${order.id}/verify-payment`, description: plan.name, prefill: { name: f.name, phone: f.phone, email: user?.email } });
      }
      sessionStorage.removeItem(`ncc_amc_key_${planId}_${age}_${units}`);
      navigate(`/amc/order/${order.id}`, { replace: true });
    } catch (err) { setError(err.message || 'Payment did not complete. You can try again.'); } finally { setBusy(false); }
  }

  return <Shell back={`/amc/${appliance}?plan=${planId}&age=${age}&units=${units}`} title="Checkout" subtitle="One page and you're done. No photos or documents needed." step={3}>
    {!data ? <p className={`${card} mt-5`}>{error || 'Loading…'}</p> : !plan ? <p className={`${card} mt-5 text-sm`}>This plan is no longer available. <button className="font-bold text-[#1b5197] underline" onClick={() => navigate(`/amc/${appliance}`)}>Choose again</button></p> : <form onSubmit={pay} className="mt-5 space-y-4" noValidate>
      <section className={card}>
        <div className="flex items-start justify-between gap-3"><div><p className="text-[11px] font-extrabold uppercase tracking-wide text-amber-700">{plan.tier}</p><h2 className="font-extrabold text-slate-900">{plan.name}</h2><p className="mt-1 text-xs text-slate-500">{data.appliance.name} · {AGE.find(([k]) => k === age)?.[1]} · {units} {units === 1 ? 'appliance' : 'appliances'} · {plan.visitsTotal * units} {plan.visitsTotal * units === 1 ? 'visit' : 'visits'}</p></div><button type="button" onClick={() => navigate(`/amc/${appliance}?plan=${planId}&age=${age}&units=${units}`)} className="text-xs font-bold text-[#1b5197]">Change</button></div>
        <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3"><span className="text-sm font-bold text-slate-600">Total (incl. GST)</span><strong className="text-xl text-[#102e59]">{money(total)}</strong></div>
      </section>
      <section className={card}>
        <h2 className="text-sm font-extrabold text-slate-900">Your {data.appliance.name}</h2>
        <p className="mt-3 text-xs font-bold text-slate-600">Brand</p>
        <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Brand">{data.brands.map((b) => <button key={b} type="button" role="radio" aria-checked={f.brand === b} onClick={() => set({ brand: b })} className={`min-h-10 rounded-full px-4 text-xs font-bold ring-1 ${f.brand === b ? 'bg-[#102e59] text-white ring-[#102e59]' : 'bg-white text-slate-700 ring-slate-200'}`}>{b}</button>)}</div>
        <label className="mt-4 block text-xs font-bold text-slate-600">Model (optional)<input value={f.model} onChange={(e) => set({ model: e.target.value })} maxLength={80} placeholder="Our technician notes it on the first visit" className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 px-3 text-[16px] outline-none focus:border-blue-600 sm:text-sm" /></label>
        <p className="mt-4 text-xs font-bold text-slate-600">Is it working right now?</p>
        <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Condition">{[['Working', 'Yes, working'], ['Needs repair', 'No, needs repair']].map(([v, label]) => <button key={v} type="button" role="radio" aria-checked={f.condition === v} onClick={() => set({ condition: v })} className={`min-h-11 rounded-xl text-xs font-bold ring-1 ${f.condition === v ? 'bg-[#102e59] text-white ring-[#102e59]' : 'bg-white text-slate-700 ring-slate-200'}`}>{label}</button>)}</div>
        {f.condition === 'Needs repair' && <p className="mt-2 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">That's fine. On the first visit the technician checks it; any repair or parts needed to get it working are quoted separately before the AMC starts.</p>}
      </section>
      <section className={card}>
        <h2 className="mb-3 text-sm font-extrabold text-slate-900">Service address</h2>
        <AddressSection address={address} setAddress={setAddress} selectedAddrId={addrId} setSelectedAddrId={setAddrId} onOpenMap={() => setMap(true)} stateForCity={stateForCity} />
        <div className="mt-4 grid grid-cols-2 gap-3">
          <label className="block text-xs font-bold text-slate-600">Contact name<input value={f.name} onChange={(e) => set({ name: e.target.value })} className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 px-3 text-[16px] outline-none focus:border-blue-600 sm:text-sm" /></label>
          <label className="block text-xs font-bold text-slate-600">Mobile<input value={f.phone} inputMode="numeric" maxLength={10} onChange={(e) => set({ phone: e.target.value.replace(/\D/g, '') })} className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 px-3 text-[16px] outline-none focus:border-blue-600 sm:text-sm" /></label>
        </div>
      </section>
      <label className="flex items-start gap-3 rounded-2xl bg-white p-4 text-sm leading-5 text-slate-700 shadow-sm"><input type="checkbox" checked={f.terms} onChange={(e) => set({ terms: e.target.checked })} className="mt-0.5 h-5 w-5 shrink-0 accent-[#102e59]" /><span>I accept the AMC terms and conditions. I understand the AMC starts on the first visit, after the technician checks the appliance.</span></label>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
      <button disabled={busy} className={yellowBtn}>{busy ? 'Please wait…' : total > 0 ? `Pay ${money(total)}` : 'Confirm'}</button>
      <p className="text-center text-[11px] text-slate-500">Secure payment by Razorpay</p>
    </form>}
    <MapLocationPickerModal isOpen={map} onClose={() => setMap(false)} onSelectLocation={({ latitude, longitude, addressDetails }) => { setAddress((p) => ({ ...p, latitude, longitude, house: p.house || addressDetails?.house || '', area: addressDetails?.area || p.area || '', city: addressDetails?.city || p.city || '', state: addressDetails?.state || p.state, pincode: addressDetails?.pincode || p.pincode || '' })); setMap(false); }} initialCoordinates={address.latitude && address.longitude ? { lat: Number(address.latitude), lng: Number(address.longitude) } : null} />
  </Shell>;
}

function OrderDone() {
  const { id } = useParams(), navigate = useNavigate(), { user } = useAuth();
  const [order, setOrder] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { apiRequest(`/amc/mine/${id}`, { auth: true }).then(setOrder).catch((e) => setError(e.message)); }, [id]);
  async function payAgain() {
    setBusy(true); setError('');
    try {
      const started = await apiRequest(`/amc/orders/${id}/payment`, { method: 'POST', auth: true, silentError: true });
      if (started.razorpay) await payWithRazorpay({ razorpay: started.razorpay, verifyPath: `/amc/orders/${id}/verify-payment`, description: started.plan?.name, prefill: { name: user?.name, phone: user?.phone } });
      setOrder(await apiRequest(`/amc/mine/${id}`, { auth: true }));
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function checkAgain() { setBusy(true); setError(''); try { await apiRequest(`/amc/orders/${id}/check-payment`, { method: 'POST', auth: true, silentError: true }); setOrder(await apiRequest(`/amc/mine/${id}`, { auth: true })); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  return <Shell back="/amc/my" title={order?.paid ? 'Payment received' : 'Your AMC order'}>
    {error && <p role="alert" className="mt-5 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {!order ? !error && <p className={`${card} mt-5`}>Loading…</p> : <section className={`${card} mt-5 text-center`}>
      {order.paid ? <CheckCircle2 size={56} className="mx-auto text-emerald-600" /> : <Clock3 size={56} className="mx-auto text-[#1b5197]" />}
      <h2 className="mt-3 text-xl font-extrabold text-slate-900">{order.paid ? 'Now book your first visit' : 'Payment not completed'}</h2>
      <p className="mt-2 text-sm leading-6 text-slate-500">{order.paid ? 'On the first visit our technician checks your appliance, notes its serial number and does the first service. Your AMC starts that day.' : 'Your AMC is not paid yet. If money was taken, check the payment status before paying again.'}</p>
      <div className="my-5 rounded-2xl bg-slate-50 p-4 text-left text-sm"><p className="font-extrabold text-slate-900">{order.plan?.name}</p><p className="mt-1 text-slate-500">{order.brand} · {order.units} {order.units === 1 ? 'appliance' : 'appliances'} · {order.visitsTotal} {order.visitsTotal === 1 ? 'visit' : 'visits'}</p><p className="mt-1 text-xs text-slate-400">{order.number}</p><p className="mt-2 text-lg font-extrabold text-[#102e59]">{money(order.amount)}</p></div>
      {order.paid ? <><button onClick={() => bookFirstVisit(navigate, order)} disabled={!order.canBook} className={yellowBtn}>{order.stage === 'First visit booked' ? 'First visit already booked' : 'Book first visit'}</button><button onClick={() => navigate(`/amc/my/${order.id}`)} className="mt-3 min-h-11 w-full text-sm font-bold text-[#1b5197]">View my AMC</button></>
        : <><button disabled={busy} onClick={payAgain} className={yellowBtn}>{busy ? 'Please wait…' : `Pay ${money(order.amount)}`}</button><button disabled={busy} onClick={checkAgain} className="mt-3 min-h-11 w-full rounded-2xl border border-slate-200 text-sm font-bold text-[#1b5197]">Check payment status</button></>}
    </section>}
  </Shell>;
}

export default function AmcBuy() {
  const { pathname } = useLocation();
  if (/^\/amc\/order\//.test(pathname)) return <OrderDone />;
  if (/\/checkout$/.test(pathname)) return <Checkout />;
  if (/^\/amc\/[^/]+$/.test(pathname)) return <Plans />;
  return <Appliances />;
}

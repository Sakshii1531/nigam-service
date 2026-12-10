import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, Clock3, Plus, Search, ShieldCheck, Wrench } from 'lucide-react';
import { apiRequest } from '../lib/apiClient';
import { payWithRazorpay } from '../lib/razorpayCheckout';
import { useAuth } from '../context/AuthContext';
import AppliancePhoto from '../components/appliances/AppliancePhoto';
import ApplianceForm from '../components/appliances/ApplianceForm';
import ApplianceDocuments from '../components/appliances/ApplianceDocuments';
import CustomerBottomNav from '../components/CustomerBottomNav';
import { AGE_BANDS, CONDITIONS, CoverageSections, HighlightList } from '../components/protection/PlanCoverage';

// NCC Shield (extended warranty) and AMC purchase, per the client's Buy
// Section brief: appliance -> plan -> product details -> review & pay.
// Payment never activates the plan: NCC Shield asks for product verification
// after payment; AMC needs real product photos before payment and NCC checks
// them before the plan starts.

const box = 'rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6';
const input = 'mt-2 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-[16px] text-slate-800 outline-none focus:border-blue-600 sm:text-sm';
const fieldLabel = 'mt-4 block text-xs font-bold text-slate-600';
const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value);
const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;
const NOT_ELIGIBLE = 'Your device is not eligible for NCC Shield';

/** The approximate-age band the server will use: from the purchase date when it is known. */
function bandOf(purchaseDate) {
  if (!purchaseDate) return '';
  const d = new Date(purchaseDate), now = new Date();
  const months = (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth();
  return months < 24 ? 'under2' : months < 60 ? 'from2to5' : 'over5';
}
const unitPriceOf = (plan, band) => (band && plan?.agePrices?.[band] != null ? plan.agePrices[band] : plan?.price);
const fromPrice = (plan) => Math.min(plan.price, ...Object.values(plan.agePrices || {}).filter((v) => v != null));

export default function ProtectionPurchase({ kind = 'extended-warranty' }) {
  const amc = kind === 'amc', navigate = useNavigate(), location = useLocation(), route = useParams(), [params] = useSearchParams(), { user } = useAuth();
  const owner = user?.id || user?._id, base = amc ? '/buy/amc' : '/buy/select-appliance';
  const category = params.get('category') || route.appliance || '', planId = params.get('plan') || '';
  const view = params.get('view') || (planId ? 'details' : category ? 'plans' : 'appliances'), checkoutKey = params.get('checkout');
  const unitId = params.get('unit') || '';
  const [appliances, setAppliances] = useState([]), [plans, setPlans] = useState([]), [brands, setBrands] = useState([]), [units, setUnits] = useState([]);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [busy, setBusy] = useState(false), [revision, setRevision] = useState(0), [search, setSearch] = useState('');
  const defaultAddress = user?.addresses?.find((a) => a.isDefault) || user?.addresses?.[0];
  const [form, setForm] = useState(null), [pincode, setPincode] = useState(() => params.get('pin') || defaultAddress?.pincode || ''), [invoiceId, setInvoiceId] = useState(() => params.get('invoice') || '');
  const [details, setDetails] = useState(() => ({
    name: user?.name || '', phone: String(user?.phone || '').replace(/^\+?91/, '').slice(-10), email: user?.email || '',
    line: [defaultAddress?.house, defaultAddress?.landmark].filter(Boolean).join(', '),
    city: defaultAddress?.city || '', state: defaultAddress?.state || '',
    invoiceValue: '', units: 1, condition: '', ageBand: '',
  }));
  const [accepted, setAccepted] = useState(false);
  const [checkout, setCheckout] = useState(null), [quote, setQuote] = useState(null);
  const generation = useRef(0);
  const set = (key) => (e) => setDetails((d) => ({ ...d, [key]: e.target.value }));

  useEffect(() => {
    let alive = true; generation.current += 1; setError(''); setLoading(true); setQuote(null); setCheckout(null); setForm(null);
    const load = checkoutKey ? apiRequest(`/warranty-amc/checkouts/${checkoutKey}`, { auth: true }) : Promise.all([
      apiRequest(`/warranty-amc/${kind}/appliances`), apiRequest(`/warranty-amc/${kind}/plans${category ? `?${amc ? 'appliance' : 'category'}=${encodeURIComponent(category)}` : ''}`),
      category ? apiRequest(`/catalog/brands?category=${encodeURIComponent(category)}`) : Promise.resolve([]),
      owner && category ? apiRequest(`/appliances?category=${encodeURIComponent(category)}`, { auth: true }) : Promise.resolve([]),
    ]);
    load.then((data) => {
      if (!alive) return;
      if (checkoutKey) setCheckout((p) => (p?.key === data.key && p.purchase.paid ? p : data));
      else { setAppliances(data[0]); setPlans(data[1]); setBrands(data[2]); setUnits(data[3]); }
    }).catch((e) => alive && setError(e.message)).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [kind, amc, category, checkoutKey, owner, revision]);

  const plan = quote?.plan || plans.find((p) => p.id === planId), unit = units.find((a) => a.id === unitId);
  const docs = unit?.documents?.filter((d) => d.kind === 'invoice') || [];
  const photos = unit?.documents?.filter((d) => d.kind === 'photo') || [];
  const selectedInvoice = docs.some((d) => d.fileId === invoiceId) ? invoiceId : docs[0]?.fileId || '';
  const allowed = unit && brands.some((b) => b.name.toLowerCase() === unit.brand?.toLowerCase());
  const knownBand = bandOf(unit?.purchaseDate);
  const band = knownBand || details.ageBand;
  const unitCount = amc ? Math.max(1, Number(details.units) || 1) : 1;
  const total = quote?.total ?? (amc ? (unitPriceOf(plan, band) || 0) * unitCount : plan?.price);

  function go(next, changes = {}) {
    const nextParams = new URLSearchParams(params); nextParams.set('view', next);
    for (const [key, value] of Object.entries(changes)) { if (value) nextParams.set(key, value); else nextParams.delete(key); }
    setError(''); setSearch(''); navigate(`${base}?${nextParams}`); window.scrollTo({ top: 0, behavior: 'instant' });
  }
  async function refreshUnit() {
    const version = generation.current;
    const updated = await apiRequest(`/appliances/${unitId}`, { auth: true });
    if (version === generation.current) setUnits((p) => p.map((a) => (a.id === updated.id ? updated : a)));
  }
  const selection = () => ({
    kind, plan: planId, appliance: unitId, pincode,
    ...(selectedInvoice ? { invoiceFileId: selectedInvoice } : {}),
    contact: { name: details.name.trim(), phone: details.phone.trim(), email: details.email.trim() },
    address: { line: details.line.trim(), city: details.city.trim(), state: details.state.trim() },
    ...(amc ? { units: unitCount, condition: details.condition, ...(knownBand ? {} : { ageBand: details.ageBand }) } : { invoiceValue: Number(details.invoiceValue) }),
  });
  async function review(e) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const result = await apiRequest('/warranty-amc/checkouts/eligibility', { method: 'POST', auth: true, body: selection() });
      setQuote(result); setAccepted(false); go('review', { pin: pincode, invoice: selectedInvoice });
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  async function pay(prepared = checkout) {
    if (busy) return; setBusy(true); setError('');
    try {
      let current = prepared;
      if (!current) {
        const body = { ...selection(), expectedPrice: total };
        const fingerprint = JSON.stringify(body), storageKey = `ncc_protection_attempt_${owner}_${kind}`;
        let attempt; try { attempt = JSON.parse(sessionStorage.getItem(storageKey)); } catch { /* a damaged draft starts a fresh attempt */ }
        if (attempt?.fingerprint !== fingerprint) attempt = { fingerprint, key: crypto.randomUUID() };
        sessionStorage.setItem(storageKey, JSON.stringify(attempt));
        current = await apiRequest('/warranty-amc/checkouts', { method: 'POST', auth: true, body: { ...body, key: attempt.key } });
        setCheckout(current); navigate(`${base}?checkout=${current.key}`, { replace: true });
      }
      if (!current.purchase.paid) {
        const payment = await apiRequest(`/warranty-amc/checkouts/${current.key}/payment`, { method: 'POST', auth: true });
        if (!payment.purchase.paid) current = await payWithRazorpay({ razorpay: payment.razorpay, verifyPath: `/warranty-amc/checkouts/${current.key}/verify-payment`, description: current.purchase.planSnapshot?.name || current.purchase.planName || current.purchase.plan?.name, prefill: { name: user?.name, email: user?.email, phone: user?.phone } });
        else current = payment;
      }
      setCheckout(current);
      if (current.purchase.paid) sessionStorage.removeItem(`ncc_protection_attempt_${owner}_${kind}`);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  async function reconcile() { setBusy(true); setError(''); try { setCheckout(await apiRequest(`/warranty-amc/checkouts/${checkoutKey}/reconcile-payment`, { method: 'POST', auth: true })); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  // A payment can reach Razorpay without the browser ever hearing back (slow
  // hand-back, closed popup). The server settles those itself within ~2 minutes,
  // so while this purchase shows as pending, look again quietly.
  const waitingForPayment = Boolean(checkoutKey && checkout?.purchase && !checkout.purchase.paid && !busy);
  useEffect(() => {
    if (!waitingForPayment) return undefined;
    let tries = 0;
    const timer = setInterval(async () => {
      tries += 1;
      if (tries > 22) { clearInterval(timer); return; }
      try { const fresh = await apiRequest(`/warranty-amc/checkouts/${checkoutKey}`, { auth: true }); if (fresh?.purchase?.paid) { setCheckout(fresh); clearInterval(timer); } } catch { /* keep the current view; the button still works */ }
    }, 8000);
    return () => clearInterval(timer);
  }, [waitingForPayment, checkoutKey]);

  const stages = ['appliances', 'plans', 'details', 'review'];
  const step = checkoutKey ? 4 : Math.max(0, stages.indexOf(view));
  const purchase = checkout?.purchase, title = amc ? 'NCC AMC plans' : 'NCC Shield extended warranty';
  const planUrl = purchase ? `/protection-plans/${checkout.kind}/${purchase.id}` : '';
  const notEligible = !amc && error.startsWith(NOT_ELIGIBLE);

  return <main className="min-h-screen bg-[#f4f7fc] pb-28"><div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
    <button onClick={() => (checkoutKey ? navigate('/protection-plans') : step > 0 ? go(stages[step - 1]) : navigate('/buy'))} className="mb-4 flex min-h-10 items-center gap-2 text-sm font-bold text-slate-500"><ArrowLeft size={18} />{checkoutKey ? 'My protection plans' : step > 0 ? 'Back' : 'Buy'}</button>
    <header className="rounded-3xl bg-gradient-to-br from-[#102e59] to-[#1b5197] p-5 shadow-lg shadow-blue-950/10 sm:p-8">
      <p className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.18em] text-blue-200">{amc ? <Wrench size={17} /> : <ShieldCheck size={17} />}Protection for your products</p>
      <h1 className="mt-3 text-2xl font-extrabold text-white sm:text-3xl">{title}</h1>
      <p className="mt-2 text-sm leading-6 text-blue-100">{amc ? 'Year-round maintenance for in-warranty and out-of-warranty appliances. Review what each plan includes before you pay.' : 'Extended protection for new devices and devices still under the manufacturer warranty. Your plan is activated after NCC verifies your product.'}</p>
    </header>
    {!checkoutKey && <ol aria-label="Purchase progress" className="mt-5 grid grid-cols-4 gap-2">{['Appliance', 'Plan', 'Product details', 'Review & pay'].map((s, i) => <li key={s} className={`border-b-2 pb-3 text-[10px] font-bold sm:text-xs ${i === step ? 'border-blue-700 text-blue-800' : i < step ? 'border-emerald-500 text-emerald-700' : 'border-slate-200 text-slate-400'}`}>{i + 1}. {s}</li>)}</ol>}
    {error && (notEligible
      ? <div role="alert" className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900"><p className="font-bold">{error}</p><button onClick={() => navigate('/buy/amc/select-appliance')} className="mt-3 min-h-11 rounded-xl bg-blue-900 px-4 text-sm font-bold text-white">Explore AMC plans</button></div>
      : <div role="alert" className="mt-5 rounded-xl border border-red-100 bg-red-50 p-4 text-sm leading-6 text-red-700">{error}{!busy && <button onClick={() => setRevision((n) => n + 1)} className="ml-3 font-bold underline">Reload details</button>}</div>)}

    {loading ? <div role="status" className={`${box} mt-5 text-sm text-slate-500`}>Loading available plans…</div>
    : checkoutKey ? (purchase ? <section className={`${box} mx-auto mt-5 max-w-2xl text-center`}>
      {!purchase.paid ? <>
        <ShieldCheck size={48} className="mx-auto text-blue-700" /><h2 className="mt-4 text-xl font-extrabold text-slate-900">Payment confirmation pending</h2>
        <p className="mt-2 text-sm leading-6 text-slate-500">This purchase does not provide cover until payment is confirmed. If money was deducted, check payment status before retrying.</p>
      </> : purchase.activation?.required && purchase.activation.status === 'Awaiting Documents' ? <>
        <ShieldCheck size={56} className="mx-auto text-blue-700" /><h2 className="mt-4 text-xl font-extrabold text-slate-900">Activate your {amc ? 'AMC plan' : 'NCC Shield'} – complete product verification</h2>
        <p className="mt-2 text-sm leading-6 text-slate-500">Payment is confirmed. Upload your original purchase invoice, clear product photos and the serial number / IMEI label. NCC activates the plan after checking them.</p>
      </> : purchase.activation?.required && purchase.activation.status !== 'Approved' ? <>
        <Clock3 size={56} className="mx-auto text-blue-700" /><h2 className="mt-4 text-xl font-extrabold text-slate-900">Payment received – NCC is verifying your product</h2>
        <p className="mt-2 text-sm leading-6 text-slate-500">We are checking your product photos and serial number. Your plan becomes active once NCC approves it, and we will notify you.</p>
      </> : <>
        <CheckCircle2 size={56} className="mx-auto text-emerald-600" /><h2 className="mt-4 text-xl font-extrabold text-slate-900">Your protection plan is confirmed</h2>
        <p className="mt-2 text-sm text-slate-500">Payment is confirmed. Your plan and its service allowance are saved in your account.</p>
      </>}
      <div className="my-5 rounded-2xl bg-slate-50 p-4 text-left"><p className="font-bold text-slate-900">{purchase.planSnapshot?.name || purchase.planName || purchase.plan?.name}</p><p className="mt-2 text-sm text-slate-500">{purchase.brand} · {purchase.applianceCategory} · {purchase.model || purchase.modelNumber}{purchase.units > 1 ? ` · ${purchase.units} units` : ''}</p><p className="mt-2 text-xs text-slate-500">{purchase.humanId || purchase.id}</p><p className="mt-3 text-lg font-extrabold text-blue-900">{money(checkout.amount)}</p></div>
      {!purchase.paid && <><button disabled={busy} onClick={() => pay()} className="min-h-11 w-full rounded-xl bg-yellow-400 px-5 py-3 text-sm font-extrabold text-blue-950">{busy ? 'Please wait…' : 'Continue payment'}</button><button disabled={busy} onClick={reconcile} className="mt-3 min-h-11 w-full rounded-xl border border-slate-200 px-5 text-sm font-bold text-blue-800">Check payment status</button></>}
      {purchase.paid && purchase.activation?.status === 'Awaiting Documents'
        ? <button onClick={() => navigate(`${planUrl}#verification`)} className="mt-3 min-h-11 w-full rounded-xl bg-yellow-400 px-5 text-sm font-extrabold text-blue-950">Complete product verification</button>
        : <button onClick={() => navigate(planUrl)} className="mt-3 min-h-11 w-full rounded-xl bg-blue-900 px-5 text-sm font-bold text-white">View my plan details</button>}
    </section> : null)

    : view === 'appliances' ? <>
      <h2 className="mb-3 mt-6 text-lg font-extrabold text-slate-900">Choose your device category</h2>
      <label className="relative block"><Search size={18} className="absolute left-3 top-3.5 text-slate-400" /><input aria-label="Search protection appliances" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search categories" className={`${input} pl-10`} /></label>
      {!appliances.length ? <section className={`${box} mt-5 text-center`}><p className="font-bold text-slate-800">No plans are available right now</p><p className="mt-2 text-sm text-slate-500">Please check back or contact NCC support.</p></section>
        : <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{appliances.filter((a) => `${a.name} ${a.appliance}`.toLowerCase().includes(search.toLowerCase())).map((a) => <button key={a.appliance} onClick={() => go('plans', { category: a.appliance, plan: null, unit: null })} className={`${box} flex items-center gap-4 text-left transition hover:border-blue-300`}><AppliancePhoto appliance={{ id: a.appliance, category: a.appliance, imageUrl: a.imageUrl }} className="h-16 w-16 shrink-0" /><span className="min-w-0 flex-1"><span className="block font-extrabold text-slate-900">{a.name}</span><span className="mt-1 block text-xs text-slate-500">{a.planCount} available {a.planCount === 1 ? 'plan' : 'plans'}</span><span className="mt-2 block text-sm font-bold text-blue-800">From {money(a.fromPrice)}</span></span><ArrowRight size={18} className="text-blue-700" /></button>)}</div>}
    </>

    : view === 'plans' ? <>
      <h2 className="mt-6 text-lg font-extrabold text-slate-900">Plans for {appliances.find((a) => a.appliance === category)?.name || category}</h2>
      {!plans.length ? <p className={`${box} mt-4 text-sm text-slate-500`}>No plans are currently offered for this appliance.</p> : <div className="mt-4 grid gap-4 sm:grid-cols-2">{plans.map((p) => {
        const allowance = amc ? p.visitsTotal : p.claimsTotal;
        const ageNote = p.agePrices && Object.values(p.agePrices).some((v) => v != null);
        return <article key={p.id} className={`${box} flex flex-col`}>
          <div className="flex items-start justify-between gap-3"><div><h3 className="text-lg font-extrabold text-slate-900">{p.name}</h3>{amc && p.tier && <p className="mt-1 text-[11px] font-bold uppercase tracking-wide text-amber-700">{p.tier}</p>}</div>{p.isPopular && <span className="shrink-0 rounded-full bg-yellow-100 px-2 py-1 text-[10px] font-bold text-amber-800">Popular</span>}</div>
          {p.description && <p className="mt-2 text-sm leading-6 text-slate-500">{p.description}</p>}
          <p className="mt-4 text-2xl font-extrabold text-blue-900">{ageNote ? `From ${money(fromPrice(p))}` : money(p.price)}</p>
          <p className="mt-1 text-xs font-semibold text-slate-500">Including applicable GST · {amc ? `${plural(p.durationMonths, 'month')} · ${plural(p.visitsTotal, 'visit')}${ageNote ? ' · price depends on appliance age' : ''}` : `${plural(p.durationYears, 'year')} of cover`}</p>
          <div className="my-4 flex-1"><HighlightList plan={p} amc={amc} /><CoverageSections plan={p} /></div>
          <p className="text-xs leading-5 text-slate-500">{amc ? 'Product photos are required before payment' : 'Invoice, product photos and serial number / IMEI verified after payment'}{p.maxApplianceAgeMonths != null ? ` · Device age up to ${p.maxApplianceAgeMonths} months` : ''}</p>
          <button disabled={!allowance} onClick={() => go('details', { plan: p.id, unit: null })} className="mt-4 min-h-11 w-full rounded-xl bg-yellow-400 px-4 py-3 text-sm font-extrabold text-blue-950 disabled:bg-slate-100 disabled:text-slate-400">{allowance ? 'Choose plan' : 'No service allowance configured'}</button>
        </article>;
      })}</div>}
    </>

    : !plan ? <div className={`${box} mt-5`}><p className="text-sm text-slate-600">This plan link is no longer available. Choose a current plan instead.</p><button onClick={() => go('plans', { plan: null })} className="mt-4 min-h-11 rounded-xl bg-blue-900 px-4 text-sm font-bold text-white">View available plans</button></div>
    : !owner ? <section className={`${box} mt-5`}><h2 className="font-bold text-slate-900">Sign in to protect your appliance</h2><button onClick={() => navigate('/login', { state: { from: location.pathname + location.search } })} className="mt-4 min-h-11 rounded-xl bg-blue-900 px-5 text-sm font-bold text-white">Sign in</button></section>

    : view === 'review' ? <section className={`${box} mx-auto mt-5 max-w-2xl`}>
      <h2 className="text-xl font-extrabold text-slate-900">Review your protection</h2>
      <div className="my-5 rounded-2xl bg-slate-50 p-4">
        <p className="font-extrabold text-slate-900">{plan.name}</p>
        <p className="mt-2 text-sm text-slate-500">{unit?.nickname || category} · {unit?.brand} · {unit?.modelNumber || unit?.model}{unit?.serialNumber ? ` · Serial ${unit.serialNumber}` : ''}</p>
        <p className="mt-2 text-xs text-slate-500">{amc ? `${plural(plan.visitsTotal * unitCount, 'visit')} / ${plural(plan.durationMonths, 'month')} · ${plural(unitCount, 'unit')} · ${AGE_BANDS[quote?.ageBand || band] || ''} · ${details.condition}` : `${plural(plan.durationYears, 'year')} of cover · Invoice value ${money(Number(details.invoiceValue) || 0)}`}</p>
        <p className="mt-2 text-xs text-slate-500">Invoice: {docs.find((d) => d.fileId === selectedInvoice)?.name || (amc ? 'Not supplied' : 'Upload after payment')}</p>
      </div>
      <div className="grid gap-3 rounded-2xl border border-slate-100 p-4 text-sm text-slate-600 sm:grid-cols-2">
        <div><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Contact</p><p className="mt-1 font-semibold text-slate-800">{details.name}</p><p>{details.phone}{details.email ? ` · ${details.email}` : ''}</p></div>
        <div><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{amc ? 'Installation / service address' : 'Service address'}</p><p className="mt-1">{details.line}, {details.city}, {details.state} {pincode}</p></div>
      </div>
      <div className="mt-4"><HighlightList plan={plan} amc={amc} /><CoverageSections plan={plan} /></div>
      {amc && unitCount > 1 && <p className="mt-4 text-sm text-slate-600">{money(quote?.unitPrice ?? unitPriceOf(plan, band))} × {unitCount} units</p>}
      <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4"><span className="text-sm font-bold text-slate-600">Total to pay (incl. GST)</span><strong className="text-xl text-blue-900">{money(total)}</strong></div>
      <label className="mt-4 flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm leading-5 text-slate-700"><input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0" aria-label={`I accept the ${amc ? 'AMC' : 'NCC Shield'} terms and conditions`} /><span>I accept the {amc ? 'AMC' : 'NCC Shield'} terms and conditions{plan.terms ? ' shown above' : ''}, and confirm the product details are correct.</span></label>
      <p className="mt-3 text-xs leading-5 text-slate-500">{amc ? 'After payment NCC checks your product photos. The plan starts on the day NCC approves it.' : 'After payment you upload the original invoice, product photos and the serial number / IMEI label. Payment alone does not activate NCC Shield; it starts once NCC approves the verification.'}</p>
      <button disabled={busy || !unit || !accepted} onClick={() => pay(null)} className="mt-5 min-h-11 w-full rounded-xl bg-yellow-400 px-5 py-3 text-sm font-extrabold text-blue-950 disabled:opacity-50">{busy ? 'Preparing checkout…' : total > 0 ? `Pay ${money(total)} securely` : 'Confirm free plan'}</button>
    </section>

    : <form onSubmit={review} className="mt-5 grid items-start gap-5 lg:grid-cols-2">
      <div className={box}>
        <h2 className="text-lg font-extrabold text-slate-900">Your {amc ? 'appliance' : 'device'}</h2>
        <p className="mt-2 text-sm leading-6 text-slate-500">This plan covers one specific product. Choose a saved appliance or register the one you want to protect with its brand, model, purchase date and serial number{amc ? '' : ' / IMEI'}.</p>
        {!brands.length ? <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">No brands are configured for protection in this category. Contact NCC support.</p> : <>
          <label className={fieldLabel}>Select saved appliance<select aria-label="Protection appliance" required value={unitId} onChange={(e) => { setQuote(null); setInvoiceId(''); go('details', { unit: e.target.value }); }} className={input}><option value="">Choose an appliance</option>{units.map((a) => <option key={a.id} value={a.id} disabled={!brands.some((b) => b.name.toLowerCase() === a.brand?.toLowerCase())}>{a.nickname || `${a.brand} ${a.category}`} · {a.modelNumber || a.model || 'Model not added'}{brands.some((b) => b.name.toLowerCase() === a.brand?.toLowerCase()) ? '' : ' — brand not offered'}</option>)}</select></label>
          <button type="button" onClick={() => setForm({})} className="mt-3 flex min-h-11 items-center gap-2 text-sm font-bold text-blue-800"><Plus size={17} />Register an appliance</button>
        </>}
        {unit && <div className="mt-4 rounded-2xl bg-slate-50 p-4"><div className="flex items-start gap-3"><AppliancePhoto appliance={unit} className="h-16 w-16 shrink-0" /><div className="min-w-0"><p className="break-words font-bold text-slate-900">{unit.nickname || unit.category}</p><p className="mt-1 text-xs text-slate-500">{unit.brand} · {unit.modelNumber || unit.model || 'Model not recorded'}</p><p className="mt-1 text-xs text-slate-500">Serial{amc ? '' : ' / IMEI'}: {unit.serialNumber || 'Not recorded'}</p><p className="mt-1 text-xs text-slate-500">Purchased: {unit.purchaseDate ? new Date(unit.purchaseDate).toLocaleDateString('en-IN') : 'Not recorded'}</p></div></div><button type="button" onClick={() => setForm(unit)} className="mt-3 min-h-10 text-xs font-bold text-blue-800">Edit appliance details</button>{!allowed && <p className="mt-2 text-xs text-red-600">Choose an offered brand for this plan.</p>}</div>}

        {!amc && <label className={fieldLabel}>Invoice value (₹)<input aria-label="Invoice value" required type="number" min="1" step="1" inputMode="numeric" value={details.invoiceValue} onChange={set('invoiceValue')} className={input} placeholder="Amount on your purchase invoice" /></label>}
        {amc && <>
          {!knownBand && <label className={fieldLabel}>Approximate age of the appliance<select aria-label="Appliance age" required value={details.ageBand} onChange={set('ageBand')} className={input}><option value="">Choose age</option>{Object.entries(AGE_BANDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
          {knownBand && <p className="mt-4 text-xs text-slate-500">Appliance age: <strong>{AGE_BANDS[knownBand]}</strong> (from the purchase date)</p>}
          <div className="grid grid-cols-2 gap-3">
            <label className={fieldLabel}>Number of units<input aria-label="Number of units" required type="number" min="1" max={plan.maxUnits || 5} step="1" value={details.units} onChange={set('units')} className={input} /></label>
            <label className={fieldLabel}>Current condition<select aria-label="Product condition" required value={details.condition} onChange={set('condition')} className={input}><option value="">Choose</option>{CONDITIONS.map((c) => <option key={c}>{c}</option>)}</select></label>
          </div>
          {plan && band && <p className="mt-3 text-sm font-bold text-blue-900">{money(unitPriceOf(plan, band))} per unit · Total {money(total)}</p>}
        </>}

        <h3 className="mt-6 text-sm font-extrabold text-slate-900">Contact details</h3>
        <label className={fieldLabel}>Full name<input aria-label="Contact name" required minLength={2} value={details.name} onChange={set('name')} className={input} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className={fieldLabel}>Mobile number<input aria-label="Contact mobile" required pattern="[6-9][0-9]{9}" maxLength={10} inputMode="numeric" value={details.phone} onChange={set('phone')} className={input} /></label>
          <label className={fieldLabel}>Email (optional)<input aria-label="Contact email" type="email" value={details.email} onChange={set('email')} className={input} /></label>
        </div>
        <h3 className="mt-6 text-sm font-extrabold text-slate-900">{amc ? 'Installation / service address' : 'Service address'}</h3>
        <label className={fieldLabel}>House, street and area<input aria-label="Service address" required minLength={5} value={details.line} onChange={set('line')} className={input} /></label>
        <div className="grid grid-cols-3 gap-3">
          <label className={fieldLabel}>City<input aria-label="City" required minLength={2} value={details.city} onChange={set('city')} className={input} /></label>
          <label className={fieldLabel}>State<input aria-label="State" required minLength={2} value={details.state} onChange={set('state')} className={input} /></label>
          <label className={fieldLabel}>Pincode<input aria-label="Protection pincode" required pattern="[1-9][0-9]{5}" maxLength={6} inputMode="numeric" value={pincode} onChange={(e) => setPincode(e.target.value)} className={input} /></label>
        </div>
        <p className="mt-3 text-xs leading-5 text-slate-500">{amc ? 'Add at least one clear, recent photo of the actual product (and the serial number label if you can reach it) in Documents & photos. Stock or internet images are not accepted.' : 'You will upload the invoice, product photos and serial number / IMEI label after payment.'}{plan.maxApplianceAgeMonths != null ? ` The device must be no more than ${plan.maxApplianceAgeMonths} months old.` : ''}</p>
        {amc && unit && !photos.length && <p className="mt-2 rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-800">No product photo yet. Add one under Documents & photos (type: Product photo).</p>}
        <button disabled={!unit || !allowed || busy} className="mt-5 min-h-11 w-full rounded-xl bg-blue-900 px-4 py-3 text-sm font-bold text-white disabled:opacity-40">{busy ? 'Checking eligibility…' : 'Review plan & details'}</button>
      </div>
      <div className="space-y-5">{unit && <>
        <ApplianceDocuments key={unit.id} appliance={unit} onChanged={refreshUnit} />
        {docs.length > 0 && <label className={`${box} block text-xs font-bold text-slate-600`}>Purchase invoice for this plan<select aria-label="Protection purchase invoice" value={selectedInvoice} onChange={(e) => setInvoiceId(e.target.value)} className={input}>{docs.map((d) => <option key={d.fileId} value={d.fileId}>{d.name}</option>)}</select><span className="mt-2 block text-xs font-normal leading-5 text-slate-500">The selected invoice is saved privately with your purchase for NCC verification.</span></label>}
      </>}</div>
    </form>}
    {form && <ApplianceForm appliance={form.id ? form : null} fixedCategory={category} brandOptions={brands} onClose={() => setForm(null)} onSaved={(saved) => { setForm(null); setUnits((p) => [...p.filter((a) => a.id !== saved.id), saved]); go('details', { unit: saved.id }); }} />}
  </div><CustomerBottomNav activePage="buy" /></main>;
}

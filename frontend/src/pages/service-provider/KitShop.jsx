import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  IdCard,
  Minus,
  Package,
  Plus,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  Truck,
  User,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiRequest, resolveMediaUrl } from '../../lib/apiClient';
import { uploadImage } from '../../lib/uploadImage';
import { payWithRazorpay } from '../../lib/razorpayCheckout';
import { PartnerIdCardModal } from '../../components/provider-onboarding/PartnerIdCard';
import { buttonClass, inputClass, Field, money, label } from '../../components/provider-onboarding/shared';

const TSHIRT_SIZE_OPTIONS = [
  ['XS', '34"'],
  ['S', '36"'],
  ['M', '38"'],
  ['L', '40"'],
  ['XL', '42"'],
  ['XXL', '44"'],
  ['XXXL', '46"'],
];

const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
function lineTax(kit, qty) {
  const amt = round2(kit.price * qty);
  const rate = Math.max(0, Math.min(28, Number(kit.gstPercent ?? 18)));
  if (kit.gstInclusive !== false) {
    const base = round2(amt / (1 + rate / 100));
    return { base, gst: round2(amt - base), total: amt };
  }
  const gst = round2((amt * rate) / 100);
  return { base: amt, gst, total: round2(amt + gst) };
}

const TRACK_STEPS = [
  { key: 'Processing', label: 'Ordered' },
  { key: 'Packed', label: 'Packed' },
  { key: 'Shipped', label: 'Shipped' },
  { key: 'Delivered', label: 'Delivered' },
];
const STEP_INDEX = {
  AwaitingPayment: -1,
  Processing: 0,
  Packed: 1,
  Shipped: 2,
  Delivered: 3,
  ReceiptVerified: 3,
};
const FRIENDLY_EVENT = {
  'checkout.created': 'Order placed',
  'payment.paid': 'Payment confirmed',
  'fulfilment.Packed': 'Kit packed',
  'fulfilment.Shipped': 'Kit shipped',
  'fulfilment.Delivered': 'Kit delivered',
  'receipt.verified': 'Delivery confirmed',
  'delivery.help_requested': 'Help request sent',
};

function OrderProgress({ status, paymentStatus }) {
  if (['Cancelled', 'Returned'].includes(status) || paymentStatus === 'Failed') return null;
  const idx = STEP_INDEX[status] ?? -1;
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-2.5 py-3 sm:px-4">
      <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
        {TRACK_STEPS.map((s, i) => {
          const done = i <= idx;
          return (
            <div key={s.key} className="flex flex-col items-center text-center">
              <div
                className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold sm:h-7 sm:w-7 ${
                  done ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-500'
                }`}
              >
                {done ? <Check size={12} /> : i + 1}
              </div>
              <span className={`mt-1 text-[10px] font-semibold sm:text-xs ${done ? 'text-emerald-800' : 'text-slate-400'}`}>
                {s.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function KitOrder({ order, refresh, providerInfo, user }) {
  const [showIdCard, setShowIdCard] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState('');
  const path = `/service-provider/kits/orders/${order.id}`;
  const isQualifyingPaid = order.paymentStatus === 'Paid' && order.items?.some(i => i.qualifiesForOnboarding);
  const idPhoto = order.idCardPhotoUrl || providerInfo?.avatar || '';

  async function run(fn) {
    setBusy(true);
    setError('');
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Order</p>
          <h3 className="mt-0.5 truncate text-base font-extrabold text-slate-900">{order.humanId}</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {label(order.status)} · Payment: {label(order.paymentStatus)}
          </p>
        </div>
        <p className="text-lg font-extrabold text-slate-900 sm:text-xl">{money(order.total)}</p>
      </div>

      <OrderProgress status={order.status} paymentStatus={order.paymentStatus} />

      {['Delivered', 'ReceiptVerified'].includes(order.status) && (
        <p className="rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 sm:text-sm">
          {order.status === 'Delivered'
            ? 'Delivered — if your application is approved, jobs are unlocked.'
            : 'Delivered & verified — see My onboarding for your next step.'}
        </p>
      )}

      <div className="space-y-2">
        <ul className="space-y-1 text-sm text-slate-700">
          {order.items.map(i => (
            <li key={i.kit} className="font-medium">
              {i.name} × {i.quantity}
              {i.qualifiesForOnboarding ? (
                <span className="ml-2 inline-block rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-[#0D47A1]">
                  Qualifying kit
                </span>
              ) : null}
            </li>
          ))}
        </ul>

        {(order.gstTotal > 0 || order.subtotal != null) && (
          <div className="space-y-1 rounded-xl bg-slate-50 p-3 text-xs text-slate-600 sm:p-3.5">
            <div className="flex justify-between">
              <span>Subtotal (before GST)</span>
              <span>{money(order.subtotal)}</span>
            </div>
            {order.gstTotal > 0 && (
              <div className="flex justify-between">
                <span>GST</span>
                <span>{money(order.gstTotal)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>Shipping</span>
              <span>{order.shipping ? money(order.shipping) : 'Free'}</span>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold text-slate-900">
              <span>Total</span>
              <span>{money(order.total)}</span>
            </div>
          </div>
        )}
      </div>

      {order.tshirtSize && (
        <div className="flex items-center justify-between rounded-xl border border-indigo-100 bg-indigo-50/70 px-3.5 py-2.5 text-xs">
          <span className="font-semibold text-indigo-900">T-Shirt Size</span>
          <span className="rounded-lg bg-white px-2.5 py-0.5 font-extrabold text-indigo-800 border border-indigo-200">{order.tshirtSize}</span>
        </div>
      )}

      <p className="text-xs leading-5 text-slate-600 sm:text-sm">
        <span className="font-semibold text-slate-800">Ship to:</span> {order.recipient.name}, {order.recipient.house},{' '}
        {order.recipient.city}, {order.recipient.state} {order.recipient.pincode}
      </p>

      {order.trackingNumber && (
        <p className="rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-medium text-[#0D47A1]">
          Courier: {order.courier || '—'} · Tracking: {order.trackingNumber}
        </p>
      )}

      {(order.idCardPhotoUrl || isQualifyingPaid) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50/50 p-3">
          <div className="flex min-w-0 items-center gap-3">
            {idPhoto ? (
              <img
                src={resolveMediaUrl(idPhoto)}
                alt="ID card photo"
                className="h-11 w-11 shrink-0 rounded-lg border border-blue-200 bg-white object-cover"
              />
            ) : (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-white text-[#0D47A1]">
                <IdCard size={20} />
              </div>
            )}
            <div className="min-w-0 text-xs">
              <p className="font-bold text-[#0D47A1]">Partner ID Card</p>
              <p className="truncate text-slate-500">
                {order.idCardPhotoUrl ? 'Custom photo attached' : idPhoto ? 'Using profile photo' : 'Auto-filled from profile'}
              </p>
            </div>
          </div>
          {isQualifyingPaid && (
            <button
              type="button"
              onClick={() => setShowIdCard(true)}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0D47A1] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#09377E] sm:w-auto"
            >
              <IdCard size={14} />
              View Digital ID Card
            </button>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-700">
          {error}
        </p>
      )}

      {order.paymentStatus === 'Pending' && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            disabled={busy}
            className={`${buttonClass} w-full sm:w-auto`}
            onClick={() =>
              run(async () => {
                const result = await apiRequest(path, { auth: true });
                await payWithRazorpay({
                  razorpay: result.razorpay,
                  verifyPath: `${path}/verify-payment`,
                  description: 'Provider kit order',
                  prefill: order.recipient,
                });
              })
            }
          >
            Complete payment
          </button>
          <button
            disabled={busy}
            className="text-xs font-semibold text-[#0D47A1] underline"
            onClick={() => run(() => apiRequest(`${path}/recover-payment`, { method: 'POST', auth: true }))}
          >
            Already paid? Check payment
          </button>
        </div>
      )}

      <details className="rounded-xl border border-slate-100 p-3 text-xs">
        <summary className="cursor-pointer font-semibold text-slate-700">Order updates &amp; delivery help</summary>
        {(order.events || []).length > 0 && (
          <ul className="mt-2.5 space-y-1.5 border-b border-slate-100 pb-3">
            {[...(order.events || [])].map((ev, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 text-slate-600">
                <span className="font-medium text-slate-800">{FRIENDLY_EVENT[ev.action] || label(ev.action)}</span>
                <span className="shrink-0 text-[10px] text-slate-400">
                  {ev.at
                    ? new Date(ev.at).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
        <form
          className="mt-3 space-y-2"
          onSubmit={e => {
            e.preventDefault();
            run(async () => {
              await apiRequest(`${path}/help`, { method: 'POST', auth: true, body: { reason: help } });
              setHelp('');
            });
          }}
        >
          <Field title="Describe your delivery issue">
            <textarea className={inputClass} required minLength={3} value={help} onChange={e => setHelp(e.target.value)} />
          </Field>
          <button disabled={busy} className={buttonClass}>
            Request help
          </button>
        </form>
      </details>

      <PartnerIdCardModal
        open={showIdCard}
        onClose={() => setShowIdCard(false)}
        card={{
          name: providerInfo?.name || user?.name,
          humanId: providerInfo?.humanId,
          phone: providerInfo?.phone || user?.phone,
          city: providerInfo?.city || order.recipient?.city,
          state: order.recipient?.state,
          district: order.recipient?.city || providerInfo?.city,
          photoUrl: idPhoto,
          issuedAt: order.createdAt,
          status: ['Delivered', 'ReceiptVerified'].includes(order.status) ? 'Verified' : 'Authorized',
        }}
      />
    </article>
  );
}

export default function KitShop() {
  const { user } = useAuth();
  const { hash } = useLocation();
  const [kits, setKits] = useState([]);
  const [orders, setOrders] = useState([]);
  const [canBuy, setCanBuy] = useState(false);
  const [journeyInfo, setJourneyInfo] = useState(null);
  const [providerInfo, setProviderInfo] = useState(null);
  const [idCardPhotoUrl, setIdCardPhotoUrl] = useState('');
  const [tshirtSize, setTshirtSize] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState(hash === '#kit-orders' ? 'orders' : 'shop');
  const tabPicked = useRef(hash === '#kit-orders');
  const [showCheckout, setShowCheckout] = useState(false);
  const [quantities, setQuantities] = useState({});
  const [recipient, setRecipient] = useState({
    name: user?.name || '',
    phone: user?.phone || '',
    house: '',
    landmark: '',
    city: '',
    state: '',
    pincode: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const checkoutLock = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const [catalog, history, journey] = await Promise.all([
        apiRequest('/service-provider/kits', { auth: true }),
        apiRequest('/service-provider/kits/orders', { auth: true }),
        apiRequest('/service-provider/onboarding', { auth: true }),
      ]);
      setKits(catalog);
      setQuantities(current =>
        Object.fromEntries(catalog.map(k => [k.id, Math.min(current[k.id] || 0, k.stock, 20)])),
      );
      setOrders(history);
      setCanBuy(journey.canBuyKits);
      setJourneyInfo(journey);
      setProviderInfo(journey.provider || null);
      setError('');
      if (!tabPicked.current) {
        tabPicked.current = true;
        if (history.some(o => o.paymentStatus === 'Paid')) setTab('orders');
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, [refresh]);

  const qualifyingOrders = orders.filter(
    o => o.paymentStatus === 'Paid' && o.items?.some(i => i.qualifiesForOnboarding),
  );
  const hasPaidQualifyingKit = qualifyingOrders.length > 0;
  const hasDeliveredQualifyingKit = qualifyingOrders.some(o => ['Delivered', 'ReceiptVerified'].includes(o.status));
  const isApproved =
    journeyInfo?.onboarding?.state === 'APPROVED' || journeyInfo?.eligibility?.onboardingState === 'APPROVED';

  const selected = kits.filter(k => quantities[k.id] > 0);
  const hasQualifyingKit = selected.some(k => k.qualifiesForOnboarding);
  const needsTshirtSize = selected.some(k => k.requiresTshirtSize);
  const cardPhoto = idCardPhotoUrl || providerInfo?.avatar || '';
  const taxes = selected.map(k => lineTax(k, quantities[k.id]));
  const subtotal = round2(taxes.reduce((sum, t) => sum + t.base, 0));
  const gstTotal = round2(taxes.reduce((sum, t) => sum + t.gst, 0));
  const shipping = round2(selected.reduce((sum, k) => sum + k.shippingCharge * quantities[k.id], 0));
  const grandTotal = round2(subtotal + gstTotal + shipping);
  const itemCount = selected.reduce((sum, kit) => sum + quantities[kit.id], 0);

  async function handleIdPhotoUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setError('');
    try {
      const url = await uploadImage(file);
      setIdCardPhotoUrl(url);
    } catch (err) {
      setError(err.message);
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  }

  function setQuantity(kit, quantity) {
    if (busy || !canBuy) return;
    const value = Math.max(0, Math.min(20, kit.stock, Math.trunc(Number(quantity) || 0)));
    setQuantities(current => ({ ...current, [kit.id]: value }));
    setMessage('');
  }

  const checkoutSection = useRef(null);
  function proceedToCheckout() {
    setShowCheckout(true);
    requestAnimationFrame(() => checkoutSection.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  async function checkout(e) {
    e.preventDefault();
    if (checkoutLock.current || !selected.length || !canBuy) return;
    if (needsTshirtSize && !tshirtSize) {
      setError('Please select your T-shirt size before proceeding to payment.');
      return;
    }
    checkoutLock.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const payload = {
        items: selected.map(k => ({ kit: k.id, quantity: quantities[k.id] })),
        recipient,
        ...(idCardPhotoUrl ? { idCardPhotoUrl } : {}),
        ...(needsTshirtSize && tshirtSize ? { tshirtSize } : {}),
      };
      const fingerprint = JSON.stringify(payload);
      const storageKey = `provider-kit-checkout-${user.id}`;
      let cached;
      try {
        cached = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
      } catch {
        /* Start a new attempt if storage is corrupt. */
      }
      const checkoutKey = cached?.fingerprint === fingerprint ? cached.key : crypto.randomUUID();
      sessionStorage.setItem(storageKey, JSON.stringify({ key: checkoutKey, fingerprint }));
      const result = await apiRequest('/service-provider/kits/orders', {
        method: 'POST',
        auth: true,
        body: { ...payload, checkoutKey },
      });
      if (result.order.paymentStatus === 'Failed') {
        sessionStorage.removeItem(storageKey);
        throw new Error('The checkout expired. Submit again to start a new payment.');
      }
      if (result.order.paymentStatus !== 'Paid') {
        await payWithRazorpay({
          razorpay: result.razorpay,
          verifyPath: `/service-provider/kits/orders/${result.order.id}/verify-payment`,
          description: 'Nigam Care provider kits',
          prefill: recipient,
        });
      }
      sessionStorage.removeItem(storageKey);
      setQuantities({});
      setIdCardPhotoUrl('');
      setTshirtSize('');
      setShowCheckout(false);
      setTab('orders');
      setMessage('Payment confirmed. Your onboarding continues right away — jobs will unlock once NCC marks your kit as delivered.');
    } catch (err) {
      setError(err.message);
    } finally {
      await refresh();
      checkoutLock.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#F5F7FB] text-slate-900 pb-20 lg:pb-10">
      <div className="mx-auto max-w-5xl space-y-5 px-4 py-5 sm:space-y-6 sm:px-6 sm:py-7 lg:px-8">
        {/* Compact Header */}
        <section className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <Link
              className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-[#0D47A1]"
              to={isApproved ? '/service-provider/dashboard' : '/service-provider/onboarding'}
            >
              <ArrowLeft size={15} />
              {isApproved ? 'Back to dashboard' : 'My onboarding'}
            </Link>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Partner kits</h1>
            <p className="mt-1 text-xs text-slate-500 sm:text-sm">
              Track your joining kit, Digital ID card, or order extra tools.
            </p>
          </div>
          {itemCount > 0 && (
            <button
              type="button"
              onClick={() => setTab('shop')}
              className="inline-flex items-center gap-2 rounded-full bg-blue-50 px-4 py-2 text-xs font-bold text-[#0D47A1] sm:text-sm"
            >
              <ShoppingCart size={16} />
              Cart
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#0D47A1] px-1 text-[11px] text-white">
                {itemCount}
              </span>
            </button>
          )}
        </section>

        {/* Smart Status Banner */}
        {!hasPaidQualifyingKit ? (
          <div className="flex items-start gap-3 rounded-2xl border border-blue-100 bg-blue-50/70 p-4 text-xs leading-5 text-blue-950 sm:text-sm">
            <ShieldCheck className="mt-0.5 shrink-0 text-[#0D47A1]" size={20} />
            <p>
              <strong>Step 3 of your onboarding.</strong> Order your qualifying joining kit — once paid, your onboarding continues immediately while shipping happens. Jobs unlock as soon as NCC marks your kit as delivered.
            </p>
          </div>
        ) : hasDeliveredQualifyingKit ? (
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 text-xs text-emerald-950 sm:flex-row sm:items-center sm:text-sm">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-600" size={19} />
              <p>
                <strong>Qualifying joining kit delivered.</strong>{' '}
                {isApproved ? 'You can now go online and accept jobs.' : 'Return to My onboarding to finish your remaining steps.'}
              </p>
            </div>
            <Link
              to={isApproved ? '/service-provider/dashboard' : '/service-provider/onboarding'}
              className="inline-flex shrink-0 items-center justify-center rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800"
            >
              {isApproved ? 'Go to Dashboard' : 'My onboarding'}
            </Link>
          </div>
        ) : (
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-blue-100 bg-blue-50/70 p-4 text-xs text-blue-950 sm:flex-row sm:items-center sm:text-sm">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 shrink-0 text-[#0D47A1]" size={19} />
              <p>
                <strong>Qualifying kit ordered!</strong>{' '}
                {isApproved
                  ? 'Your application is approved — jobs unlock automatically once NCC marks your kit as delivered.'
                  : 'Next step: complete your skill test while your kit is on the way.'}
              </p>
            </div>
            <Link
              to={isApproved ? '/service-provider/dashboard' : '/service-provider/skills-certifications'}
              className="inline-flex shrink-0 items-center justify-center rounded-xl bg-[#0D47A1] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#09377E]"
            >
              {isApproved ? 'Go to Dashboard' : 'Take skill test →'}
            </Link>
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-700 sm:text-sm">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 p-3.5 text-xs text-green-800 sm:text-sm">
            <CheckCircle2 size={18} className="shrink-0" />
            {message}
          </p>
        )}
        {!loading && !canBuy && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 sm:text-sm">
            You can order your kit once NCC has verified your E-KYC.
          </p>
        )}
        {!loading && canBuy && providerInfo && !providerInfo.cityId && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 sm:text-sm">
            <strong>Note:</strong> Your city{providerInfo.city ? ` (${providerInfo.city})` : ''} isn&apos;t live yet. You can complete onboarding and order your kit now — jobs will unlock automatically once NCC launches in your city and your kit is delivered.
          </p>
        )}

        {/* Clean 2-Tab Bar */}
        <div className="flex w-full rounded-2xl border border-slate-200 bg-white p-1 shadow-xs sm:w-fit">
          <button
            type="button"
            onClick={() => setTab('orders')}
            className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors sm:flex-none sm:text-sm ${
              tab === 'orders' ? 'bg-[#0D47A1] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Package size={15} />
            My orders
            <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${tab === 'orders' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
              {orders.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab('shop')}
            className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors sm:flex-none sm:text-sm ${
              tab === 'shop' ? 'bg-[#0D47A1] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <ShoppingBag size={15} />
            Shop kits
            {itemCount > 0 && (
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${tab === 'shop' ? 'bg-white/20 text-white' : 'bg-blue-50 text-[#0D47A1]'}`}>
                {itemCount}
              </span>
            )}
          </button>
        </div>

        {/* TAB: MY ORDERS */}
        {tab === 'orders' && (
          <section id="kit-orders" className="space-y-4">
            {loading && <p className="text-sm text-slate-500">Loading your orders…</p>}
            {!loading && orders.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center sm:p-10">
                <Package className="mx-auto mb-3 text-slate-300" size={34} />
                <p className="text-sm font-bold text-slate-700">No orders yet</p>
                <p className="mt-1 text-xs text-slate-500">Order your joining kit from the Shop kits tab to get started.</p>
                <button type="button" onClick={() => setTab('shop')} className={`${buttonClass} mt-4`}>
                  Browse kits
                </button>
              </div>
            )}
            <div className={`grid gap-4 ${orders.length > 1 ? 'md:grid-cols-2' : 'max-w-2xl'}`}>
              {orders.map(order => (
                <KitOrder key={order.id} order={order} refresh={refresh} providerInfo={providerInfo} user={user} />
              ))}
            </div>
          </section>
        )}

        {/* TAB: SHOP KITS */}
        {tab === 'shop' && (
          <div className="space-y-6">
            <div className={`grid items-start gap-6 ${selected.length > 0 ? 'lg:grid-cols-[minmax(0,1fr)_320px]' : ''}`}>
              <section
                aria-label="Available partner kits"
                className={`grid min-w-0 gap-5 ${
                  kits.length === 1 ? 'max-w-md' : 'sm:grid-cols-2'
                }`}
              >
                {loading && <p className="text-sm text-slate-500">Loading partner kits…</p>}
                {!loading && kits.length === 0 && (
                  <div className="col-span-full rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
                    <Package className="mx-auto mb-3 text-slate-300" size={36} />
                    <h2 className="font-bold">Kits are coming soon</h2>
                    <p className="mt-2 text-sm text-slate-500">Contact your area manager for availability.</p>
                  </div>
                )}
                {kits.map(k => {
                  const quantity = quantities[k.id] || 0;
                  const limit = Math.min(20, k.stock);
                  return (
                    <article
                      key={k.id}
                      className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md"
                    >
                      <div
                        className={`relative flex h-40 items-center justify-center p-5 sm:h-44 ${
                          k.qualifiesForOnboarding
                            ? 'bg-gradient-to-br from-blue-50 to-indigo-100/70'
                            : 'bg-gradient-to-br from-slate-50 to-slate-100'
                        }`}
                      >
                        {k.imageUrl ? (
                          <img className="h-full w-full object-contain" src={resolveMediaUrl(k.imageUrl)} alt={k.name} />
                        ) : (
                          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/90 text-[#0D47A1] shadow-sm sm:h-20 sm:w-20 sm:rounded-3xl">
                            <Package size={38} strokeWidth={1.4} />
                          </div>
                        )}
                        {quantity > 0 && (
                          <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-bold text-[#0D47A1] shadow-sm">
                            <Check size={12} /> {quantity} in cart
                          </span>
                        )}
                      </div>
                      <div className="flex flex-1 flex-col p-4 sm:p-5">
                        <span
                          className={`mb-2.5 inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-bold ${
                            k.qualifiesForOnboarding ? 'bg-blue-50 text-[#0D47A1]' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {k.qualifiesForOnboarding && <ShieldCheck size={12} />}
                          {k.qualifiesForOnboarding ? 'Qualifying onboarding kit' : 'Optional kit'}
                        </span>
                        <h2 className="text-base font-bold leading-snug tracking-tight sm:text-lg">{k.name}</h2>
                        <p className="mt-1.5 text-xs leading-5 text-slate-500 sm:text-sm sm:leading-6">{k.description}</p>
                        {k.contents.length > 0 && (
                          <div className="mt-4">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Inside the kit</p>
                            <ul className="mt-2 space-y-1.5">
                              {k.contents.map(item => (
                                <li key={item} className="flex items-start gap-2 text-xs leading-5 text-slate-600">
                                  <Check size={13} className="mt-1 shrink-0 text-[#0D47A1]" />
                                  {item}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        <div className="mt-auto pt-5">
                          <div className="flex flex-wrap items-end justify-between gap-2">
                            <div>
                              <p className="text-2xl font-extrabold tracking-tight">{money(k.price)}</p>
                              <p className="mt-1 text-xs text-slate-400">
                                {k.gstInclusive !== false
                                  ? `Incl. ${k.gstPercent ?? 18}% GST`
                                  : `+ ${k.gstPercent ?? 18}% GST`}{' '}
                                · {k.shippingCharge ? `${money(k.shippingCharge)} shipping` : 'Free shipping'}
                              </p>
                            </div>
                            <span className={`text-xs font-medium ${k.stock > 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                              {k.stock > 0 ? `${k.stock} in stock` : 'Out of stock'}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={!canBuy || busy || quantity >= limit}
                            onClick={() => setQuantity(k, quantity + 1)}
                            aria-label={`Add ${k.name} to cart`}
                            className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#0D47A1] px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-[#09377E] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                          >
                            <ShoppingCart size={17} />
                            {k.stock === 0 ? 'Out of stock' : quantity >= limit ? 'Maximum added' : quantity > 0 ? 'Add another' : 'Add to cart'}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </section>

              {/* Cart only renders once at least 1 item is added */}
              {selected.length > 0 && (
                <aside id="kit-cart" aria-label="Your cart" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:sticky lg:top-24">
                  <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                    <h2 className="flex items-center gap-2 font-bold">
                      <ShoppingBag size={18} className="text-[#0D47A1]" /> Your cart
                    </h2>
                    <span className="text-xs text-slate-400">
                      {itemCount} {itemCount === 1 ? 'item' : 'items'}
                    </span>
                  </div>
                  <ul className="divide-y divide-slate-100 px-5">
                    {selected.map(k => (
                      <li key={k.id} className="py-4">
                        <div className="flex items-start justify-between gap-3">
                          <p className="text-sm font-semibold leading-5">{k.name}</p>
                          <button
                            type="button"
                            aria-label={`Remove ${k.name} from cart`}
                            disabled={busy}
                            onClick={() => setQuantity(k, 0)}
                            className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-50"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-2">
                          <div className="flex h-9 items-center rounded-lg border border-slate-200">
                            <button
                              type="button"
                              aria-label={`Decrease quantity of ${k.name}`}
                              disabled={busy}
                              onClick={() => setQuantity(k, quantities[k.id] - 1)}
                              className="px-2.5 text-slate-500 hover:text-[#0D47A1] disabled:opacity-50"
                            >
                              <Minus size={13} />
                            </button>
                            <input
                              aria-label={`Quantity — ${k.name}`}
                              type="number"
                              min="0"
                              max={Math.min(20, k.stock)}
                              step="1"
                              disabled={busy}
                              value={quantities[k.id]}
                              onChange={e => setQuantity(k, e.target.value)}
                              className="h-full w-10 border-x border-slate-200 bg-transparent text-center text-xs font-bold outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                            />
                            <button
                              type="button"
                              aria-label={`Increase quantity of ${k.name}`}
                              disabled={busy || quantities[k.id] >= Math.min(20, k.stock)}
                              onClick={() => setQuantity(k, quantities[k.id] + 1)}
                              className="px-2.5 text-slate-500 hover:text-[#0D47A1] disabled:opacity-30"
                            >
                              <Plus size={13} />
                            </button>
                          </div>
                          <strong className="text-sm">{money(k.price * quantities[k.id])}</strong>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <div className="space-y-2.5 border-t border-slate-100 bg-slate-50/60 p-5">
                    <div className="flex justify-between text-sm text-slate-500">
                      <span>Subtotal (before GST)</span>
                      <span>{money(subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-sm text-slate-500">
                      <span>GST</span>
                      <span>{money(gstTotal)}</span>
                    </div>
                    <div className="flex justify-between text-sm text-slate-500">
                      <span>Shipping</span>
                      <span className={shipping === 0 ? 'text-emerald-700' : ''}>{shipping ? money(shipping) : 'Free'}</span>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-3 font-bold">
                      <span>Total</span>
                      <span data-testid="cart-total">{money(grandTotal)}</span>
                    </div>
                    <p className="text-[11px] text-slate-400">Flat shipping is added after GST.</p>
                    <button
                      type="button"
                      disabled={busy || !canBuy}
                      onClick={proceedToCheckout}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0D47A1] px-4 py-3 text-sm font-bold text-white hover:bg-[#09377E] disabled:opacity-50"
                    >
                      Continue to checkout <ArrowRight size={16} />
                    </button>
                  </div>
                </aside>
              )}
            </div>

            {canBuy && showCheckout && selected.length > 0 && (
              <section ref={checkoutSection} className="scroll-mt-24">
                <form onSubmit={checkout} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="border-b border-slate-100 px-4 py-4 sm:px-7 sm:py-5">
                    <h2 className="flex items-center gap-2 text-base font-bold sm:text-lg">
                      <Truck size={20} className="text-[#0D47A1]" /> Shipping and checkout
                    </h2>
                    <p className="mt-1 text-xs text-slate-500 sm:text-sm">Tell us where to deliver your kits.</p>
                  </div>
                  <div className="space-y-5 p-4 sm:space-y-6 sm:p-7">
                    {needsTshirtSize && (
                      <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4">
                        <p className="text-xs font-extrabold text-indigo-950">
                          Select your T-shirt size <span className="text-red-500">*</span>
                        </p>
                        <p className="mt-0.5 text-[11px] text-indigo-800/80">
                          Required for packing your uniform T-shirt. Approximate chest size shown below each size.
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="T-shirt size">
                          {TSHIRT_SIZE_OPTIONS.map(([sz, chest]) => {
                            const active = tshirtSize === sz;
                            return (
                              <button
                                key={sz}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                onClick={() => { setTshirtSize(sz); setError(''); }}
                                className={`min-w-[60px] rounded-xl border px-3 py-2 text-center transition cursor-pointer ${
                                  active
                                    ? 'border-[#0D47A1] bg-[#0D47A1] text-white shadow-xs'
                                    : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300'
                                }`}
                              >
                                <span className="block text-xs font-extrabold leading-none">{sz}</span>
                                <span className={`mt-1 block text-[10px] font-semibold leading-none ${active ? 'text-blue-100' : 'text-slate-400'}`}>{chest}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {hasQualifyingKit && (
                      <div className="rounded-2xl border border-blue-100 bg-gradient-to-br from-blue-50 to-white p-4">
                        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                          <div className="flex min-w-0 items-center gap-3.5">
                            <div className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-[#0D47A1]/20 bg-white sm:h-16 sm:w-16">
                              {cardPhoto ? (
                                <img src={resolveMediaUrl(cardPhoto)} alt="ID card preview" className="h-full w-full object-cover" />
                              ) : (
                                <User size={26} className="text-slate-400" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#0D47A1]">
                                <IdCard size={13} /> Partner ID card preview
                              </p>
                              <p className="mt-0.5 truncate text-sm font-bold text-slate-900">
                                {providerInfo?.name || user?.name || 'Partner'}
                              </p>
                              <p className="truncate text-xs text-slate-500">
                                {providerInfo?.humanId || 'NCC Partner'} · {providerInfo?.phone || user?.phone}
                                {providerInfo?.city ? ` · ${providerInfo.city}` : ''}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <label className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs font-bold text-[#0D47A1] hover:bg-blue-50 sm:w-auto">
                              <Camera size={14} />
                              {uploadingPhoto ? 'Uploading…' : idCardPhotoUrl ? 'Change ID photo' : 'Upload new ID photo'}
                              <input type="file" accept="image/*" className="hidden" disabled={uploadingPhoto || busy} onChange={handleIdPhotoUpload} />
                            </label>
                            {idCardPhotoUrl && (
                              <button
                                type="button"
                                onClick={() => setIdCardPhotoUrl('')}
                                className="text-xs font-semibold text-slate-500 hover:text-red-600"
                              >
                                Reset
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="mt-3 text-xs text-slate-500">
                          Your ID card is auto-filled from your verified details. Upload a new photo above if you want a different photo printed on it (optional).
                        </p>
                      </div>
                    )}

                    <div className="grid gap-4 sm:grid-cols-2">
                      {Object.keys(recipient).map(field => (
                        <div key={field} className={field === 'house' ? 'sm:col-span-2' : ''}>
                          <Field
                            title={
                              {
                                name: 'Recipient name',
                                phone: 'Shipping phone',
                                house: 'House / street address',
                                landmark: 'Landmark (optional)',
                                city: 'Shipping city',
                                state: 'Shipping state',
                                pincode: 'Pincode',
                              }[field]
                            }
                          >
                            <input
                              className={`${inputClass} min-w-0 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100`}
                              disabled={busy}
                              required={field !== 'landmark'}
                              value={recipient[field]}
                              type={field === 'phone' ? 'tel' : 'text'}
                              inputMode={['phone', 'pincode'].includes(field) ? 'numeric' : undefined}
                              pattern={field === 'phone' ? '[0-9]{10}' : field === 'pincode' ? '[0-9]{6}' : undefined}
                              maxLength={field === 'phone' ? 10 : field === 'pincode' ? 6 : undefined}
                              onChange={e => setRecipient({ ...recipient, [field]: e.target.value })}
                            />
                          </Field>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-col justify-between gap-4 rounded-xl bg-slate-50 p-4 sm:flex-row sm:items-center">
                      <div>
                        <p className="text-xs text-slate-500">
                          {itemCount} {itemCount === 1 ? 'item' : 'items'} · GST {money(gstTotal)} ·{' '}
                          {shipping ? `${money(shipping)} shipping` : 'Free shipping'}
                        </p>
                        <p className="mt-1 text-xl font-extrabold">{money(grandTotal)}</p>
                      </div>
                      <button
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0D47A1] px-6 py-3 text-sm font-bold text-white hover:bg-[#09377E] disabled:opacity-50 sm:w-auto"
                        disabled={busy || uploadingPhoto}
                      >
                        <ShieldCheck size={17} />
                        {busy ? 'Preparing payment…' : 'Pay for kits'}
                      </button>
                    </div>
                  </div>
                </form>
              </section>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, IdCard, Package, RefreshCw, Search, Truck, X, CheckCircle2 } from 'lucide-react';
import { apiRequest, resolveMediaUrl } from '../../lib/apiClient';
import { useAuth } from '../../context/AuthContext';
import AdminFrame from '../../components/provider-onboarding/AdminFrame';
import { PartnerIdCardModal } from '../../components/provider-onboarding/PartnerIdCard';
import { buttonClass, inputClass, secondaryButtonClass, Field, Timeline, money, label, StatusBadge } from '../../components/provider-onboarding/shared';

const TABS = [
  { id: 'all', label: 'All' },
  { id: 'to_pack', label: 'To pack', match: o => o.status === 'Processing' && o.paymentStatus === 'Paid' },
  { id: 'ready', label: 'Ready to ship', match: o => o.status === 'Packed' && o.paymentStatus === 'Paid' },
  { id: 'in_delivery', label: 'In delivery', match: o => o.status === 'Shipped' },
  { id: 'delivered', label: 'Delivered', match: o => ['Delivered', 'ReceiptVerified'].includes(o.status) },
  { id: 'closed', label: 'Cancelled / Failed', match: o => ['Cancelled', 'Returned'].includes(o.status) || o.paymentStatus === 'Failed' },
];

const NEXT_STATUS = { Processing: 'Packed', Packed: 'Shipped', Shipped: 'Delivered' };

function statusTone(status) {
  if (['Delivered', 'ReceiptVerified'].includes(status)) return 'green';
  if (['Processing', 'Packed', 'Shipped'].includes(status)) return 'blue';
  if (['Cancelled', 'Returned'].includes(status)) return 'red';
  return 'slate';
}

function OrderDrawer({ order, onClose, refresh, canFulfil, canRefundOrException }) {
  const [courier, setCourier] = useState(order.courier || '');
  const [tracking, setTracking] = useState(order.trackingNumber || '');
  const [exception, setException] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [showIdCard, setShowIdCard] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const path = `/super-admin/provider-kit-orders/${order.id}`;
  const next = NEXT_STATUS[order.status];
  const idPhoto = order.idCardPhotoUrl || order.serviceProvider?.avatar || '';
  const hasQualifying = order.items?.some(i => i.qualifiesForOnboarding);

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
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-xs" role="dialog" aria-modal="true" aria-labelledby="kit-drawer-title" onClick={onClose}>
      <aside className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Kit Order Details</p>
            <h2 id="kit-drawer-title" className="mt-0.5 truncate text-lg font-extrabold text-slate-900">{order.humanId}</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {order.serviceProvider?.name || 'Provider'}
              {order.serviceProvider?.humanId ? ` · ${order.serviceProvider.humanId}` : ''}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close details" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <StatusBadge tone={statusTone(order.status)}>{label(order.status)}</StatusBadge>
              <StatusBadge tone={order.paymentStatus === 'Paid' ? 'green' : 'amber'}>Payment {label(order.paymentStatus)}</StatusBadge>
            </div>
            <p className="text-xl font-extrabold text-slate-900">{money(order.total)}</p>
          </div>

          {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</p>}

          {hasQualifying && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50/60 p-3.5 text-xs">
              <div className="flex items-center gap-3 min-w-0">
                {idPhoto ? (
                  <img src={resolveMediaUrl(idPhoto)} alt="ID card photo" className="h-14 w-14 shrink-0 rounded-xl border border-blue-200 bg-white object-cover" />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-white text-[#0D47A1]">
                    <IdCard size={22} />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="font-bold text-[#0D47A1]">Partner ID Card</p>
                  <p className="mt-0.5 text-slate-600">{order.idCardPhotoUrl ? 'Custom photo uploaded at checkout' : idPhoto ? 'Using partner profile photo' : 'No photo uploaded yet'}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIdCard(true)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#0D47A1] px-3 py-2 text-xs font-bold text-white hover:bg-[#09377E]"
              >
                <IdCard size={13} />
                Preview / Print ID Card
              </button>
            </div>
          )}

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Items</p>
              {order.tshirtSize && (
                <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                  T-Shirt Size: {order.tshirtSize}
                </span>
              )}
            </div>
            <ul className="mt-2 space-y-1.5 text-xs text-slate-700">
              {order.items.map(i => (
                <li key={i.kit} className="flex items-center justify-between gap-2">
                  <span>{i.name} × {i.quantity}{i.qualifiesForOnboarding ? ' · Qualifying' : ''}</span>
                  <span className="font-semibold">{money((i.price || 0) * i.quantity)}</span>
                </li>
              ))}
            </ul>
            {(order.gstTotal > 0 || order.subtotal != null) && (
              <div className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-xs text-slate-600">
                <div className="flex justify-between"><span>Subtotal (before GST)</span><span>{money(order.subtotal)}</span></div>
                {order.gstTotal > 0 && <div className="flex justify-between"><span>GST</span><span>{money(order.gstTotal)}</span></div>}
                <div className="flex justify-between"><span>Shipping</span><span>{order.shipping ? money(order.shipping) : 'Free'}</span></div>
                <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold text-slate-900"><span>Total</span><span>{money(order.total)}</span></div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200/80 p-4 text-xs leading-6 text-slate-600">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Shipping Address</p>
            <p className="mt-1.5">
              <strong className="text-slate-800">{order.recipient.name}</strong> · {order.recipient.phone}<br />
              {order.recipient.house}{order.recipient.landmark ? `, ${order.recipient.landmark}` : ''}<br />
              {order.recipient.city}, {order.recipient.state} {order.recipient.pincode}
            </p>
            {order.trackingNumber && (
              <p className="mt-2 rounded-lg bg-blue-50 px-3 py-1.5 font-medium text-[#0D47A1]">
                Courier: {order.courier} · Tracking: {order.trackingNumber}
              </p>
            )}
          </div>

          {next && order.paymentStatus === 'Paid' && (
            canFulfil ? (
              <form
                onSubmit={e => {
                  e.preventDefault();
                  run(async () => {
                    await apiRequest(`${path}/fulfil`, {
                      method: 'POST',
                      auth: true,
                      body: {
                        status: next,
                        ...(next === 'Shipped'
                          ? {
                              ...(courier.trim() ? { courier: courier.trim() } : {}),
                              ...(tracking.trim() ? { trackingNumber: tracking.trim() } : {}),
                            }
                          : {}),
                      },
                    });
                  });
                }}
                className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-4"
              >
                <p className="text-xs font-bold text-[#0D47A1]">Next step: Mark {next}</p>
                {next === 'Delivered' && (
                  <p className="text-xs text-slate-600">Marking Delivered unlocks jobs automatically for an approved partner.</p>
                )}
                {next === 'Shipped' && (
                  <>
                    <p className="text-xs text-slate-500">Courier &amp; tracking are optional (leave blank for local/hand delivery).</p>
                    <Field title="Courier (optional)">
                      <input className={inputClass} value={courier} onChange={e => setCourier(e.target.value)} placeholder="e.g. Delhivery" />
                    </Field>
                    <Field title="Tracking number (optional)">
                      <input className={inputClass} value={tracking} onChange={e => setTracking(e.target.value)} placeholder="e.g. TRK123456" />
                    </Field>
                  </>
                )}
                <button className={`${buttonClass} w-full`} disabled={busy}>
                  {busy ? 'Updating…' : `Mark ${next}`}
                </button>
              </form>
            ) : (
              <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                View-only access. Ask a Super Admin to grant Fulfill permission to update delivery status.
              </p>
            )
          )}

          {canRefundOrException && ['Shipped', 'Delivered'].includes(order.status) && (
            <details className="rounded-xl border border-slate-200 p-4 text-xs">
              <summary className="cursor-pointer font-semibold text-slate-700">Receipt verification exception</summary>
              <p className="mt-2 text-slate-500">Use only if recording verified receipt manually with evidence. Audited.</p>
              <form className="mt-3 space-y-2" onSubmit={e => { e.preventDefault(); run(() => apiRequest(`${path}/receipt-exception`, { method: 'POST', auth: true, body: { exceptionReason: exception } })); }}>
                <Field title="Verification evidence and reason">
                  <textarea className={inputClass} minLength={3} required value={exception} onChange={e => setException(e.target.value)} />
                </Field>
                <button className={secondaryButtonClass} disabled={busy}>Record verified receipt</button>
              </form>
            </details>
          )}

          {canRefundOrException && ['Paid', 'PaymentReview'].includes(order.paymentStatus) && (
            <details className="rounded-xl border border-slate-200 p-4 text-xs">
              <summary className="cursor-pointer font-semibold text-red-700">Cancel / return and refund</summary>
              <p className="mt-2 text-slate-500">Refunds the full order amount. Refunding the only qualifying kit blocks new jobs.</p>
              <form className="mt-3 space-y-2" onSubmit={e => { e.preventDefault(); run(() => apiRequest(`${path}/refund`, { method: 'POST', auth: true, body: { reason: refundReason } })); }}>
                <Field title="Refund reason">
                  <textarea className={inputClass} required minLength={3} value={refundReason} onChange={e => setRefundReason(e.target.value)} />
                </Field>
                <button className="inline-flex items-center justify-center rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50" disabled={busy}>
                  Refund {money(order.total)}
                </button>
              </form>
            </details>
          )}

          {canRefundOrException && order.paymentStatus === 'RefundPending' && (
            <button className={buttonClass} disabled={busy} onClick={() => run(() => apiRequest(`${path}/recover-refund`, { method: 'POST', auth: true }))}>
              Check refund status
            </button>
          )}

          <details className="rounded-xl border border-slate-200 p-4 text-xs">
            <summary className="cursor-pointer font-semibold text-slate-700">Order events &amp; delivery help</summary>
            <div className="mt-3">
              <Timeline events={order.events} />
            </div>
          </details>
        </div>
      </aside>
      <PartnerIdCardModal
        open={showIdCard}
        onClose={() => setShowIdCard(false)}
        card={{
          name: order.serviceProvider?.name || order.recipient?.name,
          humanId: order.serviceProvider?.humanId,
          phone: order.serviceProvider?.phone || order.recipient?.phone,
          city: order.serviceProvider?.serviceCityName || order.recipient?.city,
          state: order.recipient?.state,
          district: order.recipient?.city || order.serviceProvider?.serviceCityName,
          photoUrl: idPhoto,
          issuedAt: order.createdAt,
          status: ['Delivered', 'ReceiptVerified'].includes(order.status) ? 'Verified' : 'Authorized',
        }}
      />
    </div>
  );
}

const PAGE_SIZE = 25;

export default function ProviderKitOrders({ joiningKitOnly = false }) {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'super_admin';
  const perms = user?.permissions || [];
  const canFulfil = isSuperAdmin || perms.includes('provider_kit_orders:manage') || perms.includes('joining_kit_orders:manage') || perms.includes('sp_onboarding:manage');
  const canRefundOrException = isSuperAdmin;

  const [orders, setOrders] = useState([]);
  const [kits, setKits] = useState([]);
  const [kitId, setKitId] = useState('');
  const [error, setError] = useState('');
  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ page: 1, limit: PAGE_SIZE, total: 0, totalPages: 1 });
  const [counts, setCounts] = useState({ all: 0, to_pack: 0, ready: 0, in_delivery: 0, delivered: 0, closed: 0 });
  const [selectedId, setSelectedId] = useState(null);

  useEffect(() => {
    if (joiningKitOnly) {
      setKits([]);
      setKitId('');
      return;
    }
    apiRequest('/super-admin/provider-kits', { auth: true })
      .then(list => setKits(Array.isArray(list) ? list : []))
      .catch(() => setKits([]));
  }, [joiningKitOnly]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const refresh = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
        tab,
        ...(joiningKitOnly ? { joiningKitOnly: 'true' } : {}),
        ...(!joiningKitOnly && kitId ? { kitId } : {}),
        ...(debouncedSearch ? { q: debouncedSearch } : {}),
      });
      const res = await apiRequest(`/super-admin/provider-kit-orders?${qs.toString()}`, { auth: true, envelope: true });
      const list = Array.isArray(res?.data) ? res.data : [];
      setOrders(list);
      if (res?.meta) {
        setMeta({
          page: res.meta.page || page,
          limit: res.meta.limit || PAGE_SIZE,
          total: res.meta.total ?? list.length,
          totalPages: res.meta.totalPages || 1,
        });
        if (res.meta.counts) setCounts(res.meta.counts);
      }
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [page, tab, kitId, debouncedSearch, joiningKitOnly]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, [refresh]);

  const selectTab = (nextTab) => {
    setTab(nextTab);
    setPage(1);
  };

  const filtered = orders;
  const selectedOrder = useMemo(() => orders.find(o => o.id === selectedId) || null, [orders, selectedId]);
  const rangeStart = meta.total === 0 ? 0 : (meta.page - 1) * meta.limit + 1;
  const rangeEnd = Math.min(meta.total, meta.page * meta.limit);

  return (
    <AdminFrame
      title={joiningKitOnly ? 'Joining kit orders' : 'Provider kit orders'}
      subtitle={joiningKitOnly ? 'Partner joining kit payment, packing, shipping and delivery' : 'Payment, packing, shipping and delivery'}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#0D47A1]">
            {joiningKitOnly ? 'Joining kit fulfillment' : 'Fulfillment desk'}
          </p>
          <h2 className="mt-1 text-2xl font-extrabold tracking-tight">
            {joiningKitOnly ? 'Partner joining kit orders' : 'Partner kit deliveries'}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            {joiningKitOnly
              ? 'Mandatory onboarding kit orders only. Click any order to view T-shirt size, ID card photo, shipping details and update status.'
              : 'Click any order to view ID card photo, GST breakup, shipping details and actions.'}
          </p>
        </div>
        <button onClick={refresh} className={secondaryButtonClass}>
          <RefreshCw size={15} />Refresh
        </button>
      </div>

      {/* Clickable Summary / Filter Tabs */}
      <div className="grid gap-3 sm:grid-cols-4">
        {[
          { id: 'to_pack', name: 'To pack', value: counts.to_pack || 0, icon: Package },
          { id: 'ready', name: 'Ready to ship', value: counts.ready || 0, icon: Truck },
          { id: 'in_delivery', name: 'In delivery', value: counts.in_delivery || 0, icon: Truck },
          { id: 'delivered', name: 'Delivered', value: counts.delivered || 0, icon: CheckCircle2 },
        ].map(item => (
          <button
            key={item.id}
            type="button"
            onClick={() => selectTab(tab === item.id ? 'all' : item.id)}
            className={`flex items-center gap-4 rounded-2xl border p-4 text-left shadow-sm transition-all ${
              tab === item.id
                ? 'border-[#0D47A1] bg-blue-50/70 ring-1 ring-[#0D47A1]/20'
                : 'border-slate-200 bg-white hover:border-blue-200'
            }`}
          >
            <item.icon size={20} className="shrink-0 text-[#0D47A1]" />
            <div>
              <p className="text-xs text-slate-500">{item.name}</p>
              <p className="mt-0.5 text-2xl font-extrabold text-slate-900">{item.value}</p>
            </div>
          </button>
        ))}
      </div>

      {/* Tabs + Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {TABS.map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => selectTab(t.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                tab === t.id
                  ? 'bg-[#0D47A1] text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {t.label} <span className="ml-1 opacity-75">{counts[t.id] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {!joiningKitOnly && (
            <select
              aria-label="Filter by kit"
              value={kitId}
              onChange={e => {
                setKitId(e.target.value);
                setPage(1);
              }}
              className={`${inputClass} w-full sm:w-56`}
            >
              <option value="">All kits</option>
              {kits.map(k => (
                <option key={k.id} value={k.id}>
                  {k.name}{k.isActive === false ? ' (Inactive)' : ''}
                </option>
              ))}
            </select>
          )}
          <div className="relative w-full sm:w-72">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search order ID, partner, phone, city…"
              className={`${inputClass} pl-9`}
            />
          </div>
        </div>
      </div>

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {/* Compact Fulfillment Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Partner</th>
                <th className="px-4 py-3">Kit</th>
                <th className="px-4 py-3">Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Payment</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-400">
                    {joiningKitOnly ? 'No joining kit orders match this filter.' : 'No kit orders match this filter.'}
                  </td>
                </tr>
              ) : (
                filtered.map(o => {
                  const next = NEXT_STATUS[o.status];
                  return (
                    <tr
                      key={o.id}
                      onClick={() => setSelectedId(o.id)}
                      className="cursor-pointer transition-colors hover:bg-blue-50/40"
                    >
                      <td className="px-4 py-3 font-bold text-slate-900">{o.humanId}</td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-800">{o.serviceProvider?.name || 'Provider'}</p>
                        <p className="text-xs text-slate-500">
                          {o.serviceProvider?.humanId || ''}{o.recipient?.city ? ` · ${o.recipient.city}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <div>{o.items?.map(i => `${i.name} × ${i.quantity}`).join(', ')}</div>
                        {o.tshirtSize && (
                          <span className="mt-1 inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                            T-Shirt: {o.tshirtSize}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-bold text-slate-900">{money(o.total)}</p>
                        {o.gstTotal > 0 && <p className="text-[11px] text-slate-400">GST {money(o.gstTotal)}</p>}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge tone={statusTone(o.status)}>{label(o.status)}</StatusBadge>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge tone={o.paymentStatus === 'Paid' ? 'green' : 'amber'}>{label(o.paymentStatus)}</StatusBadge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            setSelectedId(o.id);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-[#0D47A1] hover:border-blue-200 hover:bg-blue-50"
                        >
                          <Eye size={13} />
                          {canFulfil && next && o.paymentStatus === 'Paid' ? `Mark ${next}` : 'View'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {meta.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-600">
            <span>
              Showing <strong className="text-slate-900">{rangeStart}–{rangeEnd}</strong> of <strong className="text-slate-900">{meta.total}</strong> orders
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={meta.page <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Previous
              </button>
              <span className="font-semibold text-slate-700">
                Page {meta.page} of {meta.totalPages}
              </span>
              <button
                type="button"
                disabled={meta.page >= meta.totalPages}
                onClick={() => setPage(p => Math.min(meta.totalPages, p + 1))}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {selectedOrder && (
        <OrderDrawer
          order={selectedOrder}
          onClose={() => setSelectedId(null)}
          refresh={refresh}
          canFulfil={canFulfil}
          canRefundOrException={canRefundOrException}
        />
      )}
    </AdminFrame>
  );
}

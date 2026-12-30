import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { 
  ChevronLeft, Search, Filter, Wrench, Check, ShieldAlert, Wallet, ShoppingBag, Truck, History, Plus, Minus, Package, ShieldCheck
} from 'lucide-react';
import ServiceProviderBottomNav from '../../components/ServiceProviderBottomNav';
import AddDepositModal from '../../components/service-provider/AddDepositModal';
import FocClaimsTab from '../../components/service-provider/FocClaimsTab';
import { useTech } from '../../context/ServiceProviderContext';
import { apiRequest } from '../../lib/apiClient';
import { LoadingSection, SkeletonList } from '../../components/common/Skeleton';

const normalizeInventoryTab = (raw) => {
  if (raw === 'claims') return 'claims';
  if (raw === 'order') return 'order';
  if (raw === 'orders') return 'orders';
  if (raw === 'ledger') return 'ledger';
  return 'stock';
};

const fmtRs = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const ORDER_STATUS_STYLE = {
  Pending: 'bg-amber-50 text-amber-700',
  Approved: 'bg-blue-50 text-[#0D47A1]',
  Packed: 'bg-indigo-50 text-indigo-700',
  Dispatched: 'bg-purple-50 text-purple-700',
  Delivered: 'bg-emerald-50 text-emerald-700',
  Rejected: 'bg-rose-50 text-rose-700',
  Cancelled: 'bg-slate-100 text-slate-500',
};

const LEDGER_LABEL = {
  DISPATCH_IN: 'Received from NCC',
  JOB_CONSUMED: 'Used on job',
  JOB_RETURNED: 'Returned from cancelled job',
  LOSS_OUT: 'Lost stock',
  DAMAGE_OUT: 'Damaged stock',
  ADJUSTMENT: 'Adjustment',
};

const Inventory = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { inventory, inventoryLoading } = useTech();
  const [activeTab, setActiveTabState] = useState(() => normalizeInventoryTab(searchParams.get('tab'))); // 'stock' | 'order' | 'orders' | 'ledger' | 'claims'
  const setActiveTab = useCallback((nextTab) => {
    const normalized = normalizeInventoryTab(nextTab);
    setActiveTabState(normalized);
    const nextParams = new URLSearchParams(searchParams);
    if (normalized === 'stock') nextParams.delete('tab');
    else nextParams.set('tab', normalized);
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);
  useEffect(() => {
    const fromUrl = normalizeInventoryTab(searchParams.get('tab'));
    setActiveTabState((prev) => (prev === fromUrl ? prev : fromUrl));
  }, [searchParams]);
  const [deposit, setDeposit] = useState(null);
  const [showDepositModal, setShowDepositModal] = useState(false);
  const [catalog, setCatalog] = useState([]);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [cart, setCart] = useState({}); // { [partId]: qty }
  const [orders, setOrders] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [ordering, setOrdering] = useState(false);
  const [orderMsg, setOrderMsg] = useState('');
  const [orderErr, setOrderErr] = useState('');

  const loadCapacity = useCallback(() => {
    apiRequest('/service-provider/stock-orders/capacity', { auth: true, silentError: true })
      .then(setDeposit)
      .catch(() => setDeposit(null));
  }, []);

  const loadCatalog = useCallback(() => {
    const qs = catalogSearch.trim() ? `?search=${encodeURIComponent(catalogSearch.trim())}` : '';
    apiRequest(`/service-provider/stock-orders/catalog${qs}`, { auth: true, silentError: true })
      .then((list) => setCatalog(Array.isArray(list) ? list : []))
      .catch(() => setCatalog([]));
  }, [catalogSearch]);

  const loadOrders = useCallback(() => {
    apiRequest('/service-provider/stock-orders', { auth: true, silentError: true })
      .then((list) => setOrders(Array.isArray(list) ? list : []))
      .catch(() => setOrders([]));
  }, []);

  const loadLedger = useCallback(() => {
    apiRequest('/service-provider/stock-orders/ledger?limit=50', { auth: true, silentError: true })
      .then((res) => setLedger(Array.isArray(res) ? res : (res?.items || res || [])))
      .catch(() => setLedger([]));
  }, []);

  useEffect(() => {
    loadCapacity();
  }, [loadCapacity]);

  useEffect(() => {
    if (activeTab === 'order') {
      const t = setTimeout(loadCatalog, catalogSearch ? 250 : 0);
      return () => clearTimeout(t);
    }
    if (activeTab === 'orders') loadOrders();
    if (activeTab === 'ledger') loadLedger();
    return undefined;
  }, [activeTab, catalogSearch, loadCatalog, loadOrders, loadLedger]);

  const cartItems = useMemo(() => {
    return Object.entries(cart)
      .filter(([, q]) => q > 0)
      .map(([partId, qty]) => {
        const part = catalog.find((p) => p.id === partId);
        return part ? { part, qty, lineTotal: part.partnerSupplyPrice * qty } : null;
      })
      .filter(Boolean);
  }, [cart, catalog]);

  const cartTotal = useMemo(() => cartItems.reduce((s, i) => s + i.lineTotal, 0), [cartItems]);
  const orderableCap = deposit?.orderableCapacity ?? deposit?.availableOrderingCapacity ?? 0;

  const setQty = (part, nextQty) => {
    const safe = Math.max(0, Math.min(part.stock, nextQty));
    setCart((prev) => ({ ...prev, [part.id]: safe }));
    setOrderErr('');
    setOrderMsg('');
  };

  const placeOrder = async () => {
    if (!cartItems.length) return;
    setOrdering(true);
    setOrderErr('');
    setOrderMsg('');
    try {
      const created = await apiRequest('/service-provider/stock-orders', {
        method: 'POST',
        auth: true,
        body: { items: cartItems.map((i) => ({ partId: i.part.id, qty: i.qty })) },
      });
      setCart({});
      setOrderMsg(`Stock order ${created.humanId || ''} placed! Waiting for NCC Inventory approval.`);
      loadCapacity();
      loadOrders();
      setActiveTab('orders');
    } catch (err) {
      setOrderErr(err.message || 'Could not place stock order.');
    } finally {
      setOrdering(false);
    }
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [stockFilter, setStockFilter] = useState('All'); // 'All', 'In Stock', 'Low Stock', 'Out of Stock'
  const [showFilterDropdown, setShowFilterDropdown] = useState(false);

  // Filter inventory
  const filteredInventory = inventory.filter(item => {
    const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          item.sku.toLowerCase().includes(searchQuery.toLowerCase());
    
    if (!matchesSearch) return false;
    
    if (stockFilter === 'In Stock' && item.qty <= 1) return false;
    if (stockFilter === 'Low Stock' && item.qty !== 1) return false;
    if (stockFilter === 'Out of Stock' && item.qty > 0) return false;
    
    return true;
  });

  const getStockBadge = (qty) => {
    if (qty === 0) return 'bg-red-50 text-red-700 border-red-150';
    if (qty === 1) return 'bg-amber-50 text-amber-700 border-amber-150';
    return 'bg-green-50 text-green-700 border-green-150';
  };

  const getStockLabel = (qty) => {
    if (qty === 0) return 'Out of Stock';
    if (qty === 1) return 'Low Stock';
    return 'In Stock';
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col pb-20 lg:pb-8 relative font-sans">
      
      {/* Mobile Header */}
      <div className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between sticky top-0 z-10 lg:hidden">
        <button 
          onClick={() => navigate(-1)} 
          className="p-1 hover:bg-slate-50 rounded-full text-slate-700 transition-colors"
        >
          <ChevronLeft className="h-6 w-6 text-slate-700 stroke-[2.5]" />
        </button>
        <h1 className="text-base font-medium text-[#052355] flex-1 text-center pr-8">Inventory</h1>
      </div>

      {/* Desktop Page Top Header Bar (lg+ only) */}
      <div className="hidden lg:block max-w-screen-xl mx-auto w-full px-6 xl:px-8 pt-6 pb-2">
        <div className="flex items-center justify-between bg-white rounded-3xl p-5 border border-slate-200/80 shadow-2xs">
          <div className="flex items-center gap-3.5">
            <button
              onClick={() => navigate(-1)}
              className="p-2 bg-slate-100 hover:bg-slate-200 rounded-2xl text-[#052355] transition-colors cursor-pointer"
              title="Back"
            >
              <ChevronLeft className="h-5 w-5 stroke-[2.5]" />
            </button>
            <div>
              <h1 className="text-xl font-black text-[#052355] tracking-tight">Spare Parts & Inventory</h1>
              <p className="text-xs text-slate-500 font-medium mt-0.5">Manage spare parts stock, SKUs and equipment allocations</p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 p-3.5 lg:px-6 xl:px-8 flex flex-col gap-5 max-w-screen-xl mx-auto w-full">

        {/* My Security Deposit & Stock Limit */}
        {deposit && (
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-blue-50 text-[#0D47A1] flex items-center justify-center shrink-0">
                  <Wallet className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-xs font-extrabold text-[#052355]">My Security Deposit &amp; Stock Limit</h2>
                  <p className="text-[10px] text-slate-500">Refundable deposit — never deducted on normal job use</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                  deposit.status === 'Verified'
                    ? 'bg-emerald-50 text-emerald-700'
                    : deposit.status === 'Frozen'
                      ? 'bg-rose-50 text-rose-700'
                      : 'bg-amber-50 text-amber-700'
                }`}>
                  {deposit.status}
                </span>
                <button
                  type="button"
                  onClick={() => setShowDepositModal(true)}
                  className="rounded-xl bg-[#0D47A1] hover:bg-[#0A3F91] text-white px-2.5 py-1 text-[10px] font-extrabold cursor-pointer shadow-xs"
                >
                  {deposit.status === 'Verified' ? 'Top Up' : 'Add Deposit'}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
              <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
                <p className="text-[10px] font-bold text-slate-400 uppercase">Deposit</p>
                <p className="text-sm font-black text-slate-900">{fmtRs(deposit.depositAmount)}</p>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
                <p className="text-[10px] font-bold text-slate-400 uppercase">Stock Limit</p>
                <p className="text-sm font-black text-[#0D47A1]">{fmtRs(deposit.approvedStockLimit)}</p>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
                <p className="text-[10px] font-bold text-slate-400 uppercase">Stock Held</p>
                <p className="text-sm font-black text-slate-800">{fmtRs(deposit.currentStockValueHeld)}</p>
              </div>
              <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-2.5">
                <p className="text-[10px] font-bold text-emerald-700 uppercase">Can Order</p>
                <p className="text-sm font-black text-emerald-800">{fmtRs(orderableCap)}</p>
                {deposit.openOrdersValue > 0 && (
                  <p className="text-[9px] text-emerald-700/80">{fmtRs(deposit.openOrdersValue)} in open orders</p>
                )}
              </div>
            </div>
            {deposit.approvedStockLimit > 0 && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-[#0D47A1] transition-all"
                  style={{ width: `${Math.min(100, Math.round((deposit.currentStockValueHeld / deposit.approvedStockLimit) * 100))}%` }}
                />
              </div>
            )}
            {Array.isArray(deposit.myRequests) && deposit.myRequests.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Recent Deposit Requests</p>
                {deposit.myRequests.slice(0, 3).map((req) => (
                  <div key={req.id} className="flex items-start justify-between gap-2 rounded-xl bg-slate-50 px-2.5 py-1.5 text-[11px]">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-800">
                        {fmtRs(req.amount)} · {req.paymentMethod}
                        {req.paymentReference ? <span className="font-mono text-[10px] text-slate-500"> ({req.paymentReference})</span> : null}
                      </p>
                      {req.status === 'Rejected' && req.rejectionReason && (
                        <p className="text-[10px] font-semibold text-rose-600">Rejected: {req.rejectionReason}</p>
                      )}
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[9.5px] font-bold ${
                      req.status === 'Approved'
                        ? 'bg-emerald-100 text-emerald-700'
                        : req.status === 'Rejected'
                          ? 'bg-rose-100 text-rose-700'
                          : req.mode === 'razorpay'
                            ? 'bg-slate-200 text-slate-600'
                            : 'bg-amber-100 text-amber-700'
                    }`}>
                      {req.status === 'Pending' && req.mode === 'razorpay' ? 'Unpaid' : req.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Section Tabs */}
        <div className="flex overflow-x-auto sm:grid sm:grid-cols-4 gap-1.5 rounded-2xl border border-slate-200 bg-white p-1 shadow-xs">
          {[
            { id: 'stock', label: 'My Stock', Icon: Package },
            { id: 'order', label: 'Order Parts', Icon: ShoppingBag },
            { id: 'orders', label: 'My Orders', Icon: Truck },
            { id: 'claims', label: 'FOC Claim', Icon: ShieldCheck },
          ].map(({ id, label, Icon }) => {
            const isSelected = activeTab === id || (id === 'stock' && activeTab === 'ledger');
            return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex items-center justify-center gap-1 rounded-xl px-3 sm:px-2 py-2 text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isSelected ? 'bg-[#0D47A1] text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{label}</span>
            </button>
            );
          })}
        </div>

        {orderMsg && (
          <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">{orderMsg}</p>
        )}
        {orderErr && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">{orderErr}</p>
        )}

        {activeTab === 'order' ? (
          <div className="space-y-4">
            <div className="relative">
              <input
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Search NCC parts by name, SKU or brand…"
                className="w-full bg-white border border-slate-200 rounded-2xl pl-11 pr-4 py-3 text-xs focus:outline-none focus:border-[#0D47A1] shadow-sm"
              />
              <Search className="absolute left-4 top-3.5 h-4 w-4 text-slate-500" />
            </div>

            {!deposit?.canOrder && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs font-semibold text-amber-800">
                Your security deposit must be verified by NCC before placing spare-part orders.
              </div>
            )}

            <div className="flex flex-col gap-3">
              {catalog.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
                  No orderable spare parts found (parts need active central stock and a Partner Supply Price).
                </div>
              ) : catalog.map((p) => {
                const qty = cart[p.id] || 0;
                return (
                  <div key={p.id} className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between gap-3 shadow-xs">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-[#052355] truncate">{p.name}</p>
                      <p className="text-[10px] font-mono text-slate-500 mt-0.5">{[p.sku, p.brand, `Stock: ${p.stock}`].filter(Boolean).join(' · ')}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="font-black text-[#0D47A1]">Supply: {fmtRs(p.partnerSupplyPrice)}</span>
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-bold text-emerald-700">{p.incentivePercent}% Incentive</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button type="button" onClick={() => setQty(p, qty - 1)} disabled={qty <= 0} className="w-7 h-7 rounded-lg border border-slate-200 flex items-center justify-center disabled:opacity-30 cursor-pointer"><Minus className="h-3.5 w-3.5" /></button>
                      <span className="w-5 text-center text-xs font-black">{qty}</span>
                      <button type="button" onClick={() => setQty(p, qty + 1)} disabled={qty >= p.stock} className="w-7 h-7 rounded-lg bg-[#0D47A1] text-white flex items-center justify-center disabled:opacity-30 cursor-pointer"><Plus className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>
                );
              })}
            </div>

            {cartItems.length > 0 && (
              <div className="sticky bottom-20 bg-[#052355] text-white rounded-2xl p-4 shadow-xl flex items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] text-blue-200 uppercase font-bold">Order Value (Supply Price)</p>
                  <p className="text-base font-black">{fmtRs(cartTotal)} <span className="text-[10px] font-normal text-blue-200">/ {fmtRs(orderableCap)} cap</span></p>
                </div>
                <button
                  type="button"
                  disabled={ordering || !deposit?.canOrder || cartTotal > orderableCap}
                  onClick={placeOrder}
                  className="rounded-xl bg-[#FFD400] px-4 py-2.5 text-xs font-black text-[#052355] disabled:opacity-40 cursor-pointer"
                >
                  {ordering ? 'Placing…' : 'Place Order'}
                </button>
              </div>
            )}
          </div>
        ) : activeTab === 'orders' ? (
          <div className="flex flex-col gap-3">
            {orders.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
                No spare-part stock orders yet.
              </div>
            ) : orders.map((o) => (
              <div key={o.id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-extrabold text-[#052355]">{o.humanId}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${ORDER_STATUS_STYLE[o.status] || ORDER_STATUS_STYLE.Cancelled}`}>{o.status}</span>
                </div>
                <p className="text-xs text-slate-600">{o.items?.map((i) => `${i.name} × ${i.qty}`).join(', ')}</p>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-black text-slate-900">Supply Value: {fmtRs(o.totalSupplyValue)}</span>
                  <span className="text-slate-400">{new Date(o.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
                </div>
                {(o.courier || o.trackingNumber) && (
                  <p className="text-[11px] font-semibold text-purple-700 bg-purple-50 rounded-lg px-2.5 py-1.5">
                    Dispatch: {[o.courier, o.trackingNumber].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
            ))}
          </div>
        ) : activeTab === 'claims' ? (
          <FocClaimsTab />
        ) : activeTab === 'ledger' ? (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2 bg-white rounded-2xl border border-slate-200 px-3.5 py-2.5 shadow-xs">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-[#0D47A1]" />
                <h2 className="text-xs font-extrabold text-[#052355]">Stock History</h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('stock')}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Back to My Stock
              </button>
            </div>
            {ledger.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
                No stock movements recorded yet.
              </div>
            ) : ledger.map((l) => (
              <div key={l.id} className="bg-white rounded-2xl border border-slate-200 p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[#052355] truncate">{l.partName}</p>
                  <p className="text-[10px] text-slate-500">{LEDGER_LABEL[l.type] || l.type}{l.referenceId ? ` · ${l.referenceId}` : ''}</p>
                  <p className="text-[9px] text-slate-400">{new Date(l.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className={`text-xs font-black ${l.qtyChange >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                    {l.qtyChange > 0 ? `+${l.qtyChange}` : l.qtyChange} qty
                  </p>
                  <p className="text-[10px] text-slate-500">Bal: {l.qtyAfter}</p>
                </div>
              </div>
            ))}
          </div>
        ) : (
        <>
        {/* Search Bar & Filter Button Wrapper */}
        <div className="flex gap-3 items-center relative">
          {/* Search Input */}
          <div className="relative flex-1">
            <input 
              type="text" 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search parts or SKU"
              className="w-full bg-white border border-slate-200 rounded-2xl pl-11 pr-4 py-3 text-xs font-normal focus:outline-none focus:border-[#0D47A1] shadow-sm"
            />
            <Search className="absolute left-4 top-3.5 h-4.5 w-4.5 text-slate-600" />
          </div>

          {/* Stock History Button */}
          <button
            type="button"
            onClick={() => setActiveTab('ledger')}
            title="Stock History"
            className="inline-flex items-center gap-1.5 px-3 py-3 bg-white border border-slate-200 rounded-2xl shadow-sm text-[11px] font-bold text-slate-600 hover:border-[#0D47A1] hover:text-[#0D47A1] hover:bg-slate-50 transition-all shrink-0 cursor-pointer"
          >
            <History className="h-4 w-4" />
            <span className="hidden sm:inline">History</span>
          </button>

          {/* Filter Trigger Button */}
          <button 
            onClick={() => setShowFilterDropdown(!showFilterDropdown)}
            className={`p-3 bg-white border rounded-2xl shadow-sm transition-all hover:bg-slate-50 relative ${
              showFilterDropdown ? 'border-[#0D47A1] text-[#0D47A1]' : 'border-slate-200 text-slate-500'
            }`}
          >
            <Filter className="h-4.5 w-4.5" />
            {stockFilter !== 'All' && (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-red-500 rounded-full" />
            )}
          </button>

          {/* Stock Filter Popover */}
          {showFilterDropdown && (
            <div className="absolute right-0 top-14 bg-white border border-slate-200 shadow-xl rounded-2xl p-3 z-15 flex flex-col gap-1 w-44 text-left">
              <span className="text-[9px] font-medium text-slate-600 uppercase px-2 pb-1.5 tracking-wider block border-b border-slate-200 mb-1">Filter Stock</span>
              {['All', 'In Stock', 'Low Stock', 'Out of Stock'].map((opt) => (
                <button
                  key={opt}
                  onClick={() => {
                    setStockFilter(opt);
                    setShowFilterDropdown(false);
                  }}
                  className={`w-full px-2 py-2 rounded-lg text-[10px] font-normal text-left transition-colors flex items-center justify-between ${
                    stockFilter === opt 
                      ? 'bg-[#E3ECF9]/50 text-[#0D47A1]' 
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span>{opt}</span>
                  {stockFilter === opt && <Check className="h-3 w-3 text-[#0D47A1] stroke-[2.5]" />}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Inventory Parts List */}
        <div className="flex flex-col gap-3.5">
          {inventoryLoading ? (
            <LoadingSection loading label="your parts" skeleton={<SkeletonList rows={5} />} />
          ) : filteredInventory.length > 0 ? (
            filteredInventory.map(item => (
              <div 
                key={item.id} 
                className="bg-white rounded-3xl border border-slate-200 shadow-sm p-4 flex justify-between items-center hover:shadow-sm transition-shadow text-left"
              >
                <div>
                  <h4 className="text-xs font-medium text-[#052355]">{item.name}</h4>
                  <p className="text-[10px] text-slate-600 font-normal mt-0.5">SKU: {item.sku} • Price: ₹{item.price}</p>
                  
                  <div className="flex items-center gap-1.5 mt-2">
                    <span className={`text-[9px] font-normal px-2 py-0.5 rounded-md border uppercase ${getStockBadge(item.qty)}`}>
                      {getStockLabel(item.qty)}
                    </span>
                    <span className="text-[10px] font-normal text-slate-600">Qty: {item.qty}</span>
                  </div>
                </div>

                <div className="p-2.5 bg-slate-50 border border-slate-200 text-slate-600 rounded-2xl flex items-center justify-center">
                  <Wrench className="h-4.5 w-4.5" />
                </div>
              </div>
            ))
          ) : (
            <div className="text-center py-16 bg-white rounded-3xl border border-dashed border-slate-200 p-4 text-slate-600">
              <ShieldAlert className="h-10 w-10 mx-auto text-slate-500 mb-2" />
              <p className="text-sm font-normal">No parts found matching filter.</p>
            </div>
          )}
        </div>
        </>
        )}

      </div>

      {/* Bottom Navigation */}
      <ServiceProviderBottomNav activeTab="inventory" />

      <AddDepositModal
        open={showDepositModal}
        onClose={() => setShowDepositModal(false)}
        paymentInfo={deposit?.paymentInfo}
        partner={deposit?.partner}
        onSuccess={(msg) => {
          setOrderErr('');
          setOrderMsg(msg);
          loadCapacity();
        }}
      />

    </div>
  );
};

export default Inventory;

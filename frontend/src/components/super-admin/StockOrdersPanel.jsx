import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, PackageCheck, RefreshCw, Search, Truck, X } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import { ErrorNote, Field, PrimaryButton, SecondaryButton, inputClass } from './catalogue/ui';
import { rupees } from './store/storeFormat';

const PAGE_SIZE = 25;
const TABS = ['All', 'Pending', 'Approved', 'Packed', 'Dispatched', 'Delivered', 'Rejected'];

const STATUS_BADGE = {
  Pending: 'bg-amber-50 text-amber-700',
  Approved: 'bg-blue-50 text-[#0D47A1]',
  Packed: 'bg-indigo-50 text-indigo-700',
  Dispatched: 'bg-purple-50 text-purple-700',
  Delivered: 'bg-emerald-50 text-emerald-700',
  Rejected: 'bg-rose-50 text-rose-700',
  Cancelled: 'bg-slate-100 text-slate-500',
};

function OrderDrawer({ order, onClose, onUpdated }) {
  const [courier, setCourier] = useState(order.courier || '');
  const [trackingNumber, setTrackingNumber] = useState(order.trackingNumber || '');
  const [note, setNote] = useState(order.dispatchNote || '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (status, extra = {}) => {
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/super-admin/stock-orders/${order.id}/status`, {
        method: 'POST',
        auth: true,
        body: { status, ...extra },
      });
      onUpdated();
      onClose();
    } catch (err) {
      setError(err.message || 'Could not update stock order.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-xs" onClick={onClose}>
      <aside className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#0D47A1]">Partner Stock Order</p>
            <h3 className="text-lg font-extrabold text-slate-900 font-mono">{order.humanId}</h3>
            <p className="text-xs text-slate-500">
              {order.serviceProvider?.name} · {order.serviceProvider?.humanId}
              {order.serviceProvider?.serviceCityName ? ` · ${order.serviceProvider.serviceCityName}` : ''}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 cursor-pointer">
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3">
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS_BADGE[order.status] || STATUS_BADGE.Cancelled}`}>
              {order.status}
            </span>
            <span className="text-sm font-black text-slate-900">Supply Value: {rupees(order.totalSupplyValue)}</span>
          </div>

          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-100 text-[10px] font-black uppercase text-slate-500">
                <tr>
                  <th className="p-3">Part / SKU</th>
                  <th className="p-3 text-center">Qty</th>
                  <th className="p-3 text-right">Supply</th>
                  <th className="p-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {order.items.map((item, idx) => (
                  <tr key={`${item.sku}-${idx}`}>
                    <td className="p-3">
                      <p className="font-bold text-slate-800">{item.name}</p>
                      <p className="text-[10px] font-mono text-slate-400">{[item.sku, item.hsnCode && `HSN ${item.hsnCode}`, `${item.incentivePercent || 0}% inc`].filter(Boolean).join(' · ')}</p>
                    </td>
                    <td className="p-3 text-center font-bold">{item.qty}</td>
                    <td className="p-3 text-right">{rupees(item.partnerSupplyPrice)}</td>
                    <td className="p-3 text-right font-bold">{rupees(item.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {(order.courier || order.trackingNumber) && (
            <div className="rounded-xl border border-purple-100 bg-purple-50/50 p-3 text-xs text-purple-900">
              <p className="font-bold flex items-center gap-1.5"><Truck size={14} /> Dispatch details</p>
              <p className="mt-1">{[order.courier, order.trackingNumber].filter(Boolean).join(' · ')}</p>
              {order.dispatchNote && <p className="mt-0.5 text-purple-700">{order.dispatchNote}</p>}
            </div>
          )}

          <ErrorNote message={error} />

          {order.status === 'Pending' && (
            <div className="space-y-3 rounded-xl border border-slate-200 p-4">
              <PrimaryButton type="button" disabled={busy} onClick={() => run('Approved')} className="w-full justify-center">
                Approve stock order
              </PrimaryButton>
              <Field label="Rejection reason (only if rejecting)">
                <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Stock currently unavailable" />
              </Field>
              <button
                type="button"
                disabled={busy}
                onClick={() => run('Rejected', { reason: reason.trim() || 'Rejected by inventory team' })}
                className="w-full rounded-xl border border-rose-200 bg-rose-50 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
              >
                Reject order
              </button>
            </div>
          )}

          {order.status === 'Approved' && (
            <div className="space-y-2 rounded-xl border border-slate-200 p-4">
              <PrimaryButton type="button" disabled={busy} onClick={() => run('Packed')} className="w-full justify-center">
                Mark Packed
              </PrimaryButton>
              <SecondaryButton type="button" disabled={busy} onClick={() => run('Cancelled', { reason: 'Cancelled before dispatch' })} className="w-full justify-center">
                Cancel order
              </SecondaryButton>
            </div>
          )}

          {order.status === 'Packed' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run('Dispatched', { courier: courier.trim(), trackingNumber: trackingNumber.trim(), note: note.trim() });
              }}
              className="space-y-3 rounded-xl border border-slate-200 p-4"
            >
              <p className="text-xs font-bold text-slate-700">Dispatching deducts central warehouse stock automatically.</p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Courier (optional)">
                  <input className={inputClass} value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="e.g. Delhivery / Handover" />
                </Field>
                <Field label="Tracking ID (optional)">
                  <input className={inputClass} value={trackingNumber} onChange={(e) => setTrackingNumber(e.target.value)} placeholder="e.g. TRK123456" />
                </Field>
              </div>
              <Field label="Note (optional)">
                <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Handed over at Bhopal hub" />
              </Field>
              <PrimaryButton type="submit" disabled={busy} className="w-full justify-center">
                <Truck size={14} /> Mark Dispatched
              </PrimaryButton>
            </form>
          )}

          {order.status === 'Dispatched' && (
            <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
              <p className="text-xs text-emerald-800">
                Marking <strong>Delivered</strong> automatically adds these parts to the partner&apos;s <strong>My Available Stock</strong> and updates their Stock Ledger.
              </p>
              <PrimaryButton type="button" disabled={busy} onClick={() => run('Delivered')} className="w-full justify-center">
                <PackageCheck size={14} /> Mark Delivered &amp; Credit Partner Stock
              </PrimaryButton>
            </div>
          )}

          {order.events?.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Timeline</h4>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {[...order.events].reverse().map((ev, i) => (
                  <div key={i} className="p-2.5 text-xs flex justify-between gap-2">
                    <div>
                      <p className="font-bold text-slate-700">{ev.action}</p>
                      {ev.note && <p className="text-slate-500">{ev.note}</p>}
                    </div>
                    <span className="text-[10px] text-slate-400 shrink-0">
                      {new Date(ev.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

export default function StockOrdersPanel() {
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ page: 1, limit: PAGE_SIZE, total: 0, totalPages: 1, counts: {} });
  const [status, setStatus] = useState('All');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
        ...(status !== 'All' ? { status } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      const res = await apiRequest(`/super-admin/stock-orders?${qs.toString()}`, { auth: true, envelope: true });
      setRows(res.data || []);
      setMeta(res.meta || { page: 1, limit: PAGE_SIZE, total: 0, totalPages: 1, counts: {} });
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load stock orders.');
    } finally {
      setLoading(false);
    }
  }, [page, status, search]);

  useEffect(() => {
    const t = setTimeout(load, search ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  const counts = meta.counts || {};

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {TABS.map((t) => {
            const count = t === 'All' ? Object.values(counts).reduce((a, b) => a + b, 0) : (counts[t] || 0);
            return (
              <button
                key={t}
                type="button"
                onClick={() => { setStatus(t); setPage(1); }}
                className={`rounded-full px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  status === t ? 'bg-[#0D47A1] text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {t} <span className="ml-1 opacity-75">{count}</span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search order ID, partner, SKU…"
              className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs font-semibold outline-none focus:border-[#0D47A1]"
            />
          </div>
          <button type="button" onClick={load} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer">
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {error && <ErrorNote message={error} />}

      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 border-b border-slate-100 text-[11px] font-black uppercase text-slate-500 tracking-wider">
              <tr>
                <th className="p-4">Order</th>
                <th className="p-4">Partner</th>
                <th className="p-4">Parts</th>
                <th className="p-4 text-right">Supply Value</th>
                <th className="p-4">Status</th>
                <th className="p-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && rows.length === 0 ? (
                <tr><td colSpan={6} className="p-10 text-center text-slate-400"><Loader2 className="animate-spin mx-auto" /></td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={6} className="p-10 text-center text-slate-400 font-semibold">No partner stock orders yet.</td></tr>
              ) : rows.map((o) => (
                <tr key={o.id} onClick={() => setSelected(o)} className="hover:bg-blue-50/30 cursor-pointer">
                  <td className="p-4 font-mono font-bold text-slate-900">{o.humanId}</td>
                  <td className="p-4">
                    <p className="font-bold text-slate-800">{o.serviceProvider?.name || 'Partner'}</p>
                    <p className="text-[11px] font-mono text-slate-400">{o.serviceProvider?.humanId}</p>
                  </td>
                  <td className="p-4 text-slate-600">{o.items?.map((i) => `${i.name} × ${i.qty}`).join(', ')}</td>
                  <td className="p-4 text-right font-black text-slate-900">{rupees(o.totalSupplyValue)}</td>
                  <td className="p-4">
                    <span className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${STATUS_BADGE[o.status] || STATUS_BADGE.Cancelled}`}>
                      {o.status}
                    </span>
                  </td>
                  <td className="p-4 text-right">
                    <button type="button" onClick={(e) => { e.stopPropagation(); setSelected(o); }} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-[#0D47A1] hover:bg-blue-50 cursor-pointer">
                      Manage
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {meta.total > 0 && (
          <div className="flex items-center justify-between gap-3 p-3 border-t border-slate-100 text-xs font-bold text-slate-500">
            <span>Showing {(meta.page - 1) * meta.limit + 1}–{Math.min(meta.total, meta.page * meta.limit)} of {meta.total}</span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"><ChevronLeft size={14} /></button>
              Page {meta.page} of {meta.totalPages}
              <button type="button" disabled={page >= meta.totalPages} onClick={() => setPage((p) => p + 1)} className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"><ChevronRight size={14} /></button>
            </div>
          </div>
        )}
      </div>

      {selected && <OrderDrawer order={selected} onClose={() => setSelected(null)} onUpdated={load} />}
    </div>
  );
}

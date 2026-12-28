import { useCallback, useEffect, useState } from 'react';
import { BarChart3, ChevronLeft, ChevronRight, IndianRupee, Loader2, RefreshCw, Search, Wallet } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import { ErrorNote, toolbarControlClass } from './catalogue/ui';
import { rupees } from './store/storeFormat';

const PAGE_SIZE = 25;

export default function SparePartsReportsPanel() {
  const [summary, setSummary] = useState(null);
  const [txns, setTxns] = useState([]);
  const [meta, setMeta] = useState({ page: 1, limit: PAGE_SIZE, total: 0, totalPages: 1 });
  const [typeFilter, setTypeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadSummary = useCallback(() => {
    apiRequest('/super-admin/spare-parts-reports/summary', { auth: true })
      .then(setSummary)
      .catch((err) => setError(err.message || 'Could not load reconciliation summary.'));
  }, []);

  const loadTxns = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
        ...(typeFilter ? { type: typeFilter } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      const res = await apiRequest(`/super-admin/spare-parts-reports/wallet-transactions?${qs.toString()}`, {
        auth: true,
        envelope: true,
      });
      setTxns(res.data || []);
      setMeta(res.meta || { page: 1, limit: PAGE_SIZE, total: 0, totalPages: 1 });
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load wallet transactions.');
    } finally {
      setLoading(false);
    }
  }, [page, typeFilter, search]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    const t = setTimeout(loadTxns, search ? 250 : 0);
    return () => clearTimeout(t);
  }, [loadTxns, search]);

  return (
    <div className="space-y-5">
      {error && <ErrorNote message={error} />}

      {/* Reconciliation Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Central Stock (Supply Val)', value: rupees(summary?.central?.supplyValue || 0), sub: `${summary?.central?.totalUnits || 0} units across ${summary?.central?.totalSkus || 0} SKUs`, Icon: BarChart3, tone: 'bg-blue-50 text-[#0D47A1]' },
          { label: 'Partner Held Stock', value: rupees(summary?.partnerStock?.heldSupplyValue || 0), sub: `${summary?.partnerStock?.heldUnits || 0} units held by partners`, Icon: Wallet, tone: 'bg-indigo-50 text-indigo-700' },
          { label: 'Refundable Deposits', value: rupees(summary?.deposits?.totalDeposits || 0), sub: `Limit pool: ${rupees(summary?.deposits?.totalApprovedLimit || 0)}`, Icon: IndianRupee, tone: 'bg-emerald-50 text-emerald-700' },
          { label: 'Spare Parts Incentives', value: rupees(summary?.wallet?.sparePartsIncentive?.total || 0), sub: `${summary?.wallet?.sparePartsIncentive?.count || 0} credits · Service: ${rupees(summary?.wallet?.servicePayout?.total || 0)}`, Icon: IndianRupee, tone: 'bg-amber-50 text-amber-700' },
        ].map(({ label, value, sub, Icon, tone }) => (
          <div key={label} className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-start gap-3">
            <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${tone}`}>
              <Icon size={18} />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase text-slate-400">{label}</p>
              <p className="text-lg font-black text-slate-900 truncate">{value}</p>
              <p className="text-[10.5px] text-slate-500 mt-0.5">{sub}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Unified Partner Wallet Transactions */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">Partner Wallet Transactions (Unified)</h3>
            <p className="text-xs text-slate-500">Both Service Payout and Spare Parts Incentive appear in the existing Partner Wallet with distinct tags.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
              <input
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder="Search partner, job, SKU…"
                className="w-56 bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold outline-none focus:bg-white focus:border-[#0D47A1]"
              />
            </div>
            <select className={toolbarControlClass} value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}>
              <option value="">All transaction types</option>
              <option value="SPARE_PARTS_INCENTIVE">Spare Parts Incentive</option>
              <option value="SERVICE_PAYOUT">Service Payout</option>
            </select>
            <button type="button" onClick={() => { loadSummary(); loadTxns(); }} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer">
              <RefreshCw size={14} />
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 border-b border-slate-100 text-[11px] font-black uppercase text-slate-500 tracking-wider">
              <tr>
                <th className="p-4">When</th>
                <th className="p-4">Partner</th>
                <th className="p-4">Type</th>
                <th className="p-4">Reference / Part</th>
                <th className="p-4 text-right">Amount</th>
                <th className="p-4 text-right">Wallet Bal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && txns.length === 0 ? (
                <tr><td colSpan={6} className="p-10 text-center text-slate-400"><Loader2 className="animate-spin mx-auto" /></td></tr>
              ) : txns.length === 0 ? (
                <tr><td colSpan={6} className="p-10 text-center text-slate-400 font-semibold">No wallet transactions logged yet.</td></tr>
              ) : txns.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50/70">
                  <td className="p-4 whitespace-nowrap text-slate-500">
                    {new Date(t.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </td>
                  <td className="p-4">
                    <p className="font-bold text-slate-800">{t.partnerName}</p>
                    <p className="text-[10.5px] font-mono text-slate-400">{t.partnerId}</p>
                  </td>
                  <td className="p-4">
                    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${
                      t.type === 'SPARE_PARTS_INCENTIVE' ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-[#0D47A1]'
                    }`}>
                      {t.type === 'SPARE_PARTS_INCENTIVE' ? 'Spare Parts Incentive' : 'Service Payout'}
                    </span>
                  </td>
                  <td className="p-4">
                    <p className="font-semibold text-slate-700">{t.referenceId || '—'}</p>
                    <p className="text-[10.5px] text-slate-400">{t.description}</p>
                  </td>
                  <td className="p-4 text-right font-black text-emerald-700">+{rupees(t.amount)}</td>
                  <td className="p-4 text-right font-bold text-slate-700">{rupees(t.balanceAfter)}</td>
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

      {/* Central Partner Stock Movements Ledger */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        <div className="p-4 border-b border-slate-100">
          <h3 className="text-sm font-extrabold text-slate-900">Recent Partner Stock Movements</h3>
          <p className="text-xs text-slate-500">Latest deliveries, job consumptions (JOB_CONSUMED), and returns across all partners.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 border-b border-slate-100 text-[11px] font-black uppercase text-slate-500 tracking-wider">
              <tr>
                <th className="p-3.5">When</th>
                <th className="p-3.5">Partner</th>
                <th className="p-3.5">Part / SKU</th>
                <th className="p-3.5">Movement</th>
                <th className="p-3.5">Ref</th>
                <th className="p-3.5 text-right">Qty</th>
                <th className="p-3.5 text-right">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!summary?.recentLedger?.length ? (
                <tr><td colSpan={7} className="p-8 text-center text-slate-400 font-semibold">No partner stock movements yet.</td></tr>
              ) : summary.recentLedger.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50/70">
                  <td className="p-3.5 whitespace-nowrap text-slate-500">
                    {new Date(l.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </td>
                  <td className="p-3.5">
                    <p className="font-bold text-slate-800">{l.partnerName}</p>
                    <p className="text-[10px] font-mono text-slate-400">{l.partnerId}</p>
                  </td>
                  <td className="p-3.5">
                    <p className="font-bold text-slate-800">{l.partName}</p>
                    {l.sku && <p className="text-[10px] font-mono text-slate-400">{l.sku}</p>}
                  </td>
                  <td className="p-3.5">
                    <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      l.qtyChange >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                    }`}>
                      {l.type}
                    </span>
                  </td>
                  <td className="p-3.5 font-mono text-[11px] text-slate-600">{l.referenceId || '—'}</td>
                  <td className="p-3.5 text-right font-black whitespace-nowrap">
                    <span className={l.qtyChange >= 0 ? 'text-emerald-700' : 'text-rose-600'}>
                      {l.qtyChange > 0 ? `+${l.qtyChange}` : l.qtyChange}
                    </span>
                    <span className="block text-[10px] font-normal text-slate-400">Bal: {l.qtyAfter}</span>
                  </td>
                  <td className="p-3.5 text-right font-semibold text-slate-700 whitespace-nowrap">{rupees(Math.abs(l.valueChange || 0))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

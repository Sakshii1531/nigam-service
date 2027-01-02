import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { apiDownload, apiRequest } from '../../../lib/apiClient';
import { ErrorNote, PrimaryButton, SecondaryButton } from '../catalogue/ui';

const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

function KpiCard({ label, value, sub, tone = 'slate' }) {
  const styles = {
    slate: 'border-slate-200 bg-white text-slate-900',
    blue: 'border-blue-200 bg-blue-50/60 text-[#052355]',
    emerald: 'border-emerald-200 bg-emerald-50/60 text-emerald-900',
    amber: 'border-amber-200 bg-amber-50/60 text-amber-900',
    rose: 'border-rose-200 bg-rose-50/60 text-rose-900',
    indigo: 'border-indigo-200 bg-indigo-50/60 text-indigo-900',
  };
  return (
    <div className={`rounded-2xl border p-4 shadow-2xs ${styles[tone] || styles.slate}`}>
      <p className="text-[11px] font-bold uppercase tracking-wider opacity-70">{label}</p>
      <p className="mt-1.5 text-2xl font-black leading-none">{value}</p>
      {sub && <div className="mt-2 text-[11px] font-semibold opacity-75">{sub}</div>}
    </div>
  );
}

function TableCard({ title, columns, rows, emptyText, renderRow }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-3.5">
        <h3 className="text-sm font-black text-[#052355]">{title}</h3>
      </div>
      <div className="max-h-80 overflow-auto">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-400">
            <tr>
              {columns.map((c) => (
                <th key={c} className="px-4 py-2.5">{c}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {!rows?.length ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-6 text-center font-semibold text-slate-400">{emptyText}</td>
              </tr>
            ) : rows.map(renderRow)}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function AmcReportsPanel() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  const [planId, setPlanId] = useState('');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  const buildQuery = useCallback(() => {
    const q = new URLSearchParams();
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    if (city.trim()) q.set('city', city.trim());
    if (pincode.trim()) q.set('pincode', pincode.trim().replace(/\D/g, '').slice(0, 6));
    if (planId) q.set('planId', planId);
    return q.toString();
  }, [from, to, city, pincode, planId]);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    const qs = buildQuery();
    apiRequest(`/super-admin/amc/reports${qs ? `?${qs}` : ''}`, { auth: true })
      .then(setReport)
      .catch((e) => setError(e.message || 'Could not load AMC report.'))
      .finally(() => setLoading(false));
  }, [buildQuery]);

  useEffect(() => {
    load();
  }, [load]);

  const clearFilters = () => {
    setFrom('');
    setTo('');
    setCity('');
    setPincode('');
    setPlanId('');
  };

  const handleExportCsv = async () => {
    setExporting(true);
    setError('');
    try {
      const qs = buildQuery();
      const blob = await apiDownload(`/super-admin/amc/reports/export${qs ? `?${qs}` : ''}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `amc-report-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e.message || 'Could not export CSV.');
    } finally {
      setExporting(false);
    }
  };

  const k = report?.kpis || {};

  return (
    <div className="space-y-5">
      {/* Filters & CSV Export */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">From</label>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700" />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">To</label>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700" />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">City</label>
            <input type="text" value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Indore" className="mt-1 w-36 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700" />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">PIN Code</label>
            <input type="text" inputMode="numeric" maxLength={6} value={pincode} onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="452001" className="mt-1 w-28 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700" />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">Plan</label>
            <select value={planId} onChange={(e) => setPlanId(e.target.value)} className="mt-1 max-w-52 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700">
              <option value="">All Plans</option>
              {(report?.plans || []).map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
          <div className="ml-auto flex flex-wrap gap-2">
            <SecondaryButton onClick={clearFilters}>Clear</SecondaryButton>
            <SecondaryButton onClick={load} disabled={loading}>
              <RefreshCw size={13} className={`mr-1 inline ${loading ? 'animate-spin' : ''}`} /> Refresh
            </SecondaryButton>
            <PrimaryButton onClick={handleExportCsv} disabled={exporting}>
              <Download size={13} className="mr-1 inline" /> {exporting ? 'Exporting…' : 'Export CSV'}
            </PrimaryButton>
          </div>
        </div>
      </div>

      <ErrorNote message={error} />

      {loading && !report ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm font-semibold text-slate-400">Loading AMC analytics…</p>
      ) : (
        <>
          {/* Subscription & Revenue KPIs */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <KpiCard label="Total Subscriptions" value={k.totalSubscriptions ?? 0} tone="blue" sub="All paid AMCs" />
            <KpiCard
              label="Active Subscriptions"
              value={k.activeSubscriptions ?? 0}
              tone="emerald"
              sub={
                <div className="flex flex-wrap gap-1.5">
                  <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px]">30d: {k.expiringIn30Days ?? 0}</span>
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-800">15d: {k.expiringIn15Days ?? 0}</span>
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] text-rose-800">7d: {k.expiringIn7Days ?? 0}</span>
                </div>
              }
            />
            <KpiCard label="Total Revenue" value={money(k.totalRevenue)} tone="blue" sub="Actual total collected" />
            <KpiCard label="Renewal Revenue" value={money(k.renewalRevenue)} tone="indigo" sub={`${k.renewalCount ?? 0} renewal${(k.renewalCount ?? 0) === 1 ? '' : 's'}`} />
            <KpiCard label="Expired Subscriptions" value={k.expiredSubscriptions ?? 0} tone="rose" sub="Past validity / grace" />
          </div>

          {/* Service Jobs & Partner Payout KPIs */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <KpiCard label="Upcoming Jobs" value={k.upcomingJobs ?? 0} tone="slate" sub="Scheduled future visits" />
            <KpiCard label="Pending Jobs" value={k.pendingJobs ?? 0} tone="amber" sub="Queued / assigned / review" />
            <KpiCard label="Completed Jobs" value={k.completedJobs ?? 0} tone="emerald" sub="Approved visits" />
            <KpiCard label="Total Partner Payout" value={money(k.totalPartnerPayout)} tone="emerald" sub="Approved & credited to wallet" />
            <KpiCard label="Pending Partner Payout" value={money(k.pendingPartnerPayout)} tone="amber" sub="Awaiting approval / on hold" />
          </div>

          {/* Breakdown Tables */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <TableCard
              title="Package-wise Sales"
              columns={['Package', 'Sold', 'Renewals', 'Revenue']}
              rows={report?.packageSales}
              emptyText="No package sales match these filters."
              renderRow={(r) => (
                <tr key={r.name} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-bold text-slate-800">{r.name}</td>
                  <td className="px-4 py-2.5">{r.count}</td>
                  <td className="px-4 py-2.5 text-indigo-700">{r.renewals}</td>
                  <td className="px-4 py-2.5 font-bold">{money(r.revenue)}</td>
                </tr>
              )}
            />
            <TableCard
              title="City-wise Sales"
              columns={['City', 'Sold', 'Revenue']}
              rows={report?.citySales}
              emptyText="No city sales match these filters."
              renderRow={(r) => (
                <tr key={r.city} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-bold text-slate-800">{r.city}</td>
                  <td className="px-4 py-2.5">{r.count}</td>
                  <td className="px-4 py-2.5 font-bold">{money(r.revenue)}</td>
                </tr>
              )}
            />
            <TableCard
              title="PIN Code-wise Sales"
              columns={['PIN Code', 'Sold', 'Revenue']}
              rows={report?.pincodeSales}
              emptyText="No PIN code sales match these filters."
              renderRow={(r) => (
                <tr key={r.pincode} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-bold text-slate-800">{r.pincode}</td>
                  <td className="px-4 py-2.5">{r.count}</td>
                  <td className="px-4 py-2.5 font-bold">{money(r.revenue)}</td>
                </tr>
              )}
            />
            <TableCard
              title="Partner-wise Jobs & Payouts"
              columns={['Partner', 'Total', 'Done', 'Pending', 'Credited', 'Pending Pay']}
              rows={report?.partnerJobs}
              emptyText="No partner AMC jobs recorded yet."
              renderRow={(r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5"><p className="font-bold text-slate-800">{r.name}</p><p className="text-[10px] text-slate-400">{r.phone}</p></td>
                  <td className="px-4 py-2.5">{r.totalJobs}</td>
                  <td className="px-4 py-2.5 text-emerald-700 font-semibold">{r.completedJobs}</td>
                  <td className="px-4 py-2.5 text-amber-700">{r.pendingJobs}</td>
                  <td className="px-4 py-2.5 font-bold">{money(r.approvedPayout)}</td>
                  <td className="px-4 py-2.5 text-amber-800 font-semibold">{money(r.pendingPayout)}</td>
                </tr>
              )}
            />
          </div>
          {report?.generatedAt && (
            <p className="text-right text-[11px] text-slate-400">
              Snapshot generated at {new Date(report.generatedAt).toLocaleString('en-IN')}
            </p>
          )}
        </>
      )}
    </div>
  );
}

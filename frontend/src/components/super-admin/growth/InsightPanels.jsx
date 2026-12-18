import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { apiRequest } from '../../../lib/apiClient';
import { ErrorNote, Field, inputClass, PrimaryButton, SecondaryButton, Toggle } from '../catalogue/ui';
import { day, money, StatusChip } from '../../service-provider/growth/shared';

const API = '/super-admin/partner-growth';
const CARD = 'rounded-2xl border border-slate-200 bg-white p-4';
const emptyAward = () => ({ partner: '', kind: 'award', title: '', detail: '', hallOfFame: false, requestId: crypto.randomUUID() });

export function RecognitionPanel({ onToast }) {
  const [form, setForm] = useState(emptyAward);
  const [history, setHistory] = useState(null);
  const [partner, setPartner] = useState('');
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const load = useCallback(async () => {
    try {
      // Everything for one partner, or recent recognition for all.
      const query = new URLSearchParams(filter ? { partner: filter } : { kinds: 'award|recognition|certification' });
      setHistory(await apiRequest(`${API}/history?${query}`, { auth: true, silentError: true }));
      setHistoryError('');
    } catch (err) {
      setHistory([]);
      setHistoryError(err.message || 'Could not load history.');
    }
  }, [filter]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await apiRequest(`${API}/recognition`, { method: 'POST', auth: true, silentError: true, body: form });
      onToast(`${form.title} added. The partner has been notified.`);
      setForm(emptyAward());
      await load();
    } catch (err) {
      setError(err.message || 'Could not add the recognition.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <form onSubmit={submit} className={`${CARD} flex flex-col gap-4`}>
        <div><h2 className="text-base font-extrabold text-[#0A2257]">Recognise a partner</h2><p className="text-xs text-slate-600">For awards, certificates and recognition only. Anything that pays money must be a benefit, with a budget and approvals.</p></div>
        <Field label="Partner ID"><input required placeholder="PROV-273" className={inputClass} value={form.partner} onChange={set('partner')} /></Field>
        <Field label="Type"><select className={inputClass} value={form.kind} onChange={set('kind')}><option value="award">Award</option><option value="recognition">Recognition</option><option value="certification">Certification</option></select></Field>
        <Field label="Title"><input required maxLength={80} placeholder="Partner of the Month" className={inputClass} value={form.title} onChange={set('title')} /></Field>
        <Field label="Message to the partner"><textarea rows={2} maxLength={500} className={inputClass} value={form.detail} onChange={set('detail')} /></Field>
        <Toggle label="Add to Hall of Fame" checked={form.hallOfFame} onChange={(v) => setForm({ ...form, hallOfFame: v })} />
        <ErrorNote message={error} />
        <div><PrimaryButton type="submit" disabled={busy}>Add recognition</PrimaryButton></div>
      </form>
      <section className={CARD}>
        <h2 className="text-base font-extrabold text-[#0A2257]">{filter ? `Full history of ${filter}` : 'Recent recognition'}</h2>
        <form onSubmit={(e) => { e.preventDefault(); setFilter(partner.trim()); }} className="my-3 flex gap-2">
          <input aria-label="Partner ID for full history" placeholder="Partner ID for their full history" className={inputClass} value={partner} onChange={(e) => setPartner(e.target.value)} />
          <SecondaryButton type="submit">Show</SecondaryButton>
        </form>
        <ErrorNote message={historyError} />
        {!history && <Loader2 className="mx-auto animate-spin text-slate-400" />}
        {history?.length === 0 && !historyError && <p className="text-sm text-slate-600">Nothing recorded yet.</p>}
        <ol className="flex max-h-[34rem] flex-col gap-3 overflow-y-auto">
          {history?.map((h) => (
            <li key={h.id} className="border-t border-slate-100 pt-3 text-sm text-slate-700">
              <span className="font-bold text-slate-800">{h.title}</span>{h.meta?.hallOfFame && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">Hall of Fame</span>}
              <span className="block text-xs text-slate-600">{h.partner?.name} ({h.partner?.humanId}) · {day(h.createdAt)}{h.actor?.name ? ` · by ${h.actor.name}` : ''}</span>
              {h.detail && <span className="block text-xs">{h.detail}</span>}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function Table({ title, head, rows, empty = 'Nothing to show yet.' }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <h3 className="p-4 text-sm font-extrabold text-[#0A2257]">{title}</h3>
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" aria-label={title}>
            <thead className="bg-slate-50 text-left text-xs text-slate-600"><tr>{head.map((h) => <th key={h} className="p-3">{h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-slate-100">{r.map((c, j) => <td key={j} className="p-3 text-slate-700">{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : <p className="px-4 pb-4 text-sm text-slate-600">{empty}</p>}
    </section>
  );
}

export function ReportsPanel() {
  const [r, setR] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    apiRequest(`${API}/reports`, { auth: true, silentError: true }).then(setR).catch((err) => setError(err.message || 'Could not load reports.'));
  }, []);
  if (error) return <ErrorNote message={error} />;
  if (!r) return <Loader2 className="mx-auto my-10 animate-spin text-slate-400" />;
  const tiles = [
    ['Active partners', r.totals.partners], ['Total claims', r.totals.claims], ['Open claims', r.totals.open], ['Approved', r.totals.approved], ['Rejected', r.totals.rejected],
    ['Budget allocated', money(r.funds.allocated)], ['Paid', money(r.funds.spent)], ['Approved, not paid', money(r.funds.reserved)], ['Remaining', money(r.funds.remaining)], ['Average cost per paid partner', money(r.totals.costPerPaidPartner)],
  ];
  return (
    <div className="flex flex-col gap-5">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {tiles.map(([label, value]) => <div key={label} className={CARD}><dt className="text-xs text-slate-600">{label}</dt><dd className="mt-1 text-lg font-black text-[#0A2257]">{value}</dd></div>)}
      </dl>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Table title="Partners and cost by rank" head={['Rank', 'Active partners', 'Benefits paid', 'Average per partner']} rows={r.byRank.map((x) => [`${x.abbr} - ${x.name}`, x.partners, money(x.paid), x.partners ? money(x.paid / x.partners) : '—'])} />
        <Table title="Loyalty tenure and retention" head={['Time with NCC', 'Active', 'All who joined', 'Still active']} rows={r.byTenure.map((x) => [x.label, x.active, x.total, x.retention === null ? '—' : `${x.retention}%`])} />
        <Table title="Rank promotions (last 12 months)" head={['Month', 'Promotions']} rows={r.promotions.map((x) => [x.month, x.count])} empty="No promotions recorded yet." />
        <Table title="Upcoming anniversaries" head={['Partner', 'Date', 'Years', 'Milestone']} rows={r.anniversaries.map((x) => [`${x.name} (${x.humanId || '-'})`, day(x.date), x.years, x.milestone || '—'])} empty="None coming up." />
      </div>
      <Table title="Benefits, eligibility and fund use" head={['Benefit', 'Status', 'Partners eligible now', 'Claims', 'Budget', 'Approved, not paid', 'Paid']} rows={r.schemes.map((x) => [x.name, <StatusChip key="s" status={x.status} />, x.eligible ?? '—', x.claims, x.budget ? money(x.budget) : '—', money(x.reserved), money(x.paid)])} />
      <p className="text-xs text-slate-600">&quot;Still active&quot; compares active and inactive partner accounts by time since joining. NCC does not record leaving dates, so it is not a month-by-month retention rate.</p>
    </div>
  );
}

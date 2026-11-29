import { useCallback, useEffect, useState } from 'react';
import { FileText, Loader2, Search } from 'lucide-react';
import { apiRequest } from '../../../lib/apiClient';
import { ErrorNote, Field, inputClass, Modal, PrimaryButton, SecondaryButton, toolbarControlClass } from '../catalogue/ui';
import { Criteria, day, DocumentPreview, money, StatusChip } from '../../service-provider/growth/shared';

const API = '/super-admin/partner-growth/claims';

// The steps open to an admin from each status, main one first. `fields` are
// what the step asks for. The server checks every one again.
const ACTIONS = {
  check: { label: 'Check eligibility', fields: [] },
  review: { label: 'Start review', fields: [] },
  request_info: { label: 'Ask for information', fields: ['message'], prompt: 'What does the partner need to send?' },
  approve: { label: 'Approve', fields: ['amount', 'note'] },
  reject: { label: 'Reject', fields: ['message'], prompt: 'Reason (the partner will see this)' },
  fulfil: { label: 'Record payout / fulfilment', fields: ['payout'] },
  close: { label: 'Close claim', fields: [] },
};
const NEXT = {
  Submitted: ['check', 'reject'],
  'Eligibility Check': ['review', 'request_info', 'reject'],
  'Under Review': ['approve', 'request_info', 'reject'],
  'Information Required': ['reject'],
  Approved: ['fulfil', 'reject'],
  'Finance Processing': ['fulfil', 'reject'],
  'Paid/Fulfilled': ['close'],
  Rejected: ['close'],
};

function ClaimModal({ id, permissions, onClose, onChanged }) {
  const [claim, setClaim] = useState(null);
  const [action, setAction] = useState(null);
  const [form, setForm] = useState({ message: '', amount: '', method: 'Bank transfer', reference: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  useEffect(() => {
    apiRequest(`${API}/${id}`, { auth: true, silentError: true }).then(setClaim).catch((err) => setError(err.message));
  }, [id]);

  const financial = claim?.snapshot.financial;
  const allowed = (a) => permissions.includes((a === 'fulfil' && financial) || claim.status === 'Finance Processing' ? 'welfare:finance' : 'welfare:review');
  const choose = (a) => {
    setError('');
    setForm({ message: '', amount: String(claim.requestedAmount || ''), method: 'Bank transfer', reference: '' });
    if (ACTIONS[a].fields.length) setAction(a);
    else act(a, {});
  };
  const act = async (a, body) => {
    setBusy(true);
    setError('');
    try {
      setClaim(await apiRequest(`${API}/${id}/actions`, { method: 'POST', auth: true, silentError: true, body: { action: a, ...body } }));
      setAction(null);
      onChanged();
    } catch (err) {
      setError(err.message || 'Could not update the claim.');
    } finally {
      setBusy(false);
    }
  };
  const submit = (e) => {
    e.preventDefault();
    act(action, {
      ...(form.message ? { message: form.message } : {}),
      ...(action === 'approve' && financial ? { amount: Number(form.amount) } : {}),
      ...(action === 'fulfil' ? { method: financial ? form.method : 'Fulfilled', reference: form.reference } : {}),
    });
  };
  const open = async (doc) => {
    setError('');
    try {
      setPreview(await apiRequest(`${API}/${id}/documents/${doc.id || doc._id}`, { auth: true, silentError: true }));
    } catch (err) {
      setError(err.message || 'Could not open the document.');
    }
  };

  if (!claim) return <Modal title="Claim" onClose={onClose}>{error ? <ErrorNote message={error} /> : <Loader2 className="mx-auto animate-spin text-slate-400" />}</Modal>;
  const s = claim.snapshot;
  const steps = (NEXT[claim.status] || []).filter(allowed);
  return (
    <>
      <Modal title={`${claim.humanId} - ${s.name}`} subtitle={`${claim.partner?.name || 'Partner'} (${claim.partner?.humanId || '-'}) · ${day(claim.createdAt)}`} onClose={onClose} width="max-w-4xl">
        <div className="grid gap-5 md:grid-cols-2">
          <div className="flex flex-col gap-4 text-sm text-slate-700">
            <div><StatusChip status={claim.status} /></div>
            {financial && <p>Claimed <strong>{money(claim.requestedAmount)}</strong>{claim.approvedAmount > 0 && <> · Approved <strong>{money(claim.approvedAmount)}</strong>{claim.approvedBy?.name ? ` by ${claim.approvedBy.name}` : ''}</>}</p>}
            {claim.payout?.at && <p>{financial ? `Paid by ${claim.payout.method}, ref ${claim.payout.reference}` : 'Provided'} on {day(claim.payout.at)}{claim.payout.by?.name ? `, recorded by ${claim.payout.by.name}` : ''}</p>}
            {claim.note && <p><strong>Partner&apos;s note:</strong> {claim.note}</p>}
            {claim.rejectionReason && <p><strong>Rejected:</strong> {claim.rejectionReason}</p>}
            <div>
              <h4 className="mb-1 font-bold text-slate-800">When they applied</h4>
              <p>{s.facts.jobs.toLocaleString('en-IN')} eligible jobs · rating {s.facts.rating} · {s.facts.years} years · {s.facts.cities.join(', ') || 'no city'}</p>
              <p className="text-xs text-slate-600">Rules version {s.version}. Later edits to the benefit do not change this claim.</p>
            </div>
            {claim.eligibilityCheck?.rules && <div><h4 className="mb-2 font-bold text-slate-800">Eligibility check · {claim.eligibilityCheck.met ? 'met' : 'not met'}</h4><Criteria rules={claim.eligibilityCheck.rules} /></div>}
            {s.otherConditions && <p><strong>Also check:</strong> {s.otherConditions}</p>}
            <div>
              <h4 className="mb-1 font-bold text-slate-800">Documents</h4>
              {s.requiredDocuments.length > 0 && <p className="text-xs text-slate-600">Required: {s.requiredDocuments.join(', ')}</p>}
              {!claim.documents.length && <p>None</p>}
              {claim.documents.map((d) => <button key={d.id || d._id} type="button" onClick={() => open(d)} className="flex items-center gap-2 py-1.5 font-semibold text-blue-700 hover:underline cursor-pointer"><FileText size={15} /> {d.name}</button>)}
              {claim.documents.length > 0 && <p className="text-xs text-slate-600">Each time a document is opened, it is logged.</p>}
            </div>
          </div>
          <div>
            <h4 className="mb-2 text-sm font-bold text-slate-800">Timeline</h4>
            <ol className="flex flex-col gap-3 border-l-2 border-blue-200 pl-4">
              {claim.timeline.map((t) => (
                <li key={`${t.status}-${t.at}`} className="text-sm text-slate-700">
                  <span className="block font-bold text-slate-800">{t.status}{t.amount ? ` · ${money(t.amount)}` : ''}</span>
                  {t.message}
                  <span className="block text-xs text-slate-600">{t.actorName || t.actorKind} · {new Date(t.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
        <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-4">
          <ErrorNote message={error} />
          {action ? (
            <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2" aria-label={ACTIONS[action].label}>
              {action === 'approve' && financial && <Field label="Amount to approve (₹)"><input type="number" min="1" step="0.01" max={claim.requestedAmount} required className={inputClass} value={form.amount} onChange={set('amount')} /></Field>}
              {action === 'fulfil' && financial && <Field label="Paid by"><select className={inputClass} value={form.method} onChange={set('method')}><option>Bank transfer</option><option>UPI</option><option>Cheque</option><option>Other</option></select></Field>}
              {action === 'fulfil' && <Field label={financial ? 'Payment reference' : 'Delivery or voucher reference (optional)'}><input required={financial} maxLength={100} className={inputClass} value={form.reference} onChange={set('reference')} /></Field>}
              {action === 'fulfil' && financial && <p className="text-xs font-semibold text-amber-800 sm:col-span-2">This only records a payment you have already made. It does not send money.</p>}
              <Field label={ACTIONS[action].prompt || 'Note (optional)'} className="sm:col-span-2"><textarea rows={2} maxLength={1000} required={ACTIONS[action].fields.includes('message')} className={inputClass} value={form.message} onChange={set('message')} /></Field>
              <div className="flex justify-end gap-2 sm:col-span-2"><SecondaryButton type="button" onClick={() => setAction(null)}>Back</SecondaryButton><PrimaryButton type="submit" disabled={busy}>{ACTIONS[action].label}</PrimaryButton></div>
            </form>
          ) : (
            <div className="flex flex-wrap justify-end gap-2">
              {!steps.length && claim.status !== 'Closed' && <p className="text-xs text-slate-600">{claim.status === 'Information Required' ? 'Waiting for the partner.' : 'The next step needs a different permission.'}</p>}
              {steps.map((a, i) => (i === 0 && a !== 'reject'
                ? <PrimaryButton key={a} disabled={busy} onClick={() => choose(a)}>{ACTIONS[a].label}</PrimaryButton>
                : <SecondaryButton key={a} disabled={busy} onClick={() => choose(a)}>{ACTIONS[a].label}</SecondaryButton>))}
            </div>
          )}
        </div>
      </Modal>
      {preview && <DocumentPreview document={preview} onClose={() => setPreview(null)} />}
    </>
  );
}

export default function ClaimsPanel({ permissions, statuses }) {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('');
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const query = new URLSearchParams({ page, ...(status ? { status } : {}), ...(search ? { search } : {}) });
      setData(await apiRequest(`${API}?${query}`, { auth: true, silentError: true }));
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load claims.');
    }
  }, [page, status, search]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <h2 className="text-base font-extrabold text-[#0A2257]">Claims &amp; Approvals</h2>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Claim status" className={toolbarControlClass} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            {statuses.map((x) => <option key={x} value={x}>{x} ({data?.counts[x] || 0})</option>)}
          </select>
          <form onSubmit={(e) => { e.preventDefault(); setSearch(text.trim()); setPage(1); }} className="flex gap-2">
            <input aria-label="Search claims" placeholder="Claim, partner or benefit" className={toolbarControlClass} value={text} onChange={(e) => setText(e.target.value)} />
            <SecondaryButton type="submit" aria-label="Search"><Search size={14} /></SecondaryButton>
          </form>
        </div>
      </div>
      <div className="px-4"><ErrorNote message={error} /></div>
      {!data && !error && <Loader2 className="mx-auto my-8 animate-spin text-slate-400" />}
      {data && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" aria-label="Benefit claims">
            <thead className="bg-slate-50 text-left text-xs text-slate-600"><tr><th className="p-3">Claim</th><th className="p-3">Partner</th><th className="p-3">Benefit</th><th className="p-3">Amount</th><th className="p-3">Status</th><th className="p-3">Date</th></tr></thead>
            <tbody>
              {data.items.map((c) => (
                <tr key={c.id} className="border-t border-slate-100">
                  <td className="p-3"><button type="button" onClick={() => setOpenId(c.id)} className="font-bold text-blue-700 hover:underline cursor-pointer">{c.humanId}</button></td>
                  <td className="p-3">{c.partner?.name || '-'}<span className="block text-xs text-slate-600">{c.partner?.humanId}</span></td>
                  <td className="p-3">{c.snapshot.name}</td>
                  <td className="p-3">{c.snapshot.financial ? money(c.approvedAmount || c.requestedAmount) : '—'}</td>
                  <td className="p-3"><StatusChip status={c.status} /></td>
                  <td className="whitespace-nowrap p-3">{day(c.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.items.length && <p className="p-8 text-center text-sm text-slate-600">No claims found.</p>}
        </div>
      )}
      {pages > 1 && <div className="flex items-center justify-end gap-3 border-t border-slate-100 p-3 text-xs text-slate-600"><SecondaryButton disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</SecondaryButton>Page {page} of {pages}<SecondaryButton disabled={page === pages} onClick={() => setPage(page + 1)}>Next</SecondaryButton></div>}
      {openId && <ClaimModal id={openId} permissions={permissions} onClose={() => setOpenId(null)} onChanged={load} />}
    </section>
  );
}

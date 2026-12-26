import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, FileText, Image, RefreshCw, Search } from 'lucide-react';
import Sidebar from '../../components/super-admin/Sidebar';
import Topbar from '../../components/super-admin/Topbar';
import ProtectionInvoice from '../../components/appliances/ProtectionInvoice';
import PdfPreview from '../../components/appliances/PdfPreview';
import { apiDownload, apiRequest } from '../../lib/apiClient';
import { Modal, ErrorNote, PrimaryButton, SecondaryButton } from '../../components/super-admin/catalogue/ui';

// Super Admin → Plan Verification (client Buy Section brief). NCC Shield and
// AMC purchases wait here after payment. Approving activates the plan and
// issues its certificate; rejecting cancels it and asks for a refund decision.

// AMC has its own section (Super Admin → AMC); only AMCs bought the older way, with photos
// before activation, still finish their verification here.
const KINDS = [{ id: 'extended-warranty', label: 'NCC Shield' }, { id: 'amc', label: 'Older AMC' }];
const STATUSES = ['Under Review', 'More Info Needed', 'Awaiting Documents', 'Approved', 'Rejected', 'Refund to decide'];
const DOC_LABELS = { invoice: 'Purchase invoice', product: 'Product photo', serial: 'Serial / IMEI label', other: 'Other document' };
const AGE = { under2: 'Less than 2 years', from2to5: '2 to 5 years', over5: 'More than 5 years' };
const date = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '-');
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const tone = (s) => ({ 'Under Review': 'bg-blue-50 text-blue-700', 'More Info Needed': 'bg-amber-50 text-amber-800', 'Awaiting Documents': 'bg-slate-100 text-slate-600', Approved: 'bg-emerald-50 text-emerald-700', Rejected: 'bg-red-50 text-red-700' }[s] || 'bg-slate-100 text-slate-600');

function DocumentViewer({ kind, id, doc, onClose }) {
  const [url, setUrl] = useState(null), [error, setError] = useState('');
  const latest = useRef(null);
  useEffect(() => {
    let alive = true;
    apiDownload(`/super-admin/protection-verification/${kind}/${id}/documents/${doc.fileId}`)
      .then((blob) => { if (!alive) return; latest.current = URL.createObjectURL(blob); setUrl(latest.current); })
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; if (latest.current) URL.revokeObjectURL(latest.current); };
  }, [kind, id, doc.fileId]);
  return <Modal title={DOC_LABELS[doc.kind]} subtitle={doc.name} onClose={onClose} width="max-w-4xl">
    <ErrorNote message={error} />
    {!url && !error && <p className="text-sm text-slate-500">Opening…</p>}
    {url && (doc.mimeType === 'application/pdf' ? <PdfPreview url={url} /> : <img src={url} alt={doc.name} className="mx-auto max-h-[70vh] rounded-xl" />)}
    <p className="mt-3 text-xs text-slate-500">Check that the photo shows the actual product, that it is not a stock or edited image, and that the serial number matches what the customer entered.</p>
  </Modal>;
}

function Detail({ kind, id, onClose, onDecided }) {
  const [data, setData] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [note, setNote] = useState(''), [viewing, setViewing] = useState(null), [revision, setRevision] = useState(0);
  useEffect(() => {
    let alive = true;
    apiRequest(`/super-admin/protection-verification/${kind}/${id}`, { auth: true }).then((d) => alive && setData(d)).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [kind, id, revision]);
  async function act(path, body) {
    setBusy(true); setError('');
    try { setData(await apiRequest(`/super-admin/protection-verification/${kind}/${id}/${path}`, { method: 'POST', auth: true, body })); setNote(''); onDecided(); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const p = data?.purchase, a = p?.activation, snap = p?.planSnapshot || {};
  const info = p ? [
    ['Order', p.humanId], ['Plan', snap.name || p.planName || p.plan?.name], ['Paid', `${money(data.amount)} · ${data.payment ? `${data.payment.status} (${data.payment.reference || data.payment.method})` : 'no online payment'}`],
    ['Customer', `${p.user?.name || p.contact?.name || '-'} · ${p.user?.phone || p.contact?.phone || ''}`], ['Contact at checkout', p.contact ? `${p.contact.name} · ${p.contact.phone}${p.contact.email ? ` · ${p.contact.email}` : ''}` : '-'],
    ['Address', p.address?.line ? `${p.address.line}, ${p.address.city}, ${p.address.state} ${p.address.pincode}` : p.pincode],
    ['Product', `${p.brand} · ${p.applianceCategory}`], ['Model', p.model || p.modelNumber], ['Serial / IMEI entered', a?.serialNumber || '-'],
    ['Purchase date', p.purchaseDate || p.installationDate || p.appliance?.purchaseDate ? new Date(p.purchaseDate || p.installationDate || p.appliance.purchaseDate).toLocaleDateString('en-IN') : '-'],
    ...(kind === 'amc' ? [['Units', p.units || 1], ['Age band', AGE[p.ageBand] || '-'], ['Condition', p.condition || '-']] : [['Invoice value', p.invoiceValue ? money(p.invoiceValue) : '-']]),
    ['Sent for review', date(a?.submittedAt)],
  ] : [];
  return <Modal title={`${kind === 'amc' ? 'AMC plan' : 'NCC Shield'} verification`} subtitle={p ? `${p.humanId} · ${a.status}` : 'Loading…'} onClose={onClose} width="max-w-4xl">
    <ErrorNote message={error} />
    {!data && !error && <p className="text-sm text-slate-500">Loading…</p>}
    {p && <div className="space-y-5">
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">{info.map(([k, v]) => <div key={k} className="border-b border-slate-100 pb-1.5"><dt className="text-[10px] font-black uppercase tracking-wider text-slate-400">{k}</dt><dd className="font-semibold text-slate-800 break-words">{v ?? '-'}</dd></div>)}</dl>
      <div>
        <h4 className="text-xs font-black uppercase tracking-wider text-slate-500">Documents & photos</h4>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {data.invoice && <div className="flex items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm"><FileText size={16} className="text-[#0D47A1]" /><span className="flex-1 truncate">Invoice from checkout: {data.invoice.name}</span><ProtectionInvoice checkoutKey={data.invoice.checkoutKey} /></div>}
          {a.documents.map((d) => <button key={d.fileId} type="button" onClick={() => setViewing(d)} className="flex items-center gap-2 rounded-xl border border-slate-200 p-3 text-left text-sm hover:border-[#0D47A1] cursor-pointer">{d.mimeType === 'application/pdf' ? <FileText size={16} className="text-[#0D47A1]" /> : <Image size={16} className="text-[#0D47A1]" />}<span className="min-w-0 flex-1"><span className="block text-[10px] font-black uppercase text-slate-400">{DOC_LABELS[d.kind]}{d.source === 'appliance' ? ' · from saved appliance' : ''}</span><span className="block truncate">{d.name}</span></span></button>)}
          {!a.documents.length && !data.invoice && <p className="text-sm text-slate-500">Nothing uploaded yet.</p>}
        </div>
        {data.missing.length > 0 && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">Still missing: {data.missing.join(', ')}.</p>}
      </div>
      {a.customerNote && <p className="rounded-lg bg-slate-50 p-3 text-sm"><strong>Last message to customer:</strong> {a.customerNote}</p>}
      <div>
        <h4 className="text-xs font-black uppercase tracking-wider text-slate-500">History</h4>
        <ol className="mt-2 space-y-1 text-xs text-slate-600">{a.history.map((h, i) => <li key={i}>{date(h.at)} · <strong>{h.action}</strong>{h.byRole !== 'system' ? ` (${h.byRole})` : ''}{h.note ? ` — ${h.note}` : ''}</li>)}</ol>
      </div>
      {['Under Review', 'More Info Needed', 'Awaiting Documents'].includes(a.status) && <div className="rounded-2xl border border-slate-200 p-4">
        <label className="block text-xs font-bold text-slate-600">Message to the customer (required to reject or ask for more)<textarea aria-label="Message to customer" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-sm" placeholder="e.g. The serial number in the photo does not match. Upload a clear photo of the label." /></label>
        <div className="mt-3 flex flex-wrap gap-2">
          {a.status === 'Under Review' && <PrimaryButton type="button" disabled={busy} onClick={() => act('decision', { action: 'approve', ...(note.trim() ? { note: note.trim() } : {}) })}>Approve & activate</PrimaryButton>}
          {a.status === 'Under Review' && <SecondaryButton type="button" disabled={busy} onClick={() => act('decision', { action: 'request-info', note: note.trim() })}>Ask for more information</SecondaryButton>}
          <button type="button" disabled={busy} onClick={() => window.confirm('Reject this purchase? The plan will be cancelled and you will then decide the refund.') && act('decision', { action: 'reject', note: note.trim() })} className="rounded-xl border border-red-200 px-4 py-2 text-xs font-bold text-red-700 hover:bg-red-50 cursor-pointer">Reject</button>
        </div>
        {a.status !== 'Under Review' && <p className="mt-2 text-xs text-slate-500">Approve becomes available when the customer sends the purchase for review.</p>}
      </div>}
      {a.status === 'Approved' && <p className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800"><CheckCircle2 size={18} />{kind !== 'amc' && p.validFrom && new Date(p.validFrom) > new Date() ? `Approved, cover starts ${new Date(p.validFrom).toLocaleDateString('en-IN')}` : 'Active'} · certificate {a.certificateNumber} · cover until {new Date(kind === 'amc' ? p.expiryDate : p.validTill).toLocaleDateString('en-IN')}</p>}
      {a.status === 'Rejected' && <div className="rounded-2xl border border-slate-200 p-4 text-sm">
        <p><strong>Refund:</strong> {a.refund.status}{a.refund.amount ? ` · ${money(a.refund.amount)}` : ''}{a.refund.reference ? ` · ${a.refund.reference}` : ''}{a.refund.note ? ` · ${a.refund.note}` : ''}</p>
        {a.refund.status === 'To decide' && <>
          <label className="mt-3 block text-xs font-bold text-slate-600">Note (required if not refunding)<textarea aria-label="Refund note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-sm" /></label>
          <div className="mt-3 flex flex-wrap gap-2">
            <PrimaryButton type="button" disabled={busy} onClick={() => window.confirm(`Refund ${money(a.refund.amount)} to the customer's original payment method through Razorpay?`) && act('refund', { action: 'refund', ...(note.trim() ? { note: note.trim() } : {}) })}>Refund {money(a.refund.amount)} via Razorpay</PrimaryButton>
            <SecondaryButton type="button" disabled={busy} onClick={() => act('refund', { action: 'no-refund', note: note.trim() })}>Do not refund</SecondaryButton>
          </div>
        </>}
        {a.refund.status === 'Processing' && <button type="button" onClick={() => setRevision((n) => n + 1)} className="mt-2 flex items-center gap-1 text-xs font-bold text-[#0D47A1]"><RefreshCw size={14} />Refresh</button>}
      </div>}
    </div>}
    {viewing && <DocumentViewer kind={kind} id={id} doc={viewing} onClose={() => setViewing(null)} />}
  </Modal>;
}

export default function PlanVerification() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const kind = KINDS.some((k) => k.id === params.get('kind')) ? params.get('kind') : 'extended-warranty';
  const status = STATUSES.includes(params.get('status')) ? params.get('status') : 'Under Review';
  const [rows, setRows] = useState(null), [summary, setSummary] = useState(null), [error, setError] = useState(''), [search, setSearch] = useState(''), [open, setOpen] = useState(null);
  const [revision, setRevision] = useState(0);
  const load = useCallback(() => setRevision((n) => n + 1), []);
  useEffect(() => {
    let alive = true;
    const q = new URLSearchParams({ kind, status, ...(search.trim() ? { search: search.trim() } : {}) });
    Promise.all([apiRequest(`/super-admin/protection-verification?${q}`, { auth: true }), apiRequest('/super-admin/protection-verification/summary', { auth: true })])
      .then(([list, s]) => { if (!alive) return; setRows(list); setSummary(s); setError(''); })
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [kind, status, search, revision]);
  const count = (k, s) => (s === 'Refund to decide' ? summary?.[k]?.refundsToDecide : summary?.[k]?.[s]) ?? 0;
  const olderAmc = kind === 'amc' || STATUSES.some((st) => !['Approved', 'Rejected'].includes(st) && count('amc', st) > 0);
  const kinds = KINDS.filter((k) => k.id !== 'amc' || olderAmc);

  return <div className="min-h-screen bg-[#F8FAFC] flex text-slate-800">
    <Sidebar />
    <div className="flex-1 ml-64 min-h-screen flex flex-col min-w-0">
      <Topbar title="Plan Verification" subtitle="NCC Shield purchases activate only after you verify the invoice, product photos and serial number. AMCs are checked by the technician on the first visit (Super Admin → AMC)." />
      <div className="p-6 space-y-5 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Plan type" className="flex gap-1 bg-slate-100 p-1 rounded-xl">{kinds.map((k) => <button key={k.id} type="button" role="tab" aria-selected={kind === k.id} onClick={() => setParams({ kind: k.id, status })} className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${kind === k.id ? 'bg-white text-[#0D47A1] shadow-sm' : 'text-slate-500'}`}>{k.label} ({count(k.id, 'Under Review')} to review)</button>)}</div>
          <button type="button" onClick={() => navigate('/super-admin/warranty-registrations')} className="text-xs font-bold text-[#0D47A1] underline cursor-pointer">Older warranty registrations</button>
        </div>
        <div className="flex flex-wrap gap-2">{STATUSES.map((s) => <button key={s} type="button" aria-pressed={status === s} onClick={() => setParams({ kind, status: s })} className={`rounded-full border px-3 py-1.5 text-xs font-bold cursor-pointer ${status === s ? 'border-[#0D47A1] bg-[#0D47A1] text-white' : 'border-slate-200 bg-white text-slate-600'}`}>{s} ({count(kind, s)})</button>)}</div>
        <div className="relative w-80"><Search size={16} className="absolute left-3 top-3 text-slate-400" /><input aria-label="Search verifications" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Order, brand, model, serial, customer" className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm" /></div>
        <ErrorNote message={error} />
        <div className="bg-white rounded-2xl border border-[#E2E8F0] overflow-x-auto shadow-sm">
          <table className="w-full text-left text-sm">
            <thead><tr className="bg-slate-50 text-[11px] uppercase font-black tracking-wider text-slate-400"><th className="p-3 pl-5">Order</th><th className="p-3">Customer</th><th className="p-3">Product</th><th className="p-3">Serial / IMEI</th><th className="p-3">Files</th><th className="p-3">Sent</th><th className="p-3">Status</th><th className="p-3 pr-5" /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows === null && <tr><td colSpan={8} className="p-6 text-center text-slate-400 font-semibold">Loading…</td></tr>}
              {rows?.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-slate-400 font-semibold">Nothing here.</td></tr>}
              {rows?.map((r) => <tr key={r.id} className="hover:bg-slate-50">
                <td className="p-3 pl-5"><p className="font-bold">{r.number}</p><p className="text-[11px] text-slate-500">{r.plan}{r.units > 1 ? ` · ${r.units} units` : ''}</p></td>
                <td className="p-3">{r.customer?.name}<p className="text-[11px] text-slate-500">{r.customer?.phone}</p></td>
                <td className="p-3">{r.brand} {r.category}<p className="text-[11px] text-slate-500">{r.model}</p></td>
                <td className="p-3 font-mono text-xs">{r.serialNumber || '-'}</td>
                <td className="p-3">{r.documents}</td>
                <td className="p-3 text-xs">{date(r.submittedAt || r.paidAt)}</td>
                <td className="p-3"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${tone(r.status)}`}>{r.status}</span>{r.refund !== 'Not needed' && <p className="mt-1 text-[10px] text-slate-500">Refund: {r.refund}</p>}</td>
                <td className="p-3 pr-5 text-right"><button type="button" onClick={() => setOpen(r.id)} className="rounded-lg bg-[#0D47A1] px-3 py-1.5 text-xs font-bold text-white cursor-pointer">Open</button></td>
              </tr>)}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-slate-500">Approving starts the full cover period from today and issues the customer's certificate. Rejecting cancels the plan; you then refund it through Razorpay or record why it is not refunded.</p>
      </div>
    </div>
    {open && <Detail kind={kind} id={open} onClose={() => setOpen(null)} onDecided={load} />}

  </div>;
}

import { useEffect, useRef, useState } from 'react';
import { BadgeCheck, Clock3, FileText, Image, Trash2, Upload, X } from 'lucide-react';
import { apiDownload, apiRequest } from '../../lib/apiClient';
import ApplianceDialog from '../appliances/ApplianceDialog';
import PdfPreview from '../appliances/PdfPreview';

// "Activate your plan - complete product verification" (client Buy Section
// brief). The customer adds the invoice, product photos and the serial / IMEI
// label, then sends the plan to NCC. NCC approves, rejects or asks for more.

export const DOC_LABELS = { invoice: 'Purchase invoice', product: 'Product photo', serial: 'Serial number / IMEI label', other: 'Other document' };
const EDITABLE = ['Awaiting Documents', 'More Info Needed'];
const panel = 'rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6';

export default function VerificationPanel({ kind, purchase, missing = [], invoiceName, onChanged }) {
  const activation = purchase.activation;
  const amc = kind === 'amc';
  const [docKind, setDocKind] = useState(amc ? 'product' : 'invoice');
  const [serial, setSerial] = useState(activation?.serialNumber || '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [preview, setPreview] = useState(null);
  const url = useRef(null);
  useEffect(() => () => { if (url.current) URL.revokeObjectURL(url.current); }, []);
  if (!activation?.required) return null;
  const base = `/warranty-amc/activation/${kind}/${purchase.id}`;
  const editable = purchase.paid && EDITABLE.includes(activation.status);
  const label = amc ? 'AMC plan' : 'NCC Shield';

  async function upload(file) {
    if (!file) return;
    setError('');
    if (file.size > 10 * 1024 * 1024) return setError('Choose a file up to 10 MB.');
    setBusy(true);
    try {
      const form = new FormData(); form.append('kind', docKind); form.append('file', file);
      await apiRequest(`${base}/documents`, { method: 'POST', auth: true, body: form });
      await onChanged();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function remove(doc) {
    setBusy(true); setError('');
    try { await apiRequest(`${base}/documents/${doc.fileId}`, { method: 'DELETE', auth: true }); await onChanged(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function open(doc) {
    setBusy(true); setError('');
    try {
      const blob = await apiDownload(`${base}/documents/${doc.fileId}`);
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = URL.createObjectURL(blob);
      setPreview({ ...doc, url: url.current });
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { await apiRequest(`${base}/submit`, { method: 'POST', auth: true, body: { serialNumber: serial.trim(), ...(note.trim() ? { note: note.trim() } : {}) } }); setNote(''); await onChanged(); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  const headline = {
    'Awaiting Documents': `Activate your ${label} – complete product verification`,
    'Under Review': 'NCC is verifying your product',
    'More Info Needed': 'NCC needs more information',
    Approved: `${label} verified and active`,
    Rejected: `${label} could not be activated`,
  }[activation.status];
  const refund = activation.refund?.status;

  return <section id="verification" aria-label="Product verification" className={`${panel} scroll-mt-4`}>
    <div className="flex items-start gap-3">
      {activation.status === 'Approved' ? <BadgeCheck size={24} className="shrink-0 text-emerald-600" /> : activation.status === 'Rejected' ? <X size={24} className="shrink-0 text-red-600" /> : <Clock3 size={24} className="shrink-0 text-blue-700" />}
      <div className="min-w-0"><h2 className="font-extrabold text-slate-900">{headline}</h2>
        <p className="mt-1 text-sm leading-6 text-slate-500">{!purchase.paid ? (amc ? 'Your product photos are saved. Complete the payment to send them to NCC.' : 'Complete the payment, then upload your documents here.')
          : activation.status === 'Awaiting Documents' ? `Payment alone does not activate the plan. Upload the original purchase invoice${amc ? ' if you have it' : ''}, clear photos of the actual product and the serial number${amc ? '' : ' / IMEI'} label, then send them to NCC.`
          : activation.status === 'Under Review' ? 'We are checking your invoice, photos and serial number. We will notify you once the plan is active.'
          : activation.status === 'Approved' ? `Approved on ${new Date(activation.decidedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}. Certificate ${activation.certificateNumber}.`
          : activation.status === 'Rejected' ? 'This plan was not activated.' : 'Add what NCC asked for below and send it again.'}</p></div>
    </div>
    {activation.customerNote && ['More Info Needed', 'Rejected'].includes(activation.status) && <p className={`mt-4 rounded-xl p-3 text-sm leading-6 ${activation.status === 'Rejected' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'}`}><strong>Message from NCC:</strong> {activation.customerNote}</p>}
    {activation.status === 'Rejected' && refund && refund !== 'Not needed' && <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-700"><strong>Payment:</strong> {refund === 'Refunded' ? `Rs.${activation.refund.amount} refunded to your original payment method (ref ${activation.refund.reference}). Banks usually take 5-7 working days.` : refund === 'Not refunded' ? `Not refunded. ${activation.refund.note || ''}` : 'NCC is reviewing your payment and will update you.'}</p>}
    {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

    <h3 className="mt-5 text-xs font-bold uppercase tracking-wide text-slate-500">Documents & photos</h3>
    <div className="mt-2 space-y-2">
      {invoiceName && <div className="flex items-center gap-3 rounded-xl border border-slate-100 p-3 text-sm"><FileText size={18} className="text-blue-700" /><span className="min-w-0 flex-1 truncate"><span className="block text-[11px] font-bold text-slate-500">Purchase invoice (added at checkout)</span>{invoiceName}</span></div>}
      {!activation.documents?.length && !invoiceName ? <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Nothing uploaded yet.</p> : activation.documents.map((doc) => <div key={doc.fileId} className="flex items-center gap-3 rounded-xl border border-slate-100 p-3 text-sm">
        {doc.mimeType === 'application/pdf' ? <FileText size={18} className="text-blue-700" /> : <Image size={18} className="text-blue-700" />}
        <button type="button" onClick={() => open(doc)} className="min-w-0 flex-1 truncate text-left"><span className="block text-[11px] font-bold text-slate-500">{DOC_LABELS[doc.kind]}</span><span className="block truncate">{doc.name}</span></button>
        {editable && <button type="button" disabled={busy} onClick={() => remove(doc)} aria-label={`Remove ${doc.name}`} className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600"><Trash2 size={16} /></button>}
      </div>)}
    </div>

    {editable && <form onSubmit={submit}>
      <div className="mt-4 flex flex-wrap items-end gap-3 rounded-2xl border border-dashed border-blue-200 bg-blue-50/40 p-3">
        <label className="text-xs font-bold text-slate-600">What are you adding?<select aria-label="Verification document type" value={docKind} onChange={(e) => setDocKind(e.target.value)} className="mt-1 block min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm">{Object.entries(DOC_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-blue-900 px-4 text-sm font-bold text-white ${busy ? 'opacity-50' : ''}`}><Upload size={16} />{busy ? 'Please wait…' : 'Upload file'}<input aria-label="Upload verification file" type="file" accept={docKind === 'product' || docKind === 'serial' ? 'image/jpeg,image/png,image/webp' : 'application/pdf,image/jpeg,image/png,image/webp'} disabled={busy} className="sr-only" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} /></label>
      </div>
      <p className="mt-2 text-xs leading-5 text-slate-500">Photos must be of your actual product. Stock, internet or edited images, or photos of another product, are not accepted. PDF, JPG, PNG or WebP up to 10 MB.</p>
      <label className="mt-4 block text-xs font-bold text-slate-600">Serial number{amc ? '' : ' / IMEI'}<input aria-label="Verification serial number" required minLength={3} maxLength={60} value={serial} onChange={(e) => setSerial(e.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-slate-200 px-3 text-[16px] sm:text-sm" /></label>
      {activation.status === 'More Info Needed' && <label className="mt-3 block text-xs font-bold text-slate-600">Message for NCC (optional)<textarea aria-label="Message for NCC" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 p-3 text-[16px] sm:text-sm" /></label>}
      {missing.length > 0 && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">Still needed: {missing.join(', ')}.</p>}
      <button disabled={busy} className="mt-4 min-h-11 w-full rounded-xl bg-yellow-400 px-4 text-sm font-extrabold text-blue-950 disabled:opacity-50">{activation.status === 'More Info Needed' ? 'Send to NCC again' : 'Send for verification'}</button>
    </form>}
    {preview && <ApplianceDialog label="Document preview" onClose={() => setPreview(null)} className="max-w-4xl"><div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 p-4"><h3 className="truncate text-sm font-bold">{preview.name}</h3><button onClick={() => setPreview(null)} aria-label="Close" className="rounded-lg p-2 hover:bg-slate-100"><X size={18} /></button></div><div className="min-h-0 flex-1 overflow-auto bg-slate-50 p-4">{preview.mimeType === 'application/pdf' ? <PdfPreview url={preview.url} /> : <img src={preview.url} alt={preview.name} className="mx-auto max-h-[70vh] rounded-xl" />}</div></ApplianceDialog>}
  </section>;
}

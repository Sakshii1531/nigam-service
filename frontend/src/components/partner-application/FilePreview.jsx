// Shows one private document on the page itself (photo or PDF). `path` is the
// API address that returns its short-lived link.
import { useEffect, useState } from 'react';
import { ExternalLink, LoaderCircle, X } from 'lucide-react';
import { apiRequest, resolveMediaUrl } from '../../lib/apiClient';

export default function FilePreview({ path, title, onClose }) {
  const [file, setFile] = useState(null), [error, setError] = useState('');
  useEffect(() => {
    let live = true, blobUrl = '';
    (async () => {
      const res = await apiRequest(path, { auth: true });
      let url = res.url;
      if (url?.startsWith('data:')) url = blobUrl = URL.createObjectURL(await (await fetch(url)).blob()); else url = resolveMediaUrl(url);
      if (live) setFile({ url, pdf: res.contentType === 'application/pdf' }); else if (blobUrl) URL.revokeObjectURL(blobUrl);
    })().catch(e => live && setError(e.message));
    return () => { live = false; if (blobUrl) URL.revokeObjectURL(blobUrl); };
  }, [path]);
  return <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
    <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs text-slate-600"><span className="min-w-0 truncate font-semibold">{title}</span><span className="flex shrink-0 items-center gap-1">{file && <a href={file.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded px-2 py-1 font-semibold text-[#0D47A1] hover:bg-white">Open<ExternalLink size={12} /></a>}<button type="button" onClick={onClose} aria-label="Close preview" className="rounded p-1.5 hover:bg-white"><X size={14} /></button></span></div>
    {error ? <p role="alert" className="p-4 text-xs font-semibold text-red-700">{error}</p>
      : !file ? <p className="flex items-center justify-center gap-2 p-6 text-xs text-slate-500"><LoaderCircle size={14} className="animate-spin" />Loading document…</p>
      : file.pdf ? <iframe title={title} src={file.url} className="h-96 w-full bg-white" /> : <img src={file.url} alt={title} className="mx-auto max-h-96 object-contain" />}
  </div>;
}

import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Download, Share2 } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import { useAppLogo } from '../../context/LogoContext';
import { certificateImage, certificatePdf, drawCertificate } from '../../lib/skillCertificate';

const PAGE = '/service-provider/skills-certifications';

function save(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export default function SkillCertificate() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { logoUrl } = useAppLogo();
  const [cert, setCert] = useState(null);
  const [image, setImage] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const canvas = useRef(null);
  // Made in advance: phones only open the share menu straight after a tap.
  const picture = useRef(null);

  useEffect(() => {
    let alive = true;
    apiRequest(`/service-provider/certifications/attempts/${id}`, { auth: true })
      .then((a) => { if (!alive) return; if (a.certificate) setCert(a.certificate); else setError('This certificate is not available. It is issued after you pass and NCC approves the result.'); })
      .catch((err) => alive && setError(err.message));
    return () => { alive = false; };
  }, [id]);

  useEffect(() => {
    if (!cert) return undefined;
    let alive = true;
    drawCertificate(cert, logoUrl)
      .then(async (c) => {
        const blob = await certificateImage(c);
        if (!alive) return;
        canvas.current = c;
        picture.current = new File([blob], `${cert.id}.png`, { type: 'image/png' });
        setImage(c.toDataURL('image/png'));
      })
      .catch(() => alive && setError('Could not draw the certificate. Please reload the page.'));
    return () => { alive = false; };
  }, [cert, logoUrl]);

  async function download() {
    setBusy(true);
    setMessage('');
    try {
      save(await certificatePdf(canvas.current), `${cert.id}.pdf`);
      setMessage('Certificate downloaded.');
    } catch {
      setMessage('Could not download the certificate. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    setMessage('');
    const file = picture.current;
    const text = `${cert.partnerName} is NCC certified in ${cert.skill}. Certificate ${cert.id}`;
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: cert.title, text });
      else { save(file, file.name); setMessage('This phone or browser cannot share directly, so the certificate picture was downloaded. You can send it from there.'); }
    } catch (err) {
      if (err.name !== 'AbortError') { save(file, file.name); setMessage('Sharing did not open, so the certificate picture was downloaded.'); }
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-24 font-sans">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-2">
        <button type="button" onClick={() => navigate(PAGE)} aria-label="Back to skills" className="flex h-11 w-11 items-center justify-center rounded-full text-slate-700 cursor-pointer"><ArrowLeft className="h-6 w-6" /></button>
        <h1 className="text-base font-bold text-[#052355]">My certificate</h1>
      </header>
      <main className="mx-auto w-full max-w-4xl p-4">
        {error && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{error}</p>}
        {!image && !error && <p role="status" className="text-sm text-slate-500">Opening your certificate…</p>}
        {image && <>
          <img src={image} alt={`${cert.title}. Awarded to ${cert.partnerName}, Partner ID ${cert.partnerCode}. Certificate ID ${cert.id}. Score ${cert.percentage}%.`} className="w-full rounded-xl border border-slate-200 bg-white shadow-sm" />
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <button type="button" disabled={busy} onClick={download} className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#0D47A1] text-sm font-bold text-white disabled:opacity-60 cursor-pointer"><Download className="h-5 w-5" />Download PDF</button>
            <button type="button" onClick={share} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#0D47A1] bg-white text-sm font-bold text-[#0D47A1] cursor-pointer"><Share2 className="h-5 w-5" />Share</button>
          </div>
          {message && <p role="status" className="mt-3 text-sm text-slate-600">{message}</p>}
          <dl className="mt-4 grid grid-cols-2 gap-4 rounded-2xl border border-slate-200 bg-white p-4">
            {[['Partner', cert.partnerName], ['Partner ID', cert.partnerCode], ['Skill', cert.skill], ['Score', `${cert.score} / ${cert.totalMarks} (${cert.percentage}%)`], ['Certificate ID', cert.id], ['Issued', new Date(cert.issuedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })]].map(([k, v]) => <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="mt-0.5 break-words text-sm font-semibold text-[#052355]">{v}</dd></div>)}
          </dl>
        </>}
      </main>
    </div>
  );
}

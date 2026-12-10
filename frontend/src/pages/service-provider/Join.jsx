// Joining and signing in for service partners: mobile number, then OTP.
// A new number becomes a partner account and goes straight into E-KYC; a
// known number simply signs in. No password is needed.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, LoaderCircle, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import { useAuth } from '../../context/AuthContext';
import logo from '../../assets/nigam-care.png';

const RESEND_SECONDS = 45;
const yellowButton = 'flex w-full items-center justify-center gap-2 rounded-2xl bg-[#FFD100] py-3.5 text-[15px] font-bold text-[#0D47A1] shadow-sm transition hover:bg-[#F5C400] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50';
const spaced = phone => `+91 ${phone.slice(0, 5)} ${phone.slice(5)}`;

function CodeBoxes({ value, onChange, disabled }) {
  const boxes = useRef([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || '');
  const put = (i, raw) => {
    const typed = raw.replace(/\D/g, '');
    if (!typed) return;
    // Typing or pasting fills from this box onwards.
    const next = (value.slice(0, i) + typed).slice(0, 6);
    onChange(next);
    boxes.current[Math.min(next.length, 5)]?.focus();
  };
  const key = (i, e) => {
    if (e.key !== 'Backspace') return;
    e.preventDefault();
    const at = digits[i] ? i : Math.max(i - 1, 0);
    onChange(value.slice(0, at));
    boxes.current[at]?.focus();
  };
  return <div className="flex justify-center gap-2" role="group" aria-label="6-digit OTP">
    {digits.map((d, i) => <input key={i} ref={el => { boxes.current[i] = el; }} value={d} disabled={disabled}
      inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'} maxLength={6} aria-label={`OTP digit ${i + 1}`}
      onChange={e => put(i, e.target.value)} onKeyDown={e => key(i, e)} onFocus={e => e.target.select()}
      className="h-12 w-11 rounded-xl border border-slate-200 bg-white text-center text-lg font-bold text-slate-900 outline-none transition focus:border-[#0D47A1] focus:ring-2 focus:ring-blue-100 sm:h-14 sm:w-12" />)}
  </div>;
}

export default function PartnerJoin({ mode = 'join', onUsePassword }) {
  const navigate = useNavigate();
  const { startSession } = useAuth();
  const [phone, setPhone] = useState(''), [sentTo, setSentTo] = useState(''), [code, setCode] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [wait, setWait] = useState(0);
  useEffect(() => { if (wait <= 0) return undefined; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);

  async function send(e) {
    e?.preventDefault();
    if (!/^[6-9]\d{9}$/.test(phone)) { setError('Enter your 10-digit mobile number'); return; }
    setBusy(true); setError('');
    try {
      await apiRequest('/service-provider/register/mobile/otp', { method: 'POST', body: { phone }, silentError: true });
      setSentTo(phone); setCode(''); setWait(RESEND_SECONDS);
    } catch (err) { setError(err.message || 'Could not send the OTP. Please try again.'); } finally { setBusy(false); }
  }
  async function verify(e) {
    e.preventDefault();
    if (code.length !== 6) { setError('Enter the 6-digit OTP'); return; }
    setBusy(true); setError('');
    try {
      const { existing, ...session } = await apiRequest('/service-provider/register/mobile/verify', { method: 'POST', body: { phone: sentTo, code }, silentError: true });
      sessionStorage.removeItem('ncc_sp_duty_prompted');
      startSession(session);
      navigate(existing ? '/service-provider/dashboard' : '/service-provider/ekyc', { replace: true });
    } catch (err) { setError(err.message || 'That OTP did not work. Please try again.'); setBusy(false); }
  }

  return <div className="relative min-h-screen overflow-x-hidden bg-[#F5F7FB]">
    <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-[#0D47A1] opacity-10 blur-3xl" />
    <div className="pointer-events-none absolute -bottom-24 -right-24 h-72 w-72 rounded-full bg-[#FFD100] opacity-20 blur-3xl" />
    <main className="relative mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-8">
      <div className="rounded-[28px] border border-white/60 bg-white/95 px-5 pb-6 pt-7 shadow-[0_20px_50px_rgba(13,71,161,0.08)] sm:px-7">
        {!sentTo ? <form onSubmit={send} noValidate className="flex flex-col items-center text-center">
          <img src={logo} alt="Nigam Care Company" className="h-20 w-20 object-contain" />
          <h1 className="mt-4 text-2xl font-extrabold leading-tight text-slate-900">{mode === 'login' ? 'Welcome back, Partner' : <>Become an<br />NCC Service Partner</>}</h1>
          <p className="mt-2 text-sm text-slate-500">{mode === 'login' ? 'Sign in with your mobile number' : 'Join NCC and grow your service career'}</p>
          <label htmlFor="partner-mobile" className="sr-only">Mobile number</label>
          <div className={`mt-6 flex w-full items-center overflow-hidden rounded-2xl border bg-white transition focus-within:ring-2 focus-within:ring-blue-100 ${error ? 'border-red-300' : 'border-slate-200 focus-within:border-[#0D47A1]'}`}>
            <span className="flex items-center gap-1.5 border-r border-slate-200 px-3.5 py-3.5 text-sm font-semibold text-slate-700"><span aria-hidden="true" className="flex h-3 w-[18px] flex-col overflow-hidden rounded-[2px] ring-1 ring-slate-200"><span className="flex-1 bg-[#FF9933]" /><span className="flex flex-1 items-center justify-center bg-white"><span className="h-1 w-1 rounded-full border border-[#000080]" /></span><span className="flex-1 bg-[#138808]" /></span>+91</span>
            <input id="partner-mobile" autoFocus inputMode="numeric" autoComplete="tel-national" maxLength={10} placeholder="Mobile Number" value={phone}
              onChange={e => { setPhone(e.target.value.replace(/\D/g, '').slice(0, 10)); setError(''); }}
              className="min-w-0 flex-1 bg-transparent px-3.5 py-3.5 text-[15px] font-semibold tracking-wide text-slate-900 outline-none placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400" />
          </div>
          {error && <p role="alert" className="mt-2 w-full text-left text-xs font-semibold text-red-600">{error}</p>}
          <button type="submit" disabled={busy} className={`${yellowButton} mt-5`}>{busy && <LoaderCircle size={17} className="animate-spin" />}Send OTP</button>
          <p className="mt-4 text-[11px] leading-4 text-slate-400">{mode === 'login' ? 'New to NCC? The same number and OTP create your partner account.' : 'Already a partner? Enter your number to sign in.'}</p>
          {onUsePassword && <button type="button" onClick={onUsePassword} className="mt-3 text-xs font-semibold text-[#0D47A1]">Sign in with password instead</button>}
        </form>
          : <form onSubmit={verify} noValidate className="flex flex-col items-center text-center">
            <button type="button" onClick={() => { setSentTo(''); setError(''); }} className="-ml-2 -mt-2 self-start rounded-full p-2 text-slate-600 hover:bg-slate-100" aria-label="Change mobile number"><ArrowLeft size={20} /></button>
            <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#0D47A1] text-white shadow-lg shadow-blue-900/20"><ShieldCheck size={34} /></span>
            <h1 className="mt-4 text-2xl font-extrabold text-slate-900">Enter OTP</h1>
            <p className="mt-2 text-sm text-slate-500">We have sent a 6 digit OTP<br />to <strong className="text-slate-800">{spaced(sentTo)}</strong></p>
            <div className="mt-6 w-full"><CodeBoxes value={code} onChange={v => { setCode(v); setError(''); }} disabled={busy} /></div>
            {error && <p role="alert" className="mt-3 text-xs font-semibold text-red-600">{error}</p>}
            <p className="mt-4 text-sm font-semibold text-[#0D47A1]">{wait > 0 ? `Resend OTP in 00:${String(wait).padStart(2, '0')}` : <button type="button" disabled={busy} onClick={() => send()} className="underline-offset-2 hover:underline">Resend OTP</button>}</p>
            <button type="submit" disabled={busy || code.length !== 6} className={`${yellowButton} mt-5`}>{busy && <LoaderCircle size={17} className="animate-spin" />}Verify &amp; Continue</button>
          </form>}
      </div>
    </main>
  </div>;
}

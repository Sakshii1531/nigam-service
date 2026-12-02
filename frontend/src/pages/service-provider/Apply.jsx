// Partner registration, step 1 of 5. This step creates the account (after
// both OTPs), then the applicant continues steps 2–5 signed in, and can stop
// and come back at any time.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, LoaderCircle, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import { goBack } from '../../lib/navigation';
import { useAuth } from '../../context/AuthContext';
import logo from '../../assets/nigam-care.png';
import { Field, Section, Stepper, SelfieCapture, input, primary, ghost, yellow, GENDERS } from '../../components/partner-application/parts';

function OtpCheck({ channel, value, proof, onProof, disabled }) {
  const [sent, setSent] = useState(false), [code, setCode] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const valid = channel === 'mobile' ? /^\d{10}$/.test(value) : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  if (proof) return <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700"><CheckCircle2 size={14} />Verified</p>;
  async function send() { setBusy(true); setError(''); try { await apiRequest('/service-provider/register/otp', { method: 'POST', body: { channel, value } }); setSent(true); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  async function check() { setBusy(true); setError(''); try { const res = await apiRequest('/service-provider/register/otp/verify', { method: 'POST', body: { channel, value, code } }); onProof(res.proof); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      <button type="button" className={ghost} disabled={!valid || busy || disabled} onClick={send}>{busy && !sent ? <LoaderCircle size={14} className="animate-spin" /> : null}{sent ? 'Resend OTP' : 'Send OTP'}</button>
      {sent && <><input className={`${input} w-32`} inputMode="numeric" autoComplete="one-time-code" aria-label={`${channel === 'mobile' ? 'Mobile' : 'Email'} OTP`} placeholder="Enter OTP" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} /><button type="button" className={primary} disabled={busy || code.length < 4} onClick={check}>Verify</button></>}
    </div>
    {sent && !error && <p className="text-[11px] text-slate-500">Code sent to your {channel === 'mobile' ? 'mobile' : 'email'}.</p>}
    {error && <p className="text-[11px] font-semibold text-red-600">{error}</p>}
  </div>;
}

export default function ServiceProviderApply() {
  const navigate = useNavigate();
  const { startSession } = useAuth();
  const [form, setForm] = useState({ name: '', fatherName: '', dob: '', gender: '', phone: '', email: '', password: '', confirm: '' });
  const [proofs, setProofs] = useState({ mobile: '', email: '' });
  const [selfie, setSelfie] = useState(null);
  const [show, setShow] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [errors, setErrors] = useState({});
  const set = (k, v) => { setForm(prev => ({ ...prev, [k]: v })); setErrors(prev => ({ ...prev, [k]: '' })); if (k === 'phone') setProofs(p => ({ ...p, mobile: '' })); if (k === 'email') setProofs(p => ({ ...p, email: '' })); };

  function validate() {
    const e = {};
    if (!/^[A-Za-z .'-]{2,}$/.test(form.name.trim())) e.name = 'Enter your full name (letters only)';
    if (form.fatherName.trim().length < 2) e.fatherName = "Enter your father's name";
    if (!form.dob) e.dob = 'Enter your date of birth';
    else { const age = (Date.now() - new Date(form.dob)) / (365.25 * 864e5); if (age < 18) e.dob = 'You must be 18 or older'; }
    if (!form.gender) e.gender = 'Choose one';
    if (!proofs.mobile) e.phone = 'Verify your mobile number with the OTP';
    if (!proofs.email) e.email = 'Verify your email address with the OTP';
    if (form.password.length < 8) e.password = 'Use at least 8 characters';
    if (form.password !== form.confirm) e.confirm = 'Passwords do not match';
    if (!selfie) e.selfie = 'Take a live selfie';
    setErrors(e);
    return !Object.keys(e).length;
  }
  async function submit(ev) {
    ev.preventDefault(); setError('');
    if (busy || !validate()) return;
    setBusy(true);
    try {
      const body = new FormData();
      for (const k of ['name', 'fatherName', 'dob', 'gender', 'phone', 'email', 'password']) body.append(k, form[k].trim ? form[k].trim() : form[k]);
      body.append('phoneProof', proofs.mobile); body.append('emailProof', proofs.email); body.append('selfie', selfie);
      const session = await apiRequest('/service-provider/register/start', { method: 'POST', body });
      startSession(session);
      navigate('/service-provider/onboarding', { replace: true });
    } catch (e) { setError(e.message || 'Could not create your account. Please try again.'); setBusy(false); }
  }

  return <div className="relative min-h-screen overflow-x-hidden bg-[#F5F7FB]">
    <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-[#0D47A1] opacity-10 blur-3xl" />
    <div className="pointer-events-none absolute -bottom-24 -right-24 h-72 w-72 rounded-full bg-[#FFD100] opacity-20 blur-3xl" />
    <main className="relative mx-auto max-w-2xl space-y-5 px-4 py-6 sm:py-10">
      <header className="flex items-center gap-3">
        <button type="button" onClick={() => goBack(navigate, '/service-provider/login')} className="rounded-full p-2 text-[#0D47A1] hover:bg-white" aria-label="Back"><ArrowLeft size={20} /></button>
        <img src={logo} alt="Nigam Care Company" className="h-11 w-11 object-contain" />
        <div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#0D47A1]">Join NCC as a service partner</p><h1 className="text-xl font-extrabold text-slate-900 sm:text-2xl">Partner registration</h1></div>
      </header>
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><Stepper current={1} /><p className="mt-4 text-xs leading-5 text-slate-500">5 short steps. After this step your progress is saved, so you can sign in later and continue where you stopped.</p></div>
      <form onSubmit={submit} className="space-y-5" noValidate>
        <Section title="Basic information" description="Enter your name exactly as it appears on your Aadhaar and PAN.">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Full name" required error={errors.name}><input className={input} autoComplete="name" value={form.name} onChange={e => set('name', e.target.value)} /></Field>
            <Field label="Father's name" required error={errors.fatherName}><input className={input} value={form.fatherName} onChange={e => set('fatherName', e.target.value)} /></Field>
            <Field label="Date of birth" required error={errors.dob}><input className={input} type="date" max={new Date().toISOString().slice(0, 10)} value={form.dob} onChange={e => set('dob', e.target.value)} /></Field>
            <Field label="Gender" required error={errors.gender}><select className={input} value={form.gender} onChange={e => set('gender', e.target.value)}><option value="">Select</option>{GENDERS.map(g => <option key={g}>{g}</option>)}</select></Field>
          </div>
        </Section>
        <Section title="Mobile and email" description="Both are verified with a one-time code.">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2"><Field label="Mobile number" required error={errors.phone}><input className={input} inputMode="numeric" autoComplete="tel-national" maxLength={10} placeholder="10-digit mobile number" value={form.phone} onChange={e => set('phone', e.target.value.replace(/\D/g, ''))} /></Field><OtpCheck channel="mobile" value={form.phone} proof={proofs.mobile} onProof={p => { setProofs(prev => ({ ...prev, mobile: p })); setErrors(prev => ({ ...prev, phone: '' })); }} /></div>
            <div className="space-y-2"><Field label="Email address" required error={errors.email}><input className={input} type="email" autoComplete="email" placeholder="name@example.com" value={form.email} onChange={e => set('email', e.target.value.trim())} /></Field><OtpCheck channel="email" value={form.email} proof={proofs.email} onProof={p => { setProofs(prev => ({ ...prev, email: p })); setErrors(prev => ({ ...prev, email: '' })); }} /></div>
          </div>
        </Section>
        <Section title="Live selfie"><SelfieCapture value={selfie} onChange={f => { setSelfie(f); setErrors(prev => ({ ...prev, selfie: '' })); }} error={errors.selfie} /></Section>
        <Section title="Create your password" description="You will use your mobile number and this password to sign in.">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Password" required error={errors.password} hint="At least 8 characters"><input className={input} type={show ? 'text' : 'password'} autoComplete="new-password" value={form.password} onChange={e => set('password', e.target.value)} /></Field>
            <Field label="Confirm password" required error={errors.confirm}><input className={input} type={show ? 'text' : 'password'} autoComplete="new-password" value={form.confirm} onChange={e => set('confirm', e.target.value)} /></Field>
          </div>
          <button type="button" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0D47A1]" onClick={() => setShow(!show)}>{show ? <EyeOff size={14} /> : <Eye size={14} />}{show ? 'Hide' : 'Show'} passwords</button>
        </Section>
        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
        <div className="flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-center text-xs text-slate-500 sm:text-left">Already started? <Link to="/service-provider/login" className="font-bold text-[#0D47A1]">Sign in to continue</Link></p>
          <button type="submit" className={yellow} disabled={busy}>{busy ? <LoaderCircle size={16} className="animate-spin" /> : <ShieldCheck size={16} />}Save &amp; continue to step 2</button>
        </div>
      </form>
    </main>
  </div>;
}

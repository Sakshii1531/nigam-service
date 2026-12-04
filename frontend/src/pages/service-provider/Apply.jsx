// Partner registration: basic details only. The partner goes straight into
// the app afterwards; documents and verification come later as E-KYC.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, LoaderCircle, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import { goBack } from '../../lib/navigation';
import { useAuth } from '../../context/AuthContext';
import logo from '../../assets/nigam-care.png';
import { Field, Section, TagInput, input, primary, ghost, yellow, GENDERS } from '../../components/partner-application/parts';

function MobileOtp({ value, proof, onProof }) {
  const [sent, setSent] = useState(false), [code, setCode] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  if (proof) return <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700"><CheckCircle2 size={14} />Mobile number verified</p>;
  async function send() { setBusy(true); setError(''); try { await apiRequest('/service-provider/register/otp', { method: 'POST', body: { channel: 'mobile', value } }); setSent(true); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  async function check() { setBusy(true); setError(''); try { const res = await apiRequest('/service-provider/register/otp/verify', { method: 'POST', body: { channel: 'mobile', value, code } }); onProof(res.proof); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      <button type="button" className={ghost} disabled={!/^\d{10}$/.test(value) || busy} onClick={send}>{busy && !sent ? <LoaderCircle size={14} className="animate-spin" /> : null}{sent ? 'Resend OTP' : 'Send OTP'}</button>
      {sent && <><input className={`${input} w-32`} inputMode="numeric" autoComplete="one-time-code" aria-label="Mobile OTP" placeholder="Enter OTP" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} /><button type="button" className={primary} disabled={busy || code.length < 4} onClick={check}>Verify</button></>}
    </div>
    {sent && !error && <p className="text-[11px] text-slate-500">Code sent by SMS.</p>}
    {error && <p className="text-[11px] font-semibold text-red-600">{error}</p>}
  </div>;
}

export default function ServiceProviderApply() {
  const navigate = useNavigate();
  const { startSession } = useAuth();
  const [form, setForm] = useState({ name: '', fatherName: '', dob: '', gender: '', phone: '', email: '', cityId: '', district: '', pincode: '', password: '', confirm: '' });
  const [categories, setCategories] = useState([]), [cities, setCities] = useState(null), [chosen, setChosen] = useState([]), [skills, setSkills] = useState([]);
  const [proof, setProof] = useState(''), [show, setShow] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [errors, setErrors] = useState({});
  useEffect(() => {
    apiRequest('/super-admin/cities/public').then(list => setCities(Array.isArray(list) ? list : [])).catch(() => setCities([]));
    apiRequest('/catalog/categories').then(list => setCategories(Array.isArray(list) ? list : [])).catch(() => {});
  }, []);
  const set = (k, v) => { setForm(prev => ({ ...prev, [k]: v })); setErrors(prev => ({ ...prev, [k]: '' })); if (k === 'phone') setProof(''); };
  const city = (cities || []).find(c => c.id === form.cityId);

  function validate() {
    const e = {};
    if (!/^[A-Za-z .'-]{2,}$/.test(form.name.trim())) e.name = 'Enter your full name (letters only)';
    if (!form.dob) e.dob = 'Enter your date of birth';
    else if ((Date.now() - new Date(form.dob)) / (365.25 * 864e5) < 18) e.dob = 'You must be 18 or older';
    if (!form.gender) e.gender = 'Choose one';
    if (!proof) e.phone = 'Verify your mobile number with the OTP';
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) e.email = 'Enter a valid email, or leave it empty';
    if (!form.cityId) e.cityId = 'Choose your city';
    if (form.district.trim().length < 2) e.district = 'Enter your district';
    if (!/^\d{6}$/.test(form.pincode)) e.pincode = 'Enter a 6-digit PIN code';
    if (!chosen.length) e.categories = 'Choose at least one product category';
    if (form.password.length < 8) e.password = 'Use at least 8 characters';
    if (form.password !== form.confirm) e.confirm = 'Passwords do not match';
    setErrors(e);
    return !Object.keys(e).length;
  }
  async function submit(ev) {
    ev.preventDefault(); setError('');
    if (busy || !validate()) return;
    setBusy(true);
    try {
      const session = await apiRequest('/service-provider/register/start', { method: 'POST', body: {
        name: form.name.trim(), fatherName: form.fatherName.trim(), dob: form.dob, gender: form.gender, phone: form.phone, phoneProof: proof,
        ...(form.email ? { email: form.email.trim() } : {}), cityId: form.cityId, district: form.district.trim(), state: city?.state || '', pincode: form.pincode,
        categories: chosen, skills, password: form.password,
      } });
      startSession(session);
      navigate('/service-provider/onboarding', { replace: true });
    } catch (e) { setError(e.message || 'Could not register. Please try again.'); setBusy(false); }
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
      <p className="rounded-2xl border border-blue-100 bg-white p-4 text-sm leading-6 text-slate-600 shadow-sm">It takes about 2 minutes. <strong className="text-slate-900">No documents now:</strong> you get into the app straight away, and complete your E-KYC later. Our team can help you with it.</p>
      <form onSubmit={submit} className="space-y-5" noValidate>
        <Section title="About you">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Full name" required error={errors.name}><input className={input} autoComplete="name" value={form.name} onChange={e => set('name', e.target.value)} /></Field>
            <Field label="Father's name"><input className={input} value={form.fatherName} onChange={e => set('fatherName', e.target.value)} /></Field>
            <Field label="Date of birth" required error={errors.dob}><input className={input} type="date" max={new Date().toISOString().slice(0, 10)} value={form.dob} onChange={e => set('dob', e.target.value)} /></Field>
            <Field label="Gender" required error={errors.gender}><select className={input} value={form.gender} onChange={e => set('gender', e.target.value)}><option value="">Select</option>{GENDERS.map(g => <option key={g}>{g}</option>)}</select></Field>
          </div>
        </Section>
        <Section title="Mobile and email">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2"><Field label="Mobile number" required error={errors.phone}><input className={input} inputMode="numeric" autoComplete="tel-national" maxLength={10} placeholder="10-digit mobile number" value={form.phone} onChange={e => set('phone', e.target.value.replace(/\D/g, ''))} /></Field><MobileOtp value={form.phone} proof={proof} onProof={p => { setProof(p); setErrors(prev => ({ ...prev, phone: '' })); }} /></div>
            <Field label="Email (optional)" error={errors.email}><input className={input} type="email" autoComplete="email" placeholder="name@example.com" value={form.email} onChange={e => set('email', e.target.value.trim())} /></Field>
          </div>
        </Section>
        <Section title="Where you work">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="City" required error={errors.cityId}><select className={input} value={form.cityId} onChange={e => set('cityId', e.target.value)}><option value="">Select your city</option>{(cities || []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="District" required error={errors.district}><input className={input} value={form.district} onChange={e => set('district', e.target.value)} /></Field>
            <Field label="State"><input className={input} value={city?.state || ''} readOnly placeholder="Filled from your city" /></Field>
            <Field label="PIN code" required error={errors.pincode}><input className={input} inputMode="numeric" maxLength={6} value={form.pincode} onChange={e => set('pincode', e.target.value.replace(/\D/g, ''))} /></Field>
          </div>
          {cities && !cities.length && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-900">No service cities have been configured yet. Please try again later.</p>}
        </Section>
        <Section title="Product categories and skills" description="Choose what you repair or install. You can take skill tests for these in the app.">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{categories.map(c => { const on = chosen.includes(c.id); return <label key={c.id} className={`flex cursor-pointer items-center gap-2 rounded-xl border p-2.5 text-sm ${on ? 'border-[#0D47A1] bg-blue-50/60 font-semibold text-[#0D47A1]' : 'border-slate-200 text-slate-700'}`}><input type="checkbox" className="accent-[#0D47A1]" checked={on} onChange={e => { setChosen(e.target.checked ? [...chosen, c.id] : chosen.filter(id => id !== c.id)); setErrors(prev => ({ ...prev, categories: '' })); }} />{c.name}</label>; })}</div>
          {errors.categories && <p className="text-[11px] font-semibold text-red-600">{errors.categories}</p>}
          <Field label="Skills (optional)" hint="e.g. Split AC installation, Front-load washer repair"><TagInput value={skills} onChange={setSkills} placeholder="Type a skill and press Enter" /></Field>
        </Section>
        <Section title="Create your password" description="You will sign in with your mobile number and this password.">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Password" required error={errors.password} hint="At least 8 characters"><input className={input} type={show ? 'text' : 'password'} autoComplete="new-password" value={form.password} onChange={e => set('password', e.target.value)} /></Field>
            <Field label="Confirm password" required error={errors.confirm}><input className={input} type={show ? 'text' : 'password'} autoComplete="new-password" value={form.confirm} onChange={e => set('confirm', e.target.value)} /></Field>
          </div>
          <button type="button" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0D47A1]" onClick={() => setShow(!show)}>{show ? <EyeOff size={14} /> : <Eye size={14} />}{show ? 'Hide' : 'Show'} passwords</button>
        </Section>
        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
        <div className="flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-center text-xs text-slate-500 sm:text-left">Already registered? <Link to="/service-provider/login" className="font-bold text-[#0D47A1]">Sign in</Link></p>
          <button type="submit" className={yellow} disabled={busy}>{busy ? <LoaderCircle size={16} className="animate-spin" /> : <ShieldCheck size={16} />}Register and open the app</button>
        </div>
      </form>
    </main>
  </div>;
}

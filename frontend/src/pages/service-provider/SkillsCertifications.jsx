import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Award, BadgeCheck, CheckCircle, ClipboardCheck, Clock, Wrench, XCircle } from 'lucide-react';
import ServiceProviderBottomNav from '../../components/ServiceProviderBottomNav';
import { apiRequest } from '../../lib/apiClient';
import { LoadingSection, SkeletonList } from '../../components/common/Skeleton';

// Skill & Certification: choose a category, take its test and, once NCC
// approves the result, open the certificate here.

const card = 'bg-white border border-slate-200 rounded-2xl p-4 shadow-sm';
const heading = 'text-sm font-bold text-[#052355] mb-3 flex items-center gap-2';
const date = (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '-');
const dateTime = (v) => new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const STATUS = {
  'In Progress': ['Test started', 'bg-blue-50 text-blue-800'],
  Failed: ['Not passed', 'bg-red-50 text-red-700'],
  'Pending Approval': ['Waiting for NCC approval', 'bg-amber-50 text-amber-800'],
  Approved: ['Certified', 'bg-green-50 text-green-700'],
  Rejected: ['Not approved', 'bg-red-50 text-red-700'],
};

const StatusTag = ({ status }) => (STATUS[status]
  ? <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${STATUS[status][1]}`}>{STATUS[status][0]}</span>
  : null);

export default function SkillsCertifications() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState('');

  const load = useCallback(() => {
    Promise.all([
      apiRequest('/service-provider/profile/profile', { auth: true }),
      apiRequest('/service-provider/certifications', { auth: true }),
    ])
      .then(([p, c]) => { setProfile(p); setData(c); setError(''); })
      .catch((err) => setError(err.message || 'Could not load your skills.'));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function start(category) {
    setStarting(category.id);
    setError('');
    try {
      const attempt = await apiRequest(`/service-provider/certifications/categories/${category.id}/start`, { method: 'POST', auth: true, silentError: true });
      navigate(`/service-provider/assessments/${attempt.id}`);
    } catch (err) {
      load();
      setError(err.message);
      setStarting('');
    }
  }

  const loading = !data && !error;
  const attempts = data?.attempts || [];
  const earned = attempts.filter((a) => a.certificate);
  // Certifications recorded before NCC tests existed stay on this page.
  const older = (profile?.certifications || []).filter((c) => !c.certificateId);
  const skills = profile?.skills?.length ? profile.skills : (profile?.specs || []).map((name) => ({ name }));
  const results = attempts.filter((a) => a.status !== 'In Progress');

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-24 lg:pb-8 font-sans">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-2">
        <button type="button" onClick={() => navigate('/service-provider/profile')} aria-label="Back" className="flex h-11 w-11 items-center justify-center rounded-full text-slate-700 hover:bg-slate-50 cursor-pointer"><ArrowLeft className="h-6 w-6" /></button>
        <div><h1 className="text-base font-bold text-[#052355]">Skills &amp; Certifications</h1><p className="text-xs text-slate-500">Take a test and earn your NCC certificate</p></div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4">
        {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error} <button type="button" onClick={load} className="font-bold underline cursor-pointer">Reload</button></div>}

        <section aria-label="Skill tests" className={card}>
          <h2 className={heading}><ClipboardCheck className="h-5 w-5 text-[#0D47A1]" />Choose a category</h2>
          {loading && <LoadingSection loading label="skill tests" skeleton={<SkeletonList rows={3} withTrailing={false} />} />}
          {data && !data.categories.length && <p className="text-sm text-slate-500">No skill tests are open right now. Please check again later.</p>}
          <div className="flex flex-col gap-3">
            {data?.categories.map((c) => (
              <article key={c.id} aria-label={c.name} className="rounded-xl border border-slate-200 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0"><h3 className="break-words text-sm font-bold text-[#052355]">{c.name}</h3>{c.group && <p className="text-xs text-slate-500">{c.group}</p>}</div>
                  <StatusTag status={c.status} />
                </div>
                <p className="mt-2 text-xs leading-5 text-slate-600">{c.totalQuestions} question{c.totalQuestions === 1 ? '' : 's'} · {c.passPercent}% to pass ({c.neededToPass} of {c.totalQuestions} correct)</p>
                {c.status === 'In Progress'
                  ? <button type="button" onClick={() => navigate(`/service-provider/assessments/${c.attemptId}`)} className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#FFD400] text-sm font-bold text-[#052355] cursor-pointer">Continue test <ArrowRight className="h-4 w-4" /></button>
                  : c.canStart
                    ? <button type="button" disabled={Boolean(starting)} onClick={() => start(c)} className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0D47A1] text-sm font-bold text-white disabled:opacity-60 cursor-pointer">{starting === c.id ? 'Opening…' : c.status === 'Not started' ? 'Start test' : 'Retake test'} <ArrowRight className="h-4 w-4" /></button>
                    : c.status === 'Approved'
                      ? <button type="button" onClick={() => navigate(`/service-provider/certificates/${c.attemptId}`)} className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-green-200 bg-green-50 text-sm font-bold text-green-800 cursor-pointer"><Award className="h-4 w-4" /> View certificate</button>
                      : c.blockedReason && <p className="mt-3 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-600">{c.retakeAt ? `You can retake this test after ${dateTime(c.retakeAt)}.` : `${c.blockedReason}.`}</p>}
                {c.attemptsLeft > 0 && !['Approved', 'Pending Approval', 'In Progress'].includes(c.status) && <p className="mt-2 text-xs text-slate-500">{c.attemptsLeft} attempt{c.attemptsLeft === 1 ? '' : 's'} left</p>}
              </article>
            ))}
          </div>
        </section>

        <section aria-label="My certificates" className={card}>
          <h2 className={heading}><Award className="h-5 w-5 text-[#0D47A1]" />My certificates</h2>
          {loading && <LoadingSection loading label="certificates" skeleton={<SkeletonList rows={1} withTrailing={false} />} />}
          {data && !earned.length && !older.length && <p className="text-sm text-slate-500">No certificates yet. Pass a test above to earn your first one.</p>}
          <div className="flex flex-col gap-2">
            {earned.map((a) => (
              <button key={a.id} type="button" onClick={() => navigate(`/service-provider/certificates/${a.id}`)} className="flex min-h-14 items-center gap-3 rounded-xl border border-slate-200 p-3 text-left hover:border-blue-300 cursor-pointer">
                <BadgeCheck className="h-6 w-6 shrink-0 text-green-600" />
                <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-[#052355]">{a.certificate.skill}</span><span className="block break-all text-xs text-slate-500">{a.certificate.id} · {date(a.certificate.issuedAt)}</span></span>
                <span className="text-xs font-bold text-[#0D47A1]">View</span>
              </button>
            ))}
            {older.map((c, i) => (
              <div key={`${c.name}-${i}`} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
                {c.status === 'Verified' ? <CheckCircle className="h-5 w-5 shrink-0 text-green-600" /> : <Clock className="h-5 w-5 shrink-0 text-amber-600" />}
                <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-[#052355]">{c.name}</p><p className="text-xs text-slate-500">{[c.issuer, date(c.date), c.status].filter(Boolean).join(' · ')}</p></div>
              </div>
            ))}
          </div>
        </section>

        {results.length > 0 && (
          <section aria-label="Test results" className={card}>
            <h2 className={heading}><ClipboardCheck className="h-5 w-5 text-[#0D47A1]" />My test results</h2>
            <div className="divide-y divide-slate-100">
              {results.map((a) => (
                <div key={a.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-2">
                    <div><p className="text-sm font-semibold text-[#052355]">{a.skillName}</p><p className="text-xs text-slate-500">{a.percentage}% · {a.correctCount} of {a.totalQuestions} correct · {date(a.submittedAt)}</p></div>
                    <StatusTag status={a.status} />
                  </div>
                  {a.rejectionReason && <p className="mt-2 flex gap-1.5 rounded-lg bg-red-50 p-2 text-xs text-red-700"><XCircle className="h-4 w-4 shrink-0" />{a.rejectionReason}</p>}
                </div>
              ))}
            </div>
          </section>
        )}

        <section aria-label="My skills" className={card}>
          <h2 className={heading}><Wrench className="h-5 w-5 text-[#0D47A1]" />My skills</h2>
          {profile && !skills.length && <p className="text-sm text-slate-500">No skills recorded yet.</p>}
          <div className="flex flex-wrap gap-2">
            {skills.map((s, i) => <span key={`${s.name}-${i}`} className="rounded-full border border-blue-100 bg-blue-50 px-3 py-1.5 text-xs font-medium text-[#0D47A1]">{[s.name, s.level, s.years ? `${s.years} yr${s.years === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')}</span>)}
          </div>
        </section>
      </main>
      <ServiceProviderBottomNav activeTab="profile" />
    </div>
  );
}

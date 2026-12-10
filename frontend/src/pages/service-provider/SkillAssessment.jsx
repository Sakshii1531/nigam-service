import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Award, CheckCircle2, XCircle } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';

// The MCQ test. Only the chosen options are sent; the server works out the
// score. Choices are kept on this device, so a reload does not lose them.

const PAGE = '/service-provider/skills-certifications';
const storageKey = (id) => `ncc_skill_test_${id}`;
function savedAnswers(id, total) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(id)));
    if (Array.isArray(saved) && saved.length === total) return saved.map((v) => (Number.isInteger(v) ? v : null));
  } catch { /* start without saved choices */ }
  return Array(total).fill(null);
}

const RESULT = {
  'Pending Approval': { icon: CheckCircle2, tone: 'text-green-600', title: 'You passed!', text: 'Your result has been sent to NCC for approval. Your certificate will appear here once it is approved.' },
  Approved: { icon: Award, tone: 'text-green-600', title: 'You are certified', text: 'NCC approved your result. Your certificate is ready.' },
  Rejected: { icon: XCircle, tone: 'text-red-600', title: 'Certificate not approved', text: 'You passed the test, but NCC did not approve the certificate.' },
  Failed: { icon: XCircle, tone: 'text-red-600', title: 'Not passed this time', text: 'Watch the NCC Academy videos, then try again when a retake is available.' },
};

export default function SkillAssessment() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [attempt, setAttempt] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [index, setIndex] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    apiRequest(`/service-provider/certifications/attempts/${id}`, { auth: true })
      .then((data) => {
        if (!alive) return;
        setAttempt(data);
        if (data.questions) {
          const saved = savedAnswers(id, data.questions.length);
          setAnswers(saved);
          setIndex(Math.max(0, saved.indexOf(null)));
        }
      })
      .catch((err) => alive && setError(err.message));
    return () => { alive = false; };
  }, [id]);

  function choose(option) {
    const next = answers.map((a, i) => (i === index ? option : a));
    setAnswers(next);
    try { localStorage.setItem(storageKey(id), JSON.stringify(next)); } catch { /* still kept while this page is open */ }
  }

  async function submit() {
    setBusy(true);
    setError('');
    try {
      setAttempt(await apiRequest(`/service-provider/certifications/attempts/${id}/submit`, { method: 'POST', auth: true, silentError: true, body: { answers } }));
      try { localStorage.removeItem(storageKey(id)); } catch { /* nothing to clear */ }
      window.scrollTo(0, 0);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  const questions = attempt?.questions;
  const question = questions?.[index];
  const unanswered = answers.filter((a) => a === null).length;
  const last = questions && index === questions.length - 1;
  const result = attempt && !questions ? RESULT[attempt.status] : null;
  const Icon = result?.icon;

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-24 font-sans">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-2">
        <button type="button" onClick={() => navigate(PAGE)} aria-label="Back to skills" className="flex h-11 w-11 items-center justify-center rounded-full text-slate-700 cursor-pointer"><ArrowLeft className="h-6 w-6" /></button>
        <div className="min-w-0"><h1 className="truncate text-base font-bold text-[#052355]">{attempt?.skillName || 'Skill test'}</h1>{questions && <p className="text-xs text-slate-500">{attempt.neededToPass} of {attempt.totalQuestions} correct needed to pass ({attempt.passPercent}%)</p>}</div>
      </header>

      <main className="mx-auto w-full max-w-2xl p-4">
        {error && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        {!attempt && !error && <p role="status" className="text-sm text-slate-500">Opening your test…</p>}

        {question && <>
          <div className="flex justify-between text-xs font-semibold text-slate-600"><span>Question {index + 1} of {questions.length}</span><span>{questions.length - unanswered} answered</span></div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full bg-[#0D47A1] transition-all" style={{ width: `${((questions.length - unanswered) / questions.length) * 100}%` }} /></div>
          <fieldset className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <legend className="sr-only">Question {index + 1}</legend>
            <h2 className="whitespace-pre-line break-words text-base font-bold leading-6 text-[#052355]">{question.text}</h2>
            <div className="mt-4 flex flex-col gap-2.5">
              {question.options.map((option, i) => (
                <label key={i} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm ${answers[index] === i ? 'border-[#0D47A1] bg-blue-50 font-semibold text-[#052355]' : 'border-slate-200 text-slate-700'}`}>
                  <input type="radio" name={`question-${index}`} checked={answers[index] === i} onChange={() => choose(i)} className="h-5 w-5 shrink-0 accent-[#0D47A1]" />
                  <span className="min-w-0 break-words">{option}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button type="button" disabled={index === 0} onClick={() => setIndex(index - 1)} className="min-h-12 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-700 disabled:opacity-40 cursor-pointer">Previous</button>
            {last
              ? <button type="button" disabled={unanswered > 0 || busy} onClick={() => setConfirming(true)} className="min-h-12 rounded-xl bg-[#FFD400] text-sm font-bold text-[#052355] disabled:opacity-50 cursor-pointer">Finish test</button>
              : <button type="button" onClick={() => setIndex(index + 1)} className="min-h-12 rounded-xl bg-[#0D47A1] text-sm font-bold text-white cursor-pointer">Next</button>}
          </div>
          <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Go to question">
            {questions.map((_, i) => <button key={i} type="button" aria-label={`Question ${i + 1}${answers[i] === null ? ', not answered' : ', answered'}`} aria-current={i === index || undefined} onClick={() => setIndex(i)} className={`h-11 w-11 rounded-lg text-sm font-semibold cursor-pointer ${answers[i] === null ? 'border border-slate-300 bg-white text-slate-600' : 'bg-[#0D47A1] text-white'} ${i === index ? 'ring-2 ring-[#FFD400] ring-offset-1' : ''}`}>{i + 1}</button>)}
          </div>
          {last && unanswered > 0 && <p className="mt-3 text-sm text-amber-800">{unanswered} question{unanswered === 1 ? ' is' : 's are'} not answered yet.</p>}
        </>}

        {result && (
          <section aria-label="Test result" className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
            <Icon className={`mx-auto h-14 w-14 ${result.tone}`} />
            <h2 className="mt-3 text-xl font-bold text-[#052355]">{result.title}</h2>
            <p className="mt-4 text-4xl font-black text-[#0D47A1]">{attempt.percentage}%</p>
            <p className="mt-1 text-sm text-slate-600">{attempt.correctCount} of {attempt.totalQuestions} correct · {attempt.score} of {attempt.totalMarks} marks</p>
            <p className={`mx-auto mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${attempt.status === 'Failed' ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>{attempt.status === 'Failed' ? <XCircle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}{attempt.status === 'Failed' ? 'Fail' : 'Pass'} · pass mark {attempt.passPercent}%</p>
            <p className="mt-4 text-sm leading-6 text-slate-600">{result.text}</p>
            {attempt.rejectionReason && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{attempt.rejectionReason}</p>}
            {attempt.certificate && <button type="button" onClick={() => navigate(`/service-provider/certificates/${attempt.id}`)} className="mt-5 min-h-12 w-full rounded-xl bg-[#FFD400] text-sm font-bold text-[#052355] cursor-pointer">View certificate</button>}
            {attempt.status === 'Failed' && <button type="button" onClick={() => navigate('/service-provider/academy')} className="mt-5 min-h-12 w-full rounded-xl border border-[#0D47A1] text-sm font-bold text-[#0D47A1] cursor-pointer">Learn in NCC Academy</button>}
            <button type="button" onClick={() => navigate(PAGE)} className="mt-3 min-h-12 w-full rounded-xl bg-[#0D47A1] text-sm font-bold text-white cursor-pointer">Back to Skills &amp; Certifications</button>
          </section>
        )}
      </main>

      {confirming && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4">
          <div role="dialog" aria-modal="true" aria-label="Finish test" className="w-full max-w-sm rounded-2xl bg-white p-5">
            <h2 className="text-lg font-bold text-[#052355]">Finish and submit?</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">You cannot change your answers after submitting.</p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="min-h-12 rounded-xl border border-slate-300 text-sm font-bold text-slate-700 cursor-pointer">Check again</button>
              <button type="button" disabled={busy} onClick={submit} className="min-h-12 rounded-xl bg-[#0D47A1] text-sm font-bold text-white disabled:opacity-60 cursor-pointer">{busy ? 'Submitting…' : 'Submit'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

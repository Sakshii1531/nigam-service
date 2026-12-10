import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, Play, Search } from 'lucide-react';
import TrainingVideoPlayer from '../../components/common/TrainingVideoPlayer';
import { LoadingSection, SkeletonList } from '../../components/common/Skeleton';
import { apiRequest } from '../../lib/apiClient';
import { matchesSearch, relatedVideos, videoThumbnail } from '../../lib/videoLink';

// NCC Academy: a simple video library to search, browse by category and
// watch. The technical articles stay on their own tab.

const chip = (on) => `min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold cursor-pointer ${on ? 'border-[#0D47A1] bg-[#0D47A1] text-white' : 'border-slate-200 bg-white text-slate-600'}`;
const meta = (v) => [v.category, v.language, v.duration].filter(Boolean).join(' · ');

function Thumbnail({ video }) {
  const [failed, setFailed] = useState('');
  const src = videoThumbnail(video);
  return (
    <span className="relative block aspect-video w-full overflow-hidden bg-[#0A2F73]">
      {src && failed !== src && <img src={src} alt="" loading="lazy" onError={() => setFailed(src)} className="h-full w-full object-cover" />}
      <span className="absolute inset-0 flex items-center justify-center bg-black/15"><span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/90"><Play className="h-6 w-6 fill-[#0D47A1] text-[#0D47A1]" /></span></span>
    </span>
  );
}

function VideoCard({ video, onOpen }) {
  return (
    <button type="button" onClick={() => onOpen(video.id)} aria-label={`Watch ${video.title}`} className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-left shadow-sm hover:border-blue-300 cursor-pointer">
      <Thumbnail video={video} />
      <span className="block p-3">
        <span className="line-clamp-2 text-sm font-bold leading-5 text-[#052355]">{video.title}</span>
        <span className="mt-1 block text-xs text-slate-500">{meta(video)}</span>
        {video.description && <span className="mt-1.5 line-clamp-2 block text-xs leading-5 text-slate-600">{video.description}</span>}
      </span>
    </button>
  );
}

export default function Academy() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [videos, setVideos] = useState(null);
  const [blogs, setBlogs] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [language, setLanguage] = useState('All');
  const tab = params.get('tab') === 'articles' ? 'articles' : 'videos';

  const load = useCallback(() => {
    Promise.all([apiRequest('/cms/videos'), apiRequest('/service-provider/academy/blogs', { auth: true })])
      .then(([v, b]) => { setVideos(Array.isArray(v) ? v : []); setBlogs(Array.isArray(b) ? b : []); setError(''); })
      .catch((err) => setError(err.message || 'Could not load NCC Academy.'));
  }, []);
  useEffect(() => {
    load();
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);

  const video = videos?.find((v) => v.id === params.get('video'));
  const article = blogs?.find((b) => b.id === params.get('article'));
  const openVideo = (id) => { setParams({ video: id }); window.scrollTo(0, 0); };
  const back = () => {
    if (params.get('video')) setParams({});
    else if (params.get('article')) setParams({ tab: 'articles' });
    else navigate('/service-provider/profile');
  };

  const categories = [...new Set((videos || []).map((v) => v.category).filter(Boolean))].sort();
  const shown = (videos || []).filter((v) => (category === 'All' || v.category === category) && (language === 'All' || v.language === language) && matchesSearch(v, search));
  const related = video ? relatedVideos(video, videos) : [];
  const loading = !videos && !error;

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-24 font-sans lg:pb-8">
      <header className="sticky top-0 z-10 flex items-center gap-2 bg-[#052355] px-3 py-2 text-white shadow-md">
        <button type="button" onClick={back} aria-label="Back" className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10 cursor-pointer"><ArrowLeft className="h-6 w-6" /></button>
        <div><h1 className="text-base font-bold text-white">NCC Academy</h1><p className="text-xs text-blue-100">Training and repair videos</p></div>
      </header>

      <main className="mx-auto w-full max-w-6xl p-4">
        {error && <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error} <button type="button" onClick={load} className="font-bold underline cursor-pointer">Try again</button></div>}

        {video ? (
          <div className="grid items-start gap-6 lg:grid-cols-[2fr_1fr]">
            <section aria-label="Video" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <TrainingVideoPlayer key={video.id} video={video} autoPlay />
              <div className="p-4">
                <h2 className="break-words text-lg font-bold leading-6 text-[#052355]">{video.title}</h2>
                <p className="mt-1 text-xs text-slate-500">{meta(video)}</p>
                {video.description && <p className="mt-3 whitespace-pre-line break-words text-sm leading-6 text-slate-700">{video.description}</p>}
                {video.tags?.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{video.tags.map((t) => <span key={t} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">{t}</span>)}</div>}
              </div>
            </section>
            <section aria-label="Related videos">
              <h2 className="mb-3 text-sm font-bold text-[#052355]">Related videos</h2>
              {related.length ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">{related.map((v) => <VideoCard key={v.id} video={v} onOpen={openVideo} />)}</div> : <p className="text-sm text-slate-500">No related videos yet.</p>}
            </section>
          </div>
        ) : article ? (
          <article className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-xs font-semibold text-[#0D47A1]">{article.category || 'Guide'}</p>
            <h2 className="mt-1 text-lg font-bold text-[#052355]">{article.title}</h2>
            <p className="mt-1 text-xs text-slate-500">{[article.author || 'Nigam Care', article.readTime].filter(Boolean).join(' · ')}</p>
            <p className="mt-4 whitespace-pre-line text-sm leading-6 text-slate-700">{article.body}</p>
          </article>
        ) : <>
          {videos && params.get('video') && <p role="status" className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">That video is no longer available.</p>}
          <div role="tablist" aria-label="NCC Academy" className="mb-4 flex gap-2">
            <button type="button" role="tab" aria-selected={tab === 'videos'} onClick={() => setParams({})} className={chip(tab === 'videos')}>Videos</button>
            <button type="button" role="tab" aria-selected={tab === 'articles'} onClick={() => setParams({ tab: 'articles' })} className={chip(tab === 'articles')}>Articles</button>
          </div>

          {tab === 'videos' ? <>
            <div className="flex gap-2">
              <label className="relative min-w-0 flex-1"><Search className="absolute left-3 top-3.5 h-5 w-5 text-slate-400" /><input type="search" aria-label="Search videos" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search videos" className="min-h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-base outline-none focus:border-[#0D47A1]" /></label>
              <select aria-label="Language" value={language} onChange={(e) => setLanguage(e.target.value)} className="min-h-12 rounded-xl border border-slate-200 bg-white px-2 text-sm"><option value="All">All languages</option><option>Hindi</option><option>English</option></select>
            </div>
            {categories.length > 0 && <div role="group" aria-label="Video category" className="my-4 flex gap-2 overflow-x-auto pb-1 no-scrollbar">{['All', ...categories].map((c) => <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={chip(category === c)}>{c}</button>)}</div>}
            {loading && <LoadingSection loading label="videos" skeleton={<SkeletonList rows={3} />} />}
            {videos && !shown.length && <p className="mt-4 rounded-2xl bg-white p-8 text-center text-sm text-slate-500">{videos.length ? 'No videos match your search. Try other words or another category.' : 'No training videos yet. Please check again later.'}</p>}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{shown.map((v) => <VideoCard key={v.id} video={v} onOpen={openVideo} />)}</div>
          </> : <>
            {loading && <LoadingSection loading label="articles" skeleton={<SkeletonList rows={3} />} />}
            {blogs && !blogs.length && <p className="rounded-2xl bg-white p-8 text-center text-sm text-slate-500">No articles published yet.</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              {(blogs || []).map((b) => (
                <button key={b.id} type="button" onClick={() => { setParams({ tab: 'articles', article: b.id }); window.scrollTo(0, 0); }} className="rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm cursor-pointer">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-[#0D47A1]"><BookOpen className="h-4 w-4" />{b.category || 'Guide'}</span>
                  <span className="mt-1.5 block text-sm font-bold text-[#052355]">{b.title}</span>
                  <span className="mt-1 line-clamp-2 block text-xs leading-5 text-slate-600">{b.body}</span>
                </button>
              ))}
            </div>
          </>}
        </>}
      </main>
    </div>
  );
}

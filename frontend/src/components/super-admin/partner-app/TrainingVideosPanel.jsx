import { useCallback, useEffect, useState } from 'react';
import { Archive, Pencil, Plus, RotateCcw, Search, Upload } from 'lucide-react';
import TrainingVideoPlayer from '../../common/TrainingVideoPlayer';
import { apiRequest, apiUpload } from '../../../lib/apiClient';
import { matchesSearch, videoThumbnail } from '../../../lib/videoLink';
import { ErrorNote, Field, Modal, PrimaryButton, SecondaryButton, inputClass, toolbarControlClass } from '../catalogue/ui';

// Partner App → Training & Videos: the NCC Academy library.

const SUGGESTED = ['AC Installation', 'AC Repair', 'Refrigerator Repair', 'Washing Machine Repair', 'TV Installation', 'RO Installation/Repair', 'Geyser Service', 'Chimney Service', 'Electrical Safety', 'Customer Handling'];
// The server accepts 50 MB per request, so this leaves room for the rest of the form.
const MAX_VIDEO_MB = 48, MAX_IMAGE_MB = 10;
const BLANK = { title: '', description: '', category: '', newCategory: '', language: 'Hindi', tags: '', url: '', thumbnailUrl: '', duration: '' };
const NEW = '__new__';
const th = 'p-3 text-[11px] font-black uppercase tracking-wider text-slate-500';
const stateOf = (v) => (v.isArchived ? 'Archived' : v.isActive ? 'Published' : 'Unpublished');
const TONE = { Published: 'bg-green-50 text-green-700', Unpublished: 'bg-slate-100 text-slate-600', Archived: 'bg-amber-50 text-amber-800' };

function VideoForm({ video, categories, onClose, onSaved }) {
  const [form, setForm] = useState(() => (video
    ? { ...BLANK, ...Object.fromEntries(Object.keys(BLANK).map((k) => [k, video[k] ?? BLANK[k]])), tags: (video.tags || []).join(', ') }
    : BLANK));
  const [uploading, setUploading] = useState({ kind: '', percent: 0 });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const busy = saving || Boolean(uploading.kind);

  async function upload(kind, file) {
    if (!file) return;
    const max = kind === 'video' ? MAX_VIDEO_MB : MAX_IMAGE_MB;
    if (file.size > max * 1024 * 1024) { setError(`Choose a ${kind === 'video' ? 'video' : 'picture'} up to ${max} MB.${kind === 'video' ? ' For a longer video, upload it to YouTube and paste its link.' : ''}`); return; }
    setError('');
    setUploading({ kind, percent: 0 });
    try {
      const body = new FormData();
      body.append('file', file);
      const saved = await apiUpload('/uploads', body, (percent) => setUploading({ kind, percent }));
      setForm((f) => ({ ...f, [kind === 'video' ? 'url' : 'thumbnailUrl']: saved.url }));
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading({ kind: '', percent: 0 });
    }
  }

  async function save(isActive) {
    const category = (form.category === NEW ? form.newCategory : form.category).trim();
    if (!form.title.trim() || !category || !form.url.trim()) { setError('Add a title, a category and a video.'); return; }
    setSaving(true);
    setError('');
    try {
      const tags = [...new Set(form.tags.split(',').map((t) => t.trim()).filter(Boolean))];
      const body = { title: form.title.trim(), description: form.description.trim(), category, language: form.language, tags, url: form.url.trim(), thumbnailUrl: form.thumbnailUrl, duration: form.duration.trim(), isActive };
      onSaved(await apiRequest(video ? `/cms/videos/${video.id}` : '/cms/videos', { method: video ? 'PUT' : 'POST', auth: true, silentError: true, body }));
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  const uploadButton = (kind, label, accept) => (
    <label className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-[#0D47A1] focus-within:ring-2 focus-within:ring-[#0D47A1] ${busy ? 'opacity-60' : 'cursor-pointer'}`}>
      <Upload size={14} />{uploading.kind === kind ? `Uploading ${uploading.percent}%` : label}
      <input type="file" aria-label={label} accept={accept} disabled={busy} className="sr-only" onChange={(e) => { upload(kind, e.target.files?.[0]); e.target.value = ''; }} />
    </label>
  );
  const thumbnail = videoThumbnail(form);

  return (
    <Modal title={video ? 'Edit video' : 'Add video'} onClose={busy ? () => {} : onClose} width="max-w-3xl">
      <form onSubmit={(e) => { e.preventDefault(); save(video ? video.isActive : true); }} className="space-y-4">
        <Field label="Video title"><input required maxLength={200} value={form.title} onChange={set('title')} className={inputClass} placeholder="e.g. How to clean a split AC" /></Field>
        <Field label="Explanation"><textarea rows={4} maxLength={5000} value={form.description} onChange={set('description')} className={inputClass} placeholder="What the partner will learn, the steps and safety points" /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Category">
            <select required value={form.category} onChange={set('category')} className={inputClass}>
              <option value="">Choose a category</option>
              {categories.map((c) => <option key={c}>{c}</option>)}
              <option value={NEW}>Add a new category</option>
            </select>
          </Field>
          <Field label="Language"><select value={form.language} onChange={set('language')} className={inputClass}><option>Hindi</option><option>English</option></select></Field>
          <Field label="Length (optional)"><input maxLength={30} value={form.duration} onChange={set('duration')} className={inputClass} placeholder="e.g. 12 mins" /></Field>
        </div>
        {form.category === NEW && <Field label="New category name"><input required maxLength={80} value={form.newCategory} onChange={set('newCategory')} className={inputClass} /></Field>}
        <Field label="Tags" hint="Search words separated by commas, e.g. gas, R32, leak"><input maxLength={600} value={form.tags} onChange={set('tags')} className={inputClass} /></Field>

        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-2">
            <Field label="Video link" hint="A YouTube link, or a direct MP4 or WebM link. Unlisted YouTube videos work; private ones do not."><input maxLength={2048} value={form.url} onChange={set('url')} className={inputClass} placeholder="https://" /></Field>
            {uploadButton('video', `Or upload a video (up to ${MAX_VIDEO_MB} MB)`, 'video/mp4,video/webm,video/quicktime')}
            {form.url && <div className="overflow-hidden rounded-xl" aria-label="Video preview" role="group"><TrainingVideoPlayer video={form} /></div>}
          </div>
          <div className="space-y-2">
            <Field label="Thumbnail" hint="Optional for YouTube: its own picture is used if you do not add one." group>{uploadButton('image', 'Upload thumbnail', 'image/png,image/jpeg,image/webp')}</Field>
            {thumbnail && <img src={thumbnail} alt="Thumbnail preview" className="aspect-video w-full rounded-xl border border-slate-200 object-cover" />}
            {form.thumbnailUrl && <button type="button" disabled={busy} onClick={() => setForm((f) => ({ ...f, thumbnailUrl: '' }))} className="text-xs font-bold text-red-600 cursor-pointer">Remove thumbnail</button>}
          </div>
        </div>
        <ErrorNote message={error} />
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
          <SecondaryButton type="button" disabled={busy} onClick={onClose}>Cancel</SecondaryButton>
          {!video && <SecondaryButton type="button" disabled={busy} onClick={() => save(false)}>Save unpublished</SecondaryButton>}
          <PrimaryButton type="submit" disabled={busy}>{saving ? 'Saving…' : video ? 'Save changes' : 'Publish video'}</PrimaryButton>
        </div>
      </form>
    </Modal>
  );
}

export default function TrainingVideosPanel() {
  const [videos, setVideos] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState(null); // null | 'new' | video
  const load = useCallback(() => {
    apiRequest('/cms/videos/admin', { auth: true }).then((list) => { setVideos(list); setError(''); }).catch((err) => setError(err.message));
  }, []);
  useEffect(() => { load(); }, [load]);
  const update = async (video, body) => {
    setError('');
    try { await apiRequest(`/cms/videos/${video.id}`, { method: 'PUT', auth: true, silentError: true, body }); load(); } catch (err) { setError(err.message); }
  };
  const categories = [...new Set([...SUGGESTED, ...(videos || []).map((v) => v.category).filter(Boolean)])].sort();
  const shown = (videos || []).filter((v) => (status ? stateOf(v) === status : !v.isArchived) && matchesSearch(v, search));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-base font-extrabold text-slate-800">NCC Academy videos</h2><p className="text-xs text-slate-500">Partners see published videos only.</p></div>
        <PrimaryButton type="button" onClick={() => setEditing('new')}><Plus size={14} /> Add video</PrimaryButton>
      </div>
      <div className="flex flex-wrap gap-3">
        <label className="relative min-w-60 flex-1"><Search size={16} className="absolute left-3 top-3 text-slate-400" /><input aria-label="Search videos" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Title, explanation, category or tag" className={`${inputClass} pl-9`} /></label>
        <select aria-label="Video status" value={status} onChange={(e) => setStatus(e.target.value)} className={toolbarControlClass}><option value="">Published and unpublished</option>{Object.keys(TONE).map((s) => <option key={s}>{s}</option>)}</select>
      </div>
      <ErrorNote message={error} />
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table aria-label="Academy videos" className="w-full text-left text-sm">
          <thead className="bg-slate-50"><tr>{['Video', 'Category', 'Language', 'Status', 'Actions'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {!videos && !error && <tr><td colSpan={5} className="p-6 text-center text-slate-500">Loading…</td></tr>}
            {videos && !shown.length && <tr><td colSpan={5} className="p-6 text-center text-slate-500">No videos here.</td></tr>}
            {shown.map((v) => {
              const state = stateOf(v), thumbnail = videoThumbnail(v);
              return (
                <tr key={v.id}>
                  <td className="p-3"><div className="flex items-center gap-3"><span className="block aspect-video w-24 shrink-0 overflow-hidden rounded-lg bg-[#0A2F73]">{thumbnail && <img src={thumbnail} alt="" className="h-full w-full object-cover" />}</span><div className="min-w-0"><p className="font-bold text-slate-800">{v.title}</p>{v.description && <p className="line-clamp-1 text-xs text-slate-500">{v.description}</p>}{v.tags?.length > 0 && <p className="text-xs text-slate-400">{v.tags.join(', ')}</p>}</div></div></td>
                  <td className="p-3">{v.category || '-'}</td>
                  <td className="p-3">{v.language}</td>
                  <td className="p-3"><span className={`rounded-full px-2 py-1 text-[11px] font-bold ${TONE[state]}`}>{state}</span></td>
                  <td className="p-3"><div className="flex items-center gap-2">
                    {v.isArchived
                      ? <SecondaryButton type="button" onClick={() => update(v, { isArchived: false })}><RotateCcw size={14} /> Restore</SecondaryButton>
                      : <>
                        <SecondaryButton type="button" onClick={() => update(v, { isActive: !v.isActive })}>{v.isActive ? 'Unpublish' : 'Publish'}</SecondaryButton>
                        <button type="button" onClick={() => setEditing(v)} aria-label={`Edit ${v.title}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 cursor-pointer"><Pencil size={15} /></button>
                        <button type="button" onClick={() => window.confirm(`Archive "${v.title}"? Partners will no longer see it. You can restore it later.`) && update(v, { isArchived: true })} aria-label={`Archive ${v.title}`} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 cursor-pointer"><Archive size={15} /></button>
                      </>}
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editing && <VideoForm video={editing === 'new' ? null : editing} categories={categories} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}

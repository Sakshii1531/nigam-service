// Settings → Sidebar: Super Admins arrange the sidebar menu. Drag a link (or use
// "Move to" and the arrows) into any category, rename and reorder categories,
// add new ones, and remove empty ones. Saved for every Super Admin.
import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, Loader2, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import { DEFAULT_SIDEBAR, applySidebarLayout, toLayout, rememberSidebarLayout } from './sidebarMenu';

const ENDPOINT = '/super-admin/settings/sidebar-layout';
const iconBtn = 'rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30 disabled:hover:bg-transparent';

export default function SidebarLayoutEditor({ onToast }) {
  const [sections, setSections] = useState(null);
  const [dirty, setDirty] = useState(false), [saving, setSaving] = useState(false), [error, setError] = useState('');
  const [newName, setNewName] = useState(''), [dragging, setDragging] = useState(null), [dropAt, setDropAt] = useState(null);

  useEffect(() => {
    let alive = true;
    apiRequest(ENDPOINT, { auth: true, silentError: true })
      .then((layout) => alive && setSections(applySidebarLayout(layout)))
      .catch((e) => { if (alive) { setSections(applySidebarLayout(null)); setError(`Could not load the saved menu: ${e.message}`); } });
    return () => { alive = false; };
  }, []);

  const change = (next) => { setSections(next); setDirty(true); setError(''); };

  /** Moves a link to `toId`, before the link at `index` (or to the end). */
  function moveItem(path, toId, index = null) {
    const item = sections.flatMap((s) => s.items).find((i) => i.path === path);
    if (!item) return;
    const next = sections.map((s) => ({ ...s, items: s.items.filter((i) => i.path !== path) }));
    const target = next.find((s) => s.id === toId);
    const at = index === null ? target.items.length : Math.min(index, target.items.length);
    target.items.splice(at, 0, item);
    change(next);
  }
  function nudgeItem(sectionId, index, delta) {
    const s = sections.find((x) => x.id === sectionId);
    const to = index + delta;
    if (to < 0 || to >= s.items.length) return;
    const items = [...s.items];
    [items[index], items[to]] = [items[to], items[index]];
    change(sections.map((x) => (x.id === sectionId ? { ...x, items } : x)));
  }
  function nudgeSection(index, delta) {
    const to = index + delta;
    if (to < 0 || to >= sections.length) return;
    const next = [...sections];
    [next[index], next[to]] = [next[to], next[index]];
    change(next);
  }
  const rename = (id, label) => change(sections.map((s) => (s.id === id ? { ...s, label } : s)));
  const remove = (id) => change(sections.filter((s) => s.id !== id));
  function addCategory() {
    const label = newName.trim();
    if (!label) { setError('Type a name for the new category'); return; }
    if (sections.some((s) => s.label.trim().toLowerCase() === label.toLowerCase())) { setError(`There is already a category called “${label}”`); return; }
    change([...sections, { id: `c-${Date.now().toString(36)}`, label, items: [] }]);
    setNewName('');
  }

  async function save() {
    // Only the first category may go without a heading (it shows above the others).
    const unnamed = sections.find((s, i) => i > 0 && !s.label.trim());
    if (unnamed) { setError('Every category needs a name (only the first one may be left without a heading)'); return; }
    setSaving(true); setError('');
    try {
      const saved = await apiRequest(ENDPOINT, { method: 'PUT', auth: true, body: { layout: toLayout(sections) }, silentError: true });
      rememberSidebarLayout(saved);
      setSections(applySidebarLayout(saved));
      setDirty(false);
      onToast?.('Sidebar menu saved for all Super Admins');
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  }
  async function reset() {
    if (!window.confirm('Put the sidebar back to the default categories and order? Your custom categories will be removed.')) return;
    setSaving(true); setError('');
    try {
      await apiRequest(ENDPOINT, { method: 'PUT', auth: true, body: { layout: null }, silentError: true });
      rememberSidebarLayout(null);
      setSections(DEFAULT_SIDEBAR);
      setDirty(false);
      onToast?.('Sidebar menu reset to the default');
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  }

  if (!sections) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" />Loading the menu…</div>;

  const drop = (e, sectionId, index = null) => { e.preventDefault(); e.stopPropagation(); if (dragging) moveItem(dragging, sectionId, index); setDragging(null); setDropAt(null); };

  return <div className="space-y-5 text-left">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="max-w-2xl">
        <h3 className="text-base font-bold text-[#1E293B]">Sidebar menu</h3>
        <p className="mt-1 text-xs leading-5 text-slate-500">Drag any menu link into any category, or use <strong>Move to</strong> and the arrows. Rename categories, change their order, and add your own. Categories with no links are hidden in the sidebar. Changes apply to every Super Admin after you save. Area managers and onboarding executives keep their own short menus.</p>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={reset} disabled={saving} className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60"><RotateCcw size={15} />Reset to default</button>
        <button type="button" onClick={save} disabled={saving || !dirty} className="flex items-center gap-2 rounded-lg bg-[#0D47A1] px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}Save menu</button>
      </div>
    </div>
    {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">{error}</p>}
    {dirty && !error && <p className="text-xs font-semibold text-amber-700">You have unsaved changes.</p>}

    <div className="flex flex-wrap items-end gap-2 rounded-xl border border-dashed border-[#0D47A1]/40 bg-blue-50/40 p-3">
      <label className="flex-1 min-w-60 text-xs font-semibold text-slate-600">New category
        <input value={newName} maxLength={40} onChange={(e) => { setNewName(e.target.value); setError(''); }} onKeyDown={(e) => e.key === 'Enter' && addCategory()} placeholder="e.g. Daily work" className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:ring-2 focus:ring-[#0D47A1]" />
      </label>
      <button type="button" onClick={addCategory} className="flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-[#0D47A1] ring-1 ring-[#0D47A1]/30 hover:bg-blue-50"><Plus size={15} />Add category</button>
    </div>

    <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
      {sections.map((s, si) => (
        <section key={s.id} aria-label={`Category ${s.label || '(no heading)'}`} onDragOver={(e) => { if (dragging) { e.preventDefault(); setDropAt(`${s.id}:end`); } }} onDrop={(e) => drop(e, s.id)}
          className={`flex flex-col rounded-xl border bg-white shadow-sm ${dropAt === `${s.id}:end` ? 'border-[#0D47A1] ring-2 ring-[#0D47A1]/20' : 'border-[#E2E8F0]'}`}>
          <div className="flex items-center gap-1.5 border-b border-slate-100 p-2.5">
            <input aria-label="Category name" value={s.label} maxLength={40} onChange={(e) => rename(s.id, e.target.value)} placeholder={si === 0 ? 'No heading' : 'Category name'}
              className="min-w-0 flex-1 rounded-md border border-transparent bg-slate-50 px-2 py-1.5 text-xs font-black uppercase tracking-wider text-slate-700 outline-none hover:border-slate-200 focus:border-[#0D47A1] focus:bg-white" />
            <span className="shrink-0 text-[11px] font-semibold text-slate-400">{s.items.length}</span>
            <button type="button" aria-label="Move category up" className={iconBtn} disabled={si === 0} onClick={() => nudgeSection(si, -1)}><ArrowUp size={14} /></button>
            <button type="button" aria-label="Move category down" className={iconBtn} disabled={si === sections.length - 1} onClick={() => nudgeSection(si, 1)}><ArrowDown size={14} /></button>
            <button type="button" aria-label="Delete category" title={s.items.length ? 'Move its links to other categories first' : 'Delete this category'} className={`${iconBtn} hover:text-red-600`} disabled={s.items.length > 0} onClick={() => remove(s.id)}><Trash2 size={14} /></button>
          </div>
          <ul className="flex-1 space-y-1 p-2">
            {s.items.length === 0 && <li className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400">Empty: drag links here. Hidden in the sidebar until it has a link.</li>}
            {s.items.map((item, ii) => {
              const Icon = item.Icon;
              return <li key={item.path} draggable onDragStart={(e) => { setDragging(item.path); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', item.path); }} onDragEnd={() => { setDragging(null); setDropAt(null); }}
                onDragOver={(e) => { if (dragging) { e.preventDefault(); e.stopPropagation(); setDropAt(item.path); } }} onDrop={(e) => drop(e, s.id, ii)}
                className={`group flex items-center gap-2 rounded-lg border px-2 py-1.5 text-sm ${dragging === item.path ? 'opacity-40' : ''} ${dropAt === item.path && dragging !== item.path ? 'border-t-2 border-t-[#0D47A1] border-x-slate-100 border-b-slate-100' : 'border-slate-100'} bg-slate-50/60 hover:bg-white`}>
                <GripVertical size={14} className="shrink-0 cursor-grab text-slate-300" />
                {Icon && <Icon size={15} className="shrink-0 text-slate-500" />}
                <span className="min-w-0 flex-1 truncate font-medium text-slate-700" title={item.path}>{item.label}</span>
                <select aria-label={`Move ${item.label} to`} value={s.id} onChange={(e) => moveItem(item.path, e.target.value)} className="max-w-28 shrink-0 rounded-md border border-slate-200 bg-white px-1 py-0.5 text-[11px] text-slate-600">
                  {sections.map((t, ti) => <option key={t.id} value={t.id}>{t.id === s.id ? 'Move to…' : t.label || (ti === 0 ? 'Top (no heading)' : 'Unnamed')}</option>)}
                </select>
                <button type="button" aria-label={`Move ${item.label} up`} className={iconBtn} disabled={ii === 0} onClick={() => nudgeItem(s.id, ii, -1)}><ArrowUp size={13} /></button>
                <button type="button" aria-label={`Move ${item.label} down`} className={iconBtn} disabled={ii === s.items.length - 1} onClick={() => nudgeItem(s.id, ii, 1)}><ArrowDown size={13} /></button>
              </li>;
            })}
          </ul>
        </section>
      ))}
    </div>
  </div>;
}

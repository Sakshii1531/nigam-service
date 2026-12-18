// Brand (B2B) work for one partner: which brands, for which of the partner's
// categories, and how far they travel. Used on the partner's page and in
// Partner Warranty → Partner Eligibility.
import { useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { useApiData } from '../../../hooks/useApiData';
import { adminWarrantyApi } from '../../../lib/adminWarrantyApi';

export default function BrandWorkForm({ id, refreshKey = '' }) {
  const res = useApiData(() => adminWarrantyApi.partner(id), [id, refreshKey]);
  const brandList = useApiData(() => adminWarrantyApi.brands(), [], { initial: [] });
  const [edits, setEdits] = useState(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState(null);
  const d = res.data, brands = brandList.data || [];
  if (!d) return res.error ? <p role="alert" className="text-xs font-semibold text-red-600">{res.error.message}</p> : <div className="h-40 animate-pulse rounded-xl bg-slate-100" />;
  const form = edits ?? { brands: Object.fromEntries(d.brands.map((b) => [b.id, b.categories.map((c) => c.id)])), pincodes: d.servicePincodes.join(', '), radius: d.serviceRadiusKm ?? '' };
  const change = (patch) => { setMsg(null); setEdits({ ...form, ...patch }); };
  // A newly ticked brand starts with every category the partner works in.
  const toggleBrand = (bid) => { const next = { ...form.brands }; if (next[bid]) delete next[bid]; else next[bid] = d.categories.map((c) => c.id); change({ brands: next }); };
  const toggleCategory = (bid, cid) => { const list = form.brands[bid]; change({ brands: { ...form.brands, [bid]: list.includes(cid) ? list.filter((x) => x !== cid) : [...list, cid] } }); };
  const chosen = brands.filter((b) => form.brands[b.id]);
  const empty = chosen.filter((b) => !form.brands[b.id].length);

  async function save(e) {
    e.preventDefault();
    const pins = form.pincodes.split(/[\s,]+/).filter(Boolean), bad = pins.filter((p) => !/^\d{6}$/.test(p));
    if (bad.length) { setMsg({ error: true, text: `Not 6-digit pincodes: ${bad.join(', ')}` }); return; }
    if (empty.length) { setMsg({ error: true, text: `Choose at least one category for ${empty.map((b) => b.name).join(', ')}, or untick it.` }); return; }
    setBusy(true); setMsg(null);
    try {
      res.setData(await adminWarrantyApi.updatePartner(id, { brands: Object.entries(form.brands).map(([brand, categories]) => ({ brand, categories })), servicePincodes: pins, serviceRadiusKm: form.radius === '' ? null : Number(form.radius) }));
      setEdits(null); setMsg({ text: 'Saved. Applies to the next warranty job offered.' });
    } catch (err) { setMsg({ error: true, text: err.message }); } finally { setBusy(false); }
  }
  if (!d.categories.length) return <p className="text-sm text-slate-500">Give this partner a service category first.</p>;
  return <form onSubmit={save} className="space-y-5">
    <fieldset>
      <legend className="mb-2 text-xs font-bold text-slate-700">Brands this partner works for</legend>
      <div className="flex flex-wrap gap-2">{brands.map((b) => <label key={b.id} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${form.brands[b.id] ? 'border-[#0D47A1] bg-blue-50 text-[#0D47A1]' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}><input type="checkbox" className="accent-[#0D47A1]" checked={Boolean(form.brands[b.id])} onChange={() => toggleBrand(b.id)} />{b.name}</label>)}</div>
      {!brandList.loading && !brands.length && <p className="text-xs text-slate-500">No brands added yet.</p>}
    </fieldset>
    {chosen.length > 0 && <div className="space-y-2"><p className="text-xs font-bold text-slate-700">Categories for each brand</p>
      {chosen.map((b) => <div key={b.id} role="group" aria-label={`Categories for ${b.name}`} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 p-3"><span className="w-32 shrink-0 truncate text-sm font-bold text-slate-800">{b.name}</span>{d.categories.map((c) => { const on = form.brands[b.id].includes(c.id); return <label key={c.id} className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${on ? 'border-[#0D47A1] bg-blue-50 text-[#0D47A1]' : 'border-slate-200 text-slate-500'}`}><input type="checkbox" className="accent-[#0D47A1]" checked={on} onChange={() => toggleCategory(b.id, c.id)} />{c.name}</label>; })}</div>)}
    </div>}
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="block text-xs font-bold text-slate-700">Service radius in km<input type="number" min={1} max={300} value={form.radius} placeholder="20" onChange={(e) => change({ radius: e.target.value })} className="mt-1 block w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal" /><span className="mt-1 block font-normal text-slate-500">Blank means 20 km for brand jobs and 25 km for customer bookings. A number here applies to both.</span></label>
      <label className="block text-xs font-bold text-slate-700">Service pincodes (optional)<textarea rows={2} value={form.pincodes} onChange={(e) => change({ pincodes: e.target.value })} className="mt-1 block w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal" /><span className="mt-1 block font-normal text-slate-500">If filled, the partner gets jobs only in these pincodes and the radius is not used.</span></label>
    </div>
    {!d.hasLocation && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">This partner has no saved location yet, so distance can’t be checked. It is saved when they go online in the app. Until then their city is used, after partners whose distance is known.</p>}
    <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={busy || !edits} className="inline-flex items-center gap-2 rounded-xl bg-[#0D47A1] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#09377E] disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}Save</button>{msg && <p role={msg.error ? 'alert' : 'status'} className={`text-xs font-semibold ${msg.error ? 'text-red-600' : 'text-emerald-700'}`}>{msg.text}</p>}</div>
  </form>;
}

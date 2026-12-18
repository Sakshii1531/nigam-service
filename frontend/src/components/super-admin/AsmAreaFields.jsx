// The area and permissions of an Area Service Manager, shared by the add and
// edit forms: a base city, nearby zones, and permissions module by module.
import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/apiClient';

export const DEFAULT_ASM_PERMISSIONS = ['techs:view', 'bookings:view', 'tracking:view'];
const label = 'block text-xs font-bold text-slate-600 uppercase mb-1';

/** `owners` maps a city id to the name of the other manager whose area it is in. */
export default function AsmAreaFields({ cities, city, setCity, zones, setZones, permissions, setPermissions, owners = {} }) {
  const [options, setOptions] = useState([]);
  useEffect(() => { apiRequest('/super-admin/asms/permissions', { auth: true }).then((list) => setOptions(Array.isArray(list) ? list : [])).catch(() => {}); }, []);
  const modules = [...new Set(options.map((o) => o.module))];
  const toggle = (key) => setPermissions(permissions.includes(key) ? permissions.filter((k) => k !== key) : [...permissions, key]);
  const toggleZone = (id) => setZones(zones.includes(id) ? zones.filter((z) => z !== id) : [...zones, id]);

  return <>
    <div>
      <label className={label} htmlFor="asm-base-city">Base city *</label>
      <select id="asm-base-city" className="w-full border border-slate-200 p-2.5 rounded-xl outline-none focus:ring-2 focus:ring-[#0D47A1] text-xs font-semibold text-slate-800 bg-white" value={city} onChange={(e) => { setCity(e.target.value); setZones(zones.filter((z) => z !== e.target.value)); }}>
        {cities.length === 0 && <option value="">No cities configured</option>}
        {cities.map((c) => <option key={c.id} value={c.id} disabled={Boolean(owners[c.id])}>{c.name}{owners[c.id] ? ` (${owners[c.id]}'s area)` : ''}</option>)}
      </select>
    </div>
    <fieldset>
      <legend className={label}>Zones (nearby cities)</legend>
      <p className="text-[10px] text-slate-400 mb-2">Everything in these cities also comes to this manager: partners, bookings and brand jobs. A city can be in only one manager's area, so a busy zone can later get its own manager.</p>
      <div className="flex flex-wrap gap-1.5">
        {cities.filter((c) => c.id !== city).map((c) => {
          const on = zones.includes(c.id), owner = owners[c.id];
          return <label key={c.id} title={owner ? `In ${owner}'s area` : undefined} className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold ${owner ? 'border-slate-100 text-slate-300 cursor-not-allowed' : on ? 'border-[#0D47A1] bg-blue-50 text-[#0D47A1] cursor-pointer' : 'border-slate-200 text-slate-600 cursor-pointer hover:bg-slate-50'}`}>
            <input type="checkbox" className="accent-[#0D47A1]" disabled={Boolean(owner)} checked={on} onChange={() => toggleZone(c.id)} />{c.name}{owner ? ` · ${owner}` : ''}
          </label>;
        })}
        {cities.length <= 1 && <p className="text-[11px] text-slate-400">Add more cities in Cities to give zones.</p>}
      </div>
    </fieldset>
    <fieldset>
      <legend className={label}>Permissions</legend>
      <p className="text-[10px] text-slate-400 mb-2">Module by module. A manager only sees the modules ticked here, and only for their own area.</p>
      <div className="space-y-2">{modules.map((m) => <div key={m} className="rounded-xl border border-slate-200 p-2.5">
        <p className="text-xs font-bold text-slate-800">{m}</p>
        <div className="mt-1.5 space-y-1.5">{options.filter((o) => o.module === m).map((o) => <label key={o.key} className="flex items-start gap-2 cursor-pointer">
          <input type="checkbox" className="mt-0.5 accent-[#0D47A1]" checked={permissions.includes(o.key)} onChange={() => toggle(o.key)} aria-label={`${m}: ${o.level}`} />
          <span><span className="block text-[11px] font-bold text-slate-700">{o.level}</span><span className="block text-[10px] text-slate-500">{o.description}</span></span>
        </label>)}</div>
      </div>)}</div>
    </fieldset>
  </>;
}

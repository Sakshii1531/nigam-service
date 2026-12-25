// The area and permissions of an Area Service Manager, shared by the add and
// edit forms: State → Base city, searchable Assigned zones tag picker, and
// compact inline permissions.
import { useEffect, useMemo, useState } from 'react';
import { Search, X, Plus } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';

export const DEFAULT_ASM_PERMISSIONS = ['techs:view', 'bookings:view', 'tracking:view'];
const label = 'block text-[11px] font-bold text-slate-600 uppercase tracking-wide mb-1';

/** `owners` maps a city id to the name of the other manager whose area it is in. */
export default function AsmAreaFields({ cities, city, setCity, zones, setZones, permissions, setPermissions, owners = {} }) {
  const [options, setOptions] = useState([]);
  const [stateFilter, setStateFilter] = useState('');
  const [zoneQuery, setZoneQuery] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    apiRequest('/super-admin/asms/permissions', { auth: true })
      .then((list) => setOptions(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);

  const modules = [...new Set(options.map((o) => o.module))];
  const states = useMemo(
    () => [...new Set(cities.map((c) => (c.state || '').trim()).filter(Boolean))].sort(),
    [cities],
  );

  const visibleCities = useMemo(
    () => (stateFilter ? cities.filter((c) => (c.state || '').trim() === stateFilter || c.id === city) : cities),
    [cities, stateFilter, city],
  );

  const cityById = useMemo(
    () => Object.fromEntries(cities.map((c) => [c.id, c])),
    [cities],
  );

  const zoneCandidates = useMemo(() => {
    const q = zoneQuery.trim().toLowerCase();
    return cities
      .filter((c) => c.id !== city && !zones.includes(c.id))
      .filter((c) => !stateFilter || (c.state || '').trim() === stateFilter)
      .filter((c) => !q || c.name.toLowerCase().includes(q) || (c.state || '').toLowerCase().includes(q));
  }, [cities, city, zones, stateFilter, zoneQuery]);

  const toggle = (key) => setPermissions(permissions.includes(key) ? permissions.filter((k) => k !== key) : [...permissions, key]);
  const addZone = (id) => {
    if (!zones.includes(id) && id !== city) setZones([...zones, id]);
    setZoneQuery('');
  };
  const removeZone = (id) => setZones(zones.filter((z) => z !== id));

  return (
    <div className="space-y-4">
      {/* State + Base City side-by-side */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="asm-state-filter">State</label>
          <select
            id="asm-state-filter"
            className="w-full border border-slate-200 px-3 py-2 rounded-xl outline-none focus:ring-2 focus:ring-[#0D47A1] text-xs font-semibold text-slate-800 bg-white"
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
          >
            <option value="">All States ({cities.length} cities)</option>
            {states.map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>
        </div>

        <div>
          <label className={label} htmlFor="asm-base-city">Base city *</label>
          <select
            id="asm-base-city"
            className="w-full border border-slate-200 px-3 py-2 rounded-xl outline-none focus:ring-2 focus:ring-[#0D47A1] text-xs font-semibold text-slate-800 bg-white"
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
              setZones(zones.filter((z) => z !== e.target.value));
            }}
          >
            {visibleCities.length === 0 && <option value="">No cities configured</option>}
            {visibleCities.map((c) => (
              <option key={c.id} value={c.id} disabled={Boolean(owners[c.id])}>
                {c.name}{owners[c.id] ? ` (${owners[c.id]})` : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Assigned Zones — Clean searchable tag picker (no nested wall of checkboxes) */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wide" htmlFor="asm-zone-search">
            Assigned zones
          </label>
          <span className="text-[10px] font-bold text-[#0D47A1] bg-blue-50 px-2 py-0.5 rounded-full">
            {zones.length} selected
          </span>
        </div>

        {/* Selected zone chips */}
        {zones.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-2">
            {zones.map((id) => {
              const name = cityById[id]?.name || id;
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-[#0D47A1] text-[11px] font-bold"
                >
                  {name}
                  <button
                    type="button"
                    onClick={() => removeZone(id)}
                    className="p-0.5 rounded-full hover:bg-blue-100 text-[#0D47A1] cursor-pointer"
                    aria-label={`Remove ${name}`}
                  >
                    <X size={11} />
                  </button>
                </span>
              );
            })}
          </div>
        )}

        {/* Search & add dropdown */}
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            id="asm-zone-search"
            type="text"
            autoComplete="off"
            value={zoneQuery}
            onFocus={() => setPickerOpen(true)}
            onBlur={() => setTimeout(() => setPickerOpen(false), 150)}
            onChange={(e) => {
              setZoneQuery(e.target.value);
              setPickerOpen(true);
            }}
            placeholder="Search & add a zone city..."
            className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-[#0D47A1] text-xs font-medium text-slate-800 bg-slate-50 focus:bg-white transition-colors"
          />

          {pickerOpen && (
            <div className="absolute left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-30 max-h-44 overflow-y-auto divide-y divide-slate-50">
              {zoneCandidates.length === 0 ? (
                <p className="px-3 py-2.5 text-[11px] text-slate-400 text-center">No matching cities available.</p>
              ) : (
                zoneCandidates.map((c) => {
                  const owner = owners[c.id];
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={Boolean(owner)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        if (!owner) addZone(c.id);
                      }}
                      className={`w-full px-3 py-2 flex items-center justify-between text-left text-xs transition-colors ${
                        owner
                          ? 'text-slate-300 cursor-not-allowed bg-slate-50/50'
                          : 'text-slate-700 hover:bg-blue-50 hover:text-[#0D47A1] cursor-pointer'
                      }`}
                    >
                      <span className="font-semibold">
                        {c.name}
                        {c.state && <span className={`ml-1.5 font-normal text-[10px] ${owner ? 'text-slate-300' : 'text-slate-400'}`}>{c.state}</span>}
                      </span>
                      {owner ? (
                        <span className="text-[10px] font-medium text-slate-400">Assigned: {owner}</span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#0D47A1]">
                          <Plus size={11} /> Add
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>
        <p className="text-[10px] text-slate-400 mt-1">One primary ASM per city. Past records stay safe on transfer.</p>
      </div>

      {/* Permissions — Compact horizontal rows */}
      <div>
        <span className={label}>Permissions</span>
        <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white">
          {modules.map((m) => (
            <div key={m} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">{m}</span>
              <div className="flex flex-wrap gap-1.5">
                {options
                  .filter((o) => o.module === m)
                  .map((o) => {
                    const checked = permissions.includes(o.key);
                    return (
                      <label
                        key={o.key}
                        title={o.description}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                          checked
                            ? 'border-[#0D47A1] bg-blue-50 text-[#0D47A1]'
                            : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="accent-[#0D47A1] w-3.5 h-3.5"
                          checked={checked}
                          onChange={() => toggle(o.key)}
                          aria-label={`${m}: ${o.level}`}
                        />
                        {o.level}
                      </label>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

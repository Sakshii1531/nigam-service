import { useEffect, useMemo, useState } from 'react';
import { Globe, MapPin, Building2, Hash, X } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';

const MODES = [
  { id: 'ALL', label: 'Pan India', hint: 'Available everywhere', icon: Globe },
  { id: 'STATES', label: 'Specific State', hint: 'Selected states only', icon: Building2 },
  { id: 'CITIES', label: 'Specific City', hint: 'Selected cities only', icon: MapPin },
  { id: 'PINCODES', label: 'Specific PIN Code', hint: 'Selected PINs only', icon: Hash },
];

/**
 * Reusable 4-mode location availability picker backed by the centralized
 * Location Master (`GET /super-admin/cities/location-master`).
 * Used by both Master Catalogue (Services) and Buy Section (Products).
 */
export default function LocationCoveragePicker({
  value = { mode: 'ALL', states: [], cities: [], pinCodes: [] },
  onChange,
  title = 'Location Coverage',
  fallbackCities = [],
}) {
  const mode = value?.mode || 'ALL';
  const selectedStates = Array.isArray(value?.states) ? value.states : [];
  const selectedCities = Array.isArray(value?.cities) ? value.cities : [];
  const selectedPins = Array.isArray(value?.pinCodes) ? value.pinCodes : [];

  const [master, setMaster] = useState({ states: [], cities: [] });
  const [cityStateFilter, setCityStateFilter] = useState('');
  const [cityDistrictFilter, setCityDistrictFilter] = useState('');
  const [pinStateFilter, setPinStateFilter] = useState('');
  const [pinDistrictFilter, setPinDistrictFilter] = useState('');
  const [pinCityFilter, setPinCityFilter] = useState('');
  const [manualPin, setManualPin] = useState('');

  useEffect(() => {
    let alive = true;
    apiRequest('/super-admin/cities/location-master')
      .then((res) => {
        if (!alive || !res) return;
        setMaster({
          states: Array.isArray(res.states) ? res.states : [],
          cities: Array.isArray(res.cities) ? res.cities : [],
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const allStates = useMemo(
    () => master.states.map((s) => s.state).filter(Boolean),
    [master.states],
  );

  const allCities = useMemo(() => {
    if (master.cities.length > 0) return master.cities;
    return fallbackCities.map((name) => ({ id: name, name, state: '', district: name, pinCodes: [] }));
  }, [master.cities, fallbackCities]);

  const cityDistrictsForState = useMemo(() => {
    const pool = cityStateFilter ? allCities.filter((c) => c.state === cityStateFilter) : allCities;
    return [...new Set(pool.map((c) => (c.district || '').trim()).filter(Boolean))].sort();
  }, [allCities, cityStateFilter]);

  const visibleCities = useMemo(() => {
    let pool = cityStateFilter ? allCities.filter((c) => c.state === cityStateFilter) : allCities;
    if (cityDistrictFilter) pool = pool.filter((c) => (c.district || '').trim() === cityDistrictFilter);
    return pool;
  }, [allCities, cityStateFilter, cityDistrictFilter]);

  const pinDistrictsForState = useMemo(() => {
    const pool = pinStateFilter ? allCities.filter((c) => c.state === pinStateFilter) : allCities;
    return [...new Set(pool.map((c) => (c.district || '').trim()).filter(Boolean))].sort();
  }, [allCities, pinStateFilter]);

  const pinCitiesForState = useMemo(() => {
    let pool = pinStateFilter ? allCities.filter((c) => c.state === pinStateFilter) : allCities;
    if (pinDistrictFilter) pool = pool.filter((c) => (c.district || '').trim() === pinDistrictFilter);
    return pool;
  }, [allCities, pinStateFilter, pinDistrictFilter]);

  const activePinCity = useMemo(
    () => allCities.find((c) => c.name === pinCityFilter),
    [allCities, pinCityFilter],
  );

  const emit = (patch) => onChange({ mode, states: selectedStates, cities: selectedCities, pinCodes: selectedPins, ...patch });

  const toggleItem = (list, item, field) => {
    const next = list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
    emit({ [field]: next });
  };

  const addManualPins = () => {
    const tokens = manualPin
      .split(/[\s,;]+/)
      .map((t) => t.trim())
      .filter((t) => /^\d{6}$/.test(t));
    if (tokens.length > 0) {
      emit({ pinCodes: [...new Set([...selectedPins, ...tokens])].sort() });
    }
    setManualPin('');
  };

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700">{title}</span>
        <span className="text-[11px] font-semibold text-slate-500">
          {mode === 'ALL'
            ? 'All India'
            : mode === 'STATES'
            ? `${selectedStates.length} state${selectedStates.length === 1 ? '' : 's'}`
            : mode === 'CITIES'
            ? `${selectedCities.length} cit${selectedCities.length === 1 ? 'y' : 'ies'}`
            : `${selectedPins.length} PIN${selectedPins.length === 1 ? '' : 's'}`}
        </span>
      </div>

      {/* 4 Mode Selector */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {MODES.map(({ id, label, hint, icon: Icon }) => {
          const active = mode === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => emit({ mode: id })}
              className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                active
                  ? 'border-[#0D47A1] bg-blue-50 text-[#0D47A1] shadow-xs'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <Icon size={13} />
                <span>{label}</span>
              </div>
              <p className="text-[10px] text-slate-400 mt-0.5">{hint}</p>
            </button>
          );
        })}
      </div>

      {/* Pan India */}
      {mode === 'ALL' && (
        <p className="text-xs text-slate-500 bg-white border border-slate-200 rounded-lg px-3 py-2">
          Available across all operational locations in India.
        </p>
      )}

      {/* Specific States */}
      {mode === 'STATES' && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {allStates.length === 0 && (
              <p className="text-xs text-slate-400">No active states found in Location Master.</p>
            )}
            {allStates.map((st) => {
              const on = selectedStates.includes(st);
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => toggleItem(selectedStates, st, 'states')}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                    on ? 'bg-[#0D47A1] text-white border-[#0D47A1]' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {st}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Specific Cities */}
      {mode === 'CITIES' && (
        <div className="space-y-2">
          {allStates.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={cityStateFilter}
                onChange={(e) => {
                  setCityStateFilter(e.target.value);
                  setCityDistrictFilter('');
                }}
                className="border border-slate-200 bg-white rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-[#0D47A1]"
              >
                <option value="">All States ({allCities.length} cities)</option>
                {allStates.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
              <select
                value={cityDistrictFilter}
                onChange={(e) => setCityDistrictFilter(e.target.value)}
                className="border border-slate-200 bg-white rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-[#0D47A1]"
              >
                <option value="">All Districts ({cityDistrictsForState.length})</option>
                {cityDistrictsForState.map((dist) => (
                  <option key={dist} value={dist}>{dist}</option>
                ))}
              </select>
            </div>
          )}
          <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
            {visibleCities.map((c) => {
              const on = selectedCities.includes(c.name);
              return (
                <button
                  key={c.id || c.name}
                  type="button"
                  onClick={() => toggleItem(selectedCities, c.name, 'cities')}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                    on ? 'bg-[#0D47A1] text-white border-[#0D47A1]' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {c.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Specific PIN Codes */}
      {mode === 'PINCODES' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select
              value={pinStateFilter}
              onChange={(e) => {
                setPinStateFilter(e.target.value);
                setPinDistrictFilter('');
                setPinCityFilter('');
              }}
              className="border border-slate-200 bg-white rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-[#0D47A1]"
            >
              <option value="">Select State...</option>
              {allStates.map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
            <select
              value={pinDistrictFilter}
              onChange={(e) => {
                setPinDistrictFilter(e.target.value);
                setPinCityFilter('');
              }}
              className="border border-slate-200 bg-white rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-[#0D47A1]"
            >
              <option value="">All Districts ({pinDistrictsForState.length})</option>
              {pinDistrictsForState.map((dist) => (
                <option key={dist} value={dist}>{dist}</option>
              ))}
            </select>
            <select
              value={pinCityFilter}
              onChange={(e) => setPinCityFilter(e.target.value)}
              className="border border-slate-200 bg-white rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-[#0D47A1]"
            >
              <option value="">Select City to pick PINs...</option>
              {pinCitiesForState.map((c) => (
                <option key={c.id || c.name} value={c.name}>
                  {c.name} ({c.pinCodes?.length || 0} PINs)
                </option>
              ))}
            </select>
          </div>

          {activePinCity && (
            <div className="bg-white border border-slate-200 rounded-lg p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-slate-700">
                  {activePinCity.name} PIN codes ({activePinCity.pinCodes?.length || 0})
                </span>
                {activePinCity.pinCodes?.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...new Set([...selectedPins, ...activePinCity.pinCodes])].sort();
                      emit({ pinCodes: next });
                    }}
                    className="font-bold text-[#0D47A1] hover:underline cursor-pointer"
                  >
                    + Select all
                  </button>
                )}
              </div>
              {activePinCity.pinCodes?.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                  {activePinCity.pinCodes.map((pin) => {
                    const on = selectedPins.includes(pin);
                    return (
                      <button
                        key={pin}
                        type="button"
                        onClick={() => toggleItem(selectedPins, pin, 'pinCodes')}
                        className={`px-2 py-0.5 rounded font-mono text-[11px] font-semibold border cursor-pointer ${
                          on ? 'bg-[#0D47A1] text-white border-[#0D47A1]' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {pin}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[11px] text-slate-400">No PIN codes mapped to {activePinCity.name} yet.</p>
              )}
            </div>
          )}

          {/* Quick manual PIN paste */}
          <div className="flex gap-2">
            <input
              type="text"
              value={manualPin}
              onChange={(e) => setManualPin(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addManualPins();
                }
              }}
              placeholder="Or type/paste 6-digit PINs (e.g. 411001, 411002)"
              className="flex-1 border border-slate-200 bg-white rounded-lg px-3 py-1.5 text-xs outline-none focus:border-[#0D47A1]"
            />
            <button
              type="button"
              onClick={addManualPins}
              className="px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-semibold hover:bg-slate-800 cursor-pointer"
            >
              Add
            </button>
          </div>

          {selectedPins.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span className="font-semibold">Selected PIN Codes ({selectedPins.length})</span>
                <button
                  type="button"
                  onClick={() => emit({ pinCodes: [] })}
                  className="text-rose-600 font-semibold hover:underline cursor-pointer"
                >
                  Clear all
                </button>
              </div>
              <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto p-2 bg-white border border-slate-200 rounded-lg">
                {selectedPins.map((pin) => (
                  <span
                    key={pin}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-[#0D47A1] font-mono text-[10px] font-bold"
                  >
                    {pin}
                    <button
                      type="button"
                      onClick={() => emit({ pinCodes: selectedPins.filter((p) => p !== pin) })}
                      className="hover:text-rose-600"
                    >
                      <X size={10} />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

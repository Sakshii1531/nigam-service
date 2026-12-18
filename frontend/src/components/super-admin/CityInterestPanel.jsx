// Cities NCC does not serve yet that partners and customers have asked for.
// Starting one of these cities (Add Operational City) messages everyone listed.
import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, MapPinned, Plus, UserRound, Wrench } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';

const when = d => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export default function CityInterestPanel({ refreshKey, onAddCity }) {
  const [groups, setGroups] = useState(null), [open, setOpen] = useState(null);
  useEffect(() => {
    apiRequest('/super-admin/cities/interest', { auth: true, silentError: true }).then(list => setGroups(Array.isArray(list) ? list : [])).catch(() => setGroups([]));
  }, [refreshKey]);
  if (!groups) return null;
  return <section aria-labelledby="city-interest" className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 id="city-interest" className="flex items-center gap-2 text-sm font-bold text-slate-900"><MapPinned size={16} className="text-amber-600" />Requests from other cities</h3>
        <p className="mt-0.5 text-xs text-slate-600">Partners and customers who live where NCC does not work yet. When you add one of these cities, everyone listed gets a message.</p>
      </div>
      {groups.length > 0 && <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-amber-800 ring-1 ring-amber-200">{groups.length} {groups.length === 1 ? 'city' : 'cities'}</span>}
    </div>
    {!groups.length ? <p className="mt-3 text-xs text-slate-500">No requests yet.</p> : <div className="mt-3 overflow-hidden rounded-xl border border-amber-100 bg-white">
      <table className="w-full text-left text-xs">
        <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2">City</th><th className="px-3 py-2">Partners</th><th className="px-3 py-2">Customers</th><th className="px-3 py-2">Last request</th><th className="px-3 py-2 text-right">Action</th></tr></thead>
        <tbody>
          {groups.map(g => {
            const key = `${g.city}|${g.state}`, shown = open === key;
            return [
              <tr key={key} className="border-t border-slate-100">
                <td className="px-3 py-2.5 font-semibold text-slate-900">{g.city}{g.state && <span className="font-normal text-slate-500">, {g.state}</span>}</td>
                <td className="px-3 py-2.5 font-bold text-slate-800">{g.partners}</td>
                <td className="px-3 py-2.5 font-bold text-slate-800">{g.customers}</td>
                <td className="px-3 py-2.5 text-slate-600">{when(g.latestAt)}</td>
                <td className="px-3 py-2.5 text-right">
                  <div className="inline-flex gap-2">
                    <button type="button" aria-expanded={shown} onClick={() => setOpen(shown ? null : key)} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50">{shown ? <ChevronUp size={13} /> : <ChevronDown size={13} />}People</button>
                    <button type="button" onClick={() => onAddCity(g)} className="inline-flex items-center gap-1 rounded-lg bg-[#0D47A1] px-2.5 py-1.5 font-semibold text-white hover:bg-blue-800"><Plus size={13} />Add city</button>
                  </div>
                </td>
              </tr>,
              shown && <tr key={`${key}-people`} className="bg-slate-50/70"><td colSpan={5} className="px-3 py-2">
                <ul className="divide-y divide-slate-100">
                  {g.people.map((p, i) => <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-800">{p.kind === 'partner' ? <Wrench size={12} className="text-[#0D47A1]" /> : <UserRound size={12} className="text-emerald-600" />}{p.name || (p.kind === 'partner' ? 'New partner' : 'Customer')}</span>
                    <span className="text-slate-600">{p.phone}</span>
                    <span className="text-slate-500">{[p.district, p.pincode].filter(Boolean).join(' · ')}</span>
                    <span className="text-slate-400">{p.kind === 'partner' ? 'Partner' : 'Customer'} · {when(p.askedAt)}</span>
                    {p.serviceProviderId && <a className="font-semibold text-[#0D47A1] hover:underline" href={`/super-admin/service-partners/${p.serviceProviderId}`}>Open partner</a>}
                  </li>)}
                </ul>
              </td></tr>,
            ];
          })}
        </tbody>
      </table>
    </div>}
  </section>;
}

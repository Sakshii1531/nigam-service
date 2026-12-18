import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import AdminShell, { Panel } from '../../../components/super-admin/partner-warranty/AdminShell';
import BrandWorkForm from '../../../components/super-admin/partner-warranty/BrandWorkForm';
import { useApiData } from '../../../hooks/useApiData';
import { adminWarrantyApi } from '../../../lib/adminWarrantyApi';

// Super Admin → Partner Warranty → Partner Eligibility (docs/partner-warranty
// Phases 6 and 14, client #9): which partner brands a service partner may do
// warranty jobs for, in which of their categories, and where (radius / pincodes).
// A brand with at least one assigned partner only gets its own assigned partners.

export default function PartnerEligibility() {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [selected, setSelected] = useState(null);
  const partners = useApiData(() => adminWarrantyApi.searchPartners(term), [term], { initial: [] });

  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const list = Array.isArray(partners.data) ? partners.data : partners.data?.items || [];

  return (
    <AdminShell title="Partner Eligibility" subtitle="Brand authorization and service area for warranty jobs">
      <div className="grid grid-cols-3 gap-5 items-start">
        <Panel title="Service partners">
          <div className="relative mb-3">
            <label htmlFor="pe-q" className="sr-only">
              Search partners
            </label>
            <Search size={14} className="absolute left-3 top-2.5 text-[#94A3B8]" aria-hidden="true" />
            <input id="pe-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone or email" className="w-full pl-9 pr-3 py-2 border border-[#E2E8F0] rounded-xl text-xs bg-[#F8FAFC]" />
          </div>
          <ul className="space-y-1 max-h-[60vh] overflow-y-auto">
            {list.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setSelected(p.id)}
                  className={`w-full text-left px-3 py-2 rounded-xl border text-xs ${selected === p.id ? 'border-[#0D47A1] bg-[#EEF4FF]' : 'border-transparent hover:bg-[#F8FAFC]'}`}
                >
                  <p className="font-bold">{p.name}</p>
                  <p className="text-[10px] text-[#64748B]">
                    {p.phone} · {p.serviceCityName || p.city?.name || '—'} · {(p.specs || []).join(', ')}
                  </p>
                </button>
              </li>
            ))}
            {!partners.loading && list.length === 0 && <li className="text-xs text-[#94A3B8] px-3">No partners found.</li>}
          </ul>
        </Panel>
        <div className="col-span-2">
          {selected ? <Panel title={list.find((p) => p.id === selected)?.name || 'Brand work'}><BrandWorkForm key={selected} id={selected} /></Panel> : <Panel><p className="text-xs text-[#64748B]">Choose a partner to set their warranty eligibility.</p></Panel>}
        </div>
      </div>
    </AdminShell>
  );
}

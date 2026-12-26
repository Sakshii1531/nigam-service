import { useEffect, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import Sidebar from '../../components/super-admin/Sidebar';
import Topbar from '../../components/super-admin/Topbar';
import EwPlansTab from '../../components/super-admin/plans/EwPlansTab';
import { apiRequest } from '../../lib/apiClient';

// Super Admin → Plans (docs/master-catalogue Phases 12–13): everything a
// customer can buy besides a service booking — AMC plans (membership merged
// in) and extended-warranty packs. No price for these lives in app code.

// AMC plans have their own page in the AMC section (pages/super-admin/amc).
const TABS = [
  { id: 'warranty', label: 'NCC Shield' },
];

export default function Plans() {
  const [params, setParams] = useSearchParams();
  const tab = 'warranty';
  const [categories, setCategories] = useState([]);

  useEffect(() => {
    let alive = true;
    apiRequest('/catalog/categories', { silentError: true })
      .then((list) => alive && setCategories((Array.isArray(list) ? list : []).map((c) => ({ key: c.key, name: c.name }))))
      .catch(() => alive && setCategories([]));
    return () => {
      alive = false;
    };
  }, []);

  if (params.get('tab') === 'amc') return <Navigate to="/super-admin/amc/plans" replace />;
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex text-slate-800">
      <Sidebar />
      <div className="flex-1 ml-64 min-h-screen flex flex-col min-w-0">
        <Topbar title="NCC Shield Plans" subtitle="Extended warranty packs customers can buy: prices, claims and benefits" />
        <div className="p-6 space-y-6 flex-1">
          <div role="tablist" aria-label="Plan types" className="flex gap-1 bg-slate-100 p-1 rounded-xl w-fit">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setParams({ tab: t.id })}
                className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${tab === t.id ? 'bg-white text-[#0D47A1] shadow-sm' : 'text-slate-500'}`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {tab === 'warranty' && <EwPlansTab categories={categories} />}
        </div>
      </div>
    </div>
  );
}

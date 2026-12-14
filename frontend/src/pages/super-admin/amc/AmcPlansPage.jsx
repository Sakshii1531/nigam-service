import { useEffect, useState } from 'react';
import Sidebar from '../../../components/super-admin/Sidebar';
import Topbar from '../../../components/super-admin/Topbar';
import AmcPlansTab from '../../../components/super-admin/plans/AmcPlansTab';
import { apiRequest } from '../../../lib/apiClient';

// Super Admin → AMC → AMC Plans. AMC is its own section, separate from NCC Shield.
export default function AmcPlansPage() {
  const [categories, setCategories] = useState([]);
  useEffect(() => {
    let alive = true;
    apiRequest('/catalog/categories', { silentError: true })
      .then((list) => alive && setCategories((Array.isArray(list) ? list : []).map((c) => ({ key: c.key, name: c.name }))))
      .catch(() => alive && setCategories([]));
    return () => { alive = false; };
  }, []);
  return <div className="min-h-screen bg-[#F8FAFC] flex text-slate-800">
    <Sidebar />
    <div className="flex-1 ml-64 min-h-screen flex flex-col">
      <Topbar title="AMC Plans" subtitle="What customers can buy in the AMC section: tiers, prices by appliance age, visits and what's covered" />
      <div className="p-6 space-y-4 flex-1">
        <p className="max-w-3xl rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs leading-5 text-slate-700">Customers pick the appliance, its age and a plan, then pay. Give each appliance a <strong>Silver</strong> (basic) and a <strong>Gold</strong> (comprehensive) plan so they can compare them side by side. No photos or invoices are asked: the technician checks the appliance on the first visit and the AMC starts that day.</p>
        <AmcPlansTab categories={categories} />
      </div>
    </div>
  </div>;
}

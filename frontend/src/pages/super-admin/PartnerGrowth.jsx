import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Loader2, Lock } from 'lucide-react';
import Sidebar from '../../components/super-admin/Sidebar';
import Topbar from '../../components/super-admin/Topbar';
import { apiRequest } from '../../lib/apiClient';
import { useAuth } from '../../context/AuthContext';
import { ErrorNote, SecondaryButton } from '../../components/super-admin/catalogue/ui';
import { MilestonesPanel, RanksPanel, SettingsPanel } from '../../components/super-admin/growth/ConfigPanels';
import BenefitsPanel from '../../components/super-admin/growth/BenefitsPanel';
import ClaimsPanel from '../../components/super-admin/growth/ClaimsPanel';
import { RecognitionPanel, ReportsPanel } from '../../components/super-admin/growth/InsightPanels';

const TABS = [
  ['ranks', 'Career Ranks'],
  ['loyalty', 'Loyalty Milestones'],
  ['benefits', 'Benefits Manager'],
  ['schemes', 'Welfare Schemes'],
  ['claims', 'Claims & Approvals'],
  ['rewards', 'Rewards & Incentives'],
  ['recognition', 'Partner Recognition'],
  ['reports', 'Reports & Analytics'],
  ['settings', 'Settings'],
];
const INCENTIVES = ['Fixed Bonus', 'Performance Bonus', 'Monthly Allowance', 'Festival Gifts', 'Loyalty Grant'];
const KEYS = ['welfare:manage', 'welfare:review', 'welfare:finance'];
const API = '/super-admin/partner-growth';

export default function PartnerGrowth() {
  const { user } = useAuth();
  const permissions = user?.permissions || [];
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);
  const [toast, setToast] = useState('');
  const canManage = permissions.includes('welfare:manage');
  const canClaims = permissions.includes('welfare:review') || permissions.includes('welfare:finance');
  const tabs = TABS.filter(([key]) => key !== 'claims' || canClaims);
  const tab = tabs.some(([key]) => key === params.get('tab')) ? params.get('tab') : 'ranks';

  const onToast = (message) => {
    setToast(message);
    setTimeout(() => setToast(''), 3500);
  };
  const load = useCallback(async () => {
    try {
      const [config, options, benefits] = await Promise.all(['config', 'options', 'benefits'].map((p) => apiRequest(`${API}/${p}`, { auth: true, silentError: true })));
      setData({ config, options, benefits });
      setError('');
    } catch (err) {
      setDenied(err.status === 403);
      setError(err.message || 'Could not load this page.');
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  const onSaved = (config, message) => {
    setData((d) => ({ ...d, config }));
    onToast(message);
  };
  const common = data && { config: data.config, options: data.options, benefits: data.benefits, canManage, onSaved, onToast, reload: load };
  // A saved revision remounts the forms that hold their own draft.
  const version = data?.config.revision;

  return (
    <div className="flex min-h-screen bg-[#F4F7FE]">
      <Sidebar />
      <div className="ml-64 flex min-h-screen min-w-0 flex-1 flex-col">
        <Topbar title="Partner Rank & Benefits Management" />
        <main className="flex min-w-0 flex-col gap-5 p-6 text-left">
          {toast && <p role="status" className="fixed right-8 top-20 z-[90] flex items-center gap-2 rounded-xl bg-[#0A2257] px-5 py-3 text-sm font-bold text-white shadow-xl"><Check size={16} /> {toast}</p>}
          {denied ? (
            <section className="mx-auto mt-10 max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
              <Lock className="mx-auto text-slate-400" aria-hidden="true" />
              <h2 className="mt-3 text-base font-extrabold text-[#0A2257]">You need permission to open this</h2>
              <p className="mt-2 text-sm text-slate-700">In Roles &amp; Permissions, add one or more of these to your role, then log in again:</p>
              <ul className="mt-3 text-sm font-semibold text-slate-800">{KEYS.map((k) => <li key={k}>{k}</li>)}</ul>
            </section>
          ) : (
            <>
              <nav className="overflow-x-auto rounded-2xl border border-slate-200 bg-white px-2">
                <div role="tablist" aria-label="Partner Growth & Welfare" className="flex w-max">
                  {tabs.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setParams({ tab: key })} className={`whitespace-nowrap border-b-[3px] px-3 py-3.5 text-xs font-bold cursor-pointer ${tab === key ? 'border-[#0D47A1] text-[#0D47A1]' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>{label}</button>)}
                </div>
              </nav>
              {error && <div className="flex items-center gap-3"><ErrorNote message={error} /><SecondaryButton onClick={load}>Try again</SecondaryButton></div>}
              {!data && !error && <Loader2 className="mx-auto my-10 animate-spin text-slate-400" />}
              {data && (
                <>
                  {tab === 'ranks' && <RanksPanel {...common} onEditBenefits={() => setParams({ tab: 'benefits' })} />}
                  {tab === 'loyalty' && <MilestonesPanel key={version} {...common} />}
                  {tab === 'benefits' && <BenefitsPanel key="benefits" {...common} title="Benefits Manager" kind="benefit" hint="Partners see a benefit only while it is Active. Preview each version before activating it." />}
                  {tab === 'schemes' && <BenefitsPanel key="schemes" {...common} title="Welfare Schemes" kind="scheme" hint="Long-term support such as education, medical and long-service schemes. Activate one only after it is formally approved and funded." />}
                  {tab === 'claims' && <ClaimsPanel permissions={permissions} statuses={data.options.claimStatuses} />}
                  {tab === 'rewards' && <BenefitsPanel key="rewards" {...common} title="Rewards & Incentives" categories={INCENTIVES} hint="Bonuses, allowances, gifts and grants, from both Benefits and Welfare Schemes." />}
                  {tab === 'recognition' && <RecognitionPanel {...common} />}
                  {tab === 'reports' && <ReportsPanel />}
                  {tab === 'settings' && <SettingsPanel key={version} {...common} />}
                </>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

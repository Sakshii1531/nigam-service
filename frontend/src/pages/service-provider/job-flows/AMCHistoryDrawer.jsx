import { useState, useEffect } from 'react';
import { CheckCircle, AlertTriangle, Clock, ChevronRight, ClipboardCheck } from 'lucide-react';
import { apiRequest } from '../../../lib/apiClient';

// The visit history behind this contract, read from the server. No invented
// appliance-specific tasks (such as RO/TDS readings) are shown here.

const statusIcon = (type, status) => {
  if (status === 'completed' && type === 'scheduled') {
    return <CheckCircle className="h-5 w-5 text-[#00C853] shrink-0 mt-0.5" />;
  }
  if (type === 'unscheduled') {
    return <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />;
  }
  return <Clock className="h-5 w-5 text-[#0D47A1] shrink-0 mt-0.5" />;
};

const AMCHistoryDrawer = ({ job, onStartVisit }) => {
  const [history, setHistory] = useState({ subscription: null, visits: [] });
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    if (!job?.id) return;
    let cancelled = false;
    apiRequest(`/service-provider/jobs/${job.id}/amc-history`, { auth: true })
      .then((res) => { if (!cancelled) setHistory(res || { subscription: null, visits: [] }); })
      .catch((err) => { if (!cancelled) setLoadError(err.message || 'Could not load the AMC history.'); });
    return () => { cancelled = true; };
  }, [job?.id]);

  const AMC_HISTORY = history.visits.map((v) => ({
    id: v.id,
    type: 'scheduled',
    visitNumber: v.visitNumber,
    date: v.scheduledDate ? new Date(v.scheduledDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Not scheduled',
    label: `Visit ${v.visitNumber}${history.subscription?.visitsTotal ? ` of ${history.subscription.visitsTotal}` : ''} — ${v.status}`,
    tasks: Array.isArray(v.tasks) ? v.tasks.filter(Boolean) : [],
    serviceProvider: v.serviceProvider || 'Unassigned',
    status: v.status === 'Completed' ? 'completed' : 'pending',
    notes: v.notes,
  }));

  const sub = history.subscription;
  const totalVisits = sub?.visitsTotal ?? job?.amcVisitsTotal ?? 0;
  const currentVisitsRemaining = sub?.visitsRemaining ?? job?.amcVisitsRemaining ?? 0;
  const currentVisitNum = job?.amc?.visitNumber ?? job?.amcVisitNumber ?? (AMC_HISTORY.filter((v) => v.status === 'completed').length + 1);
  const planName = sub?.planName || job?.amc?.planName || job?.amcPlanName || 'AMC Plan';
  const inspectionDue = Boolean(sub?.inspectionDue || job?.amc?.inspectionDue);

  // Months remaining calc (only meaningful once the AMC has actually started)
  const expiryDate = sub?.expiryDate
    ? new Date(sub.expiryDate)
    : job?.amc?.planExpiry || job?.amcPlanExpiry ? new Date(job?.amc?.planExpiry || job.amcPlanExpiry) : null;
  const now = new Date();
  const monthsLeft = !inspectionDue && expiryDate
    ? Math.max(0, (expiryDate.getFullYear() - now.getFullYear()) * 12 + (expiryDate.getMonth() - now.getMonth()))
    : null;

  const applianceLabel = [job?.brand, job?.product || job?.category || job?.applianceCategory].filter(Boolean).join(' ').trim();
  const serviceSummary = job?.complaint || job?.serviceTitle || '';
  const todayTasks = inspectionDue
    ? [
        'Inspect appliance condition & capture product photo',
        'Record serial number, model & serial label photo',
        serviceSummary ? `Complete first visit: ${serviceSummary}` : 'Complete first preventive service',
      ]
    : [
        serviceSummary ? `Service booked: ${serviceSummary}` : 'Perform scheduled preventive maintenance',
        'Check appliance operation & note any repair or parts needed',
      ];

  const visitsWord = currentVisitsRemaining === 1 ? 'visit' : 'visits';

  return (
    <div className="fixed inset-0 bg-[#052355]/50 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="AMC Service History"
        className="bg-white w-full sm:max-w-lg rounded-t-[2rem] sm:rounded-3xl shadow-2xl flex flex-col max-h-[90dvh] sm:max-h-[85vh] overflow-hidden"
      >
        {/* Drawer Handle (mobile) */}
        <div className="flex sm:hidden justify-center pt-3 pb-1 shrink-0">
          <div className="w-10 h-1 bg-slate-200 rounded-full" />
        </div>

        {/* Header */}
        <div className="px-4 sm:px-6 pt-3 sm:pt-5 pb-4 border-b border-slate-100 shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#052355]">Service History</h2>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {applianceLabel ? `${applianceLabel} · review before starting` : "Review before starting today's visit"}
              </p>
            </div>
            {/* AMC Summary Chip */}
            <div className="bg-amber-50 border border-amber-200 rounded-2xl px-3 py-2 text-left sm:text-right shrink-0">
              <span className="text-[10px] text-amber-800 font-bold uppercase tracking-wide block">
                {planName}
              </span>
              <span className="text-[11px] text-amber-700 font-medium block mt-0.5">
                {inspectionDue
                  ? 'Starts on this visit'
                  : monthsLeft === null
                    ? 'Expiry not recorded'
                    : `${monthsLeft} mo left`}
                {totalVisits > 0 ? ` · ${currentVisitsRemaining}/${totalVisits} ${visitsWord} left` : ''}
              </span>
            </div>
          </div>
        </div>

        {/* Timeline — scrollable */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 flex flex-col gap-4">

          {/* Past visits recorded against this contract */}
          {loadError && (
            <p className="text-xs font-semibold text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
              {loadError}
            </p>
          )}
          {!loadError && AMC_HISTORY.length === 0 && (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-3 text-center">
              <p className="text-xs font-semibold text-slate-500">
                No previous visits recorded on this contract.
              </p>
            </div>
          )}
          {AMC_HISTORY.map((entry, idx) => (
            <div key={entry.id} className="flex gap-3 relative">
              {/* Connector line */}
              {idx < AMC_HISTORY.length && (
                <div className="absolute left-2.5 top-6 -bottom-5 w-0.5 bg-slate-100 z-0" />
              )}
              {statusIcon(entry.type, entry.status)}
              <div className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-2xl p-3.5 flex flex-col gap-2 text-left">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                    entry.status === 'completed'
                      ? 'bg-green-50 text-green-700'
                      : 'bg-blue-50 text-blue-700'
                  }`}>
                    Visit {entry.visitNumber}
                  </span>
                  <span className="text-[11px] text-slate-500">{entry.date}</span>
                </div>

                {entry.tasks.length > 0 ? (
                  <div className="flex flex-col gap-1.5">
                    {entry.tasks.map((task, i) => (
                      <div key={i} className="flex items-start gap-2">
                        <CheckCircle className="h-3.5 w-3.5 text-green-500 shrink-0 mt-0.5" />
                        <span className="text-xs text-slate-700 leading-snug">{task}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-600 leading-snug">
                    {entry.notes || entry.label}
                  </p>
                )}

                <div className="border-t border-slate-200/70 pt-1.5 mt-0.5">
                  <span className="text-[11px] text-slate-500">
                    Service Partner: <strong className="text-[#052355]">{entry.serviceProvider}</strong>
                  </span>
                </div>
              </div>
            </div>
          ))}

          {/* TODAY's visit — Current */}
          <div className="flex gap-3 relative">
            <Clock className="h-5 w-5 text-[#0D47A1] shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0 bg-[#EEF4FF] border border-[#0D47A1]/25 rounded-2xl p-3.5 sm:p-4 flex flex-col gap-2.5 text-left">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#0D47A1] text-white">
                  <ClipboardCheck className="h-3 w-3" />
                  Visit {currentVisitNum}{inspectionDue ? ' · First Visit Check' : ' — Today'}
                </span>
                <span className="text-[11px] text-[#0D47A1] font-semibold">Now</span>
              </div>
              <div className="flex flex-col gap-2">
                {todayTasks.map((task, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <div className="h-3 w-3 rounded-full border-2 border-[#0D47A1] shrink-0 mt-1" />
                    <span className="text-xs text-[#052355] font-semibold leading-snug">{task}</span>
                  </div>
                ))}
              </div>
              {inspectionDue && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200/80 rounded-xl px-3 py-2 font-medium leading-snug">
                  Complete the appliance &amp; serial check on this visit to activate the customer&apos;s AMC.
                </p>
              )}
            </div>
          </div>

        </div>

        {/* CTA Button */}
        <div className="px-4 sm:px-6 pb-5 sm:pb-6 pt-3 border-t border-slate-100 shrink-0 bg-white">
          <button
            type="button"
            onClick={onStartVisit}
            className="w-full bg-[#FFA000] hover:bg-amber-500 active:scale-[0.99] text-white font-bold py-3.5 sm:py-4 rounded-2xl text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
          >
            Understood, Start Visit
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>

      </div>
    </div>
  );
};

export default AMCHistoryDrawer;

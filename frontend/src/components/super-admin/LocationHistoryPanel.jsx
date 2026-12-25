import { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';

/**
 * Reusable change history list backed by `LocationChangeLog`
 * (`GET /super-admin/cities/location-history?entityType=...&entityId=...`).
 * Used for both Service Offerings and Buy Products.
 */
export default function LocationHistoryPanel({ entityType, entityId, refreshKey = 0, title = 'Location Availability History' }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!entityType || !entityId) {
      setLogs([]);
      setLoading(false);
      return undefined;
    }
    let alive = true;
    setLoading(true);
    apiRequest(
      `/super-admin/cities/location-history?entityType=${encodeURIComponent(entityType)}&entityId=${encodeURIComponent(entityId)}`,
      { auth: true },
    )
      .then((res) => {
        if (alive) setLogs(Array.isArray(res) ? res : []);
      })
      .catch(() => {
        if (alive) setLogs([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [entityType, entityId, refreshKey]);

  const fmt = (iso) =>
    iso
      ? new Date(iso).toLocaleString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '—';

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
        <History size={14} className="text-[#0D47A1]" />
        <h3 className="text-xs font-extrabold text-slate-800">{title}</h3>
        <span className="ml-auto text-[11px] font-semibold text-slate-400">{logs.length}</span>
      </div>
      {loading ? (
        <p className="p-4 text-xs text-slate-400 text-center">Loading history…</p>
      ) : logs.length === 0 ? (
        <p className="p-4 text-xs text-slate-400 text-center">No availability changes recorded yet.</p>
      ) : (
        <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto">
          {logs.map((item) => (
            <div key={item.id || item._id} className="px-4 py-2.5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-800">{item.summary}</p>
                <p className="text-[10px] text-slate-400 mt-0.5">
                  {fmt(item.createdAt)} · by {item.changedByName || 'Super Admin'}
                </p>
              </div>
              <span className="shrink-0 text-[9px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-[#0D47A1] uppercase">
                {String(item.action || 'updated').replace(/_/g, ' ')}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

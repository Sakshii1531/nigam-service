import { useState, useEffect, useCallback } from 'react';
import Sidebar from '../../components/super-admin/Sidebar';
import Topbar from '../../components/super-admin/Topbar';
import { 
  Package, 
  CheckCircle2, 
  X, 
  Clock, 
  Truck, 
  AlertTriangle, 
  Eye, 
  User, 
  Phone, 
  Building, 
  Wrench, 
  FileText
} from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';

const STATUS_STYLES = {
  Pending: 'bg-amber-50 text-amber-700 border-amber-200',
  Approved: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  'Ready to Hand Over': 'bg-blue-50 text-blue-700 border-blue-200',
  'Handed Over': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Dispatched: 'bg-blue-50 text-blue-700 border-blue-200',
  Delivered: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
};

// A part already in NCC warehouse stock only needs approving and handing
// over — no shipping leg — while a procured part genuinely gets dispatched
// and delivered. Two different ladders, picked by fulfillmentType.
const FILTERS = ['All', 'Pending', 'Approved', 'Ready to Hand Over', 'Handed Over', 'Dispatched', 'Delivered', 'Received', 'Installed', 'Rejected'];

const PAGE_SIZE = 25;
const TIME_SLOTS = [
  '08:00 AM - 11:00 AM',
  '10:00 AM - 01:00 PM',
  '12:00 PM - 03:00 PM',
  '04:00 PM - 07:00 PM',
];
const tomorrowDateInput = () => {
  const d = new Date(Date.now() + 86400000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const PartRequests = () => {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [brandApproval, setBrandApproval] = useState('');
  const [filter, setFilter] = useState('All');
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ total: 0, totalPages: 1, counts: {} });
  const [busyId, setBusyId] = useState(null);

  // Modal State for viewing spare part details
  const [selectedRequest, setSelectedRequest] = useState(null);
  // Optional Revisit date/time picker modal for terminal handover (Handed Over / Delivered)
  const [handoverModal, setHandoverModal] = useState(null); // { id, status }
  const [revisitDate, setRevisitDate] = useState(tomorrowDateInput);
  const [revisitSlot, setRevisitSlot] = useState('10:00 AM - 01:00 PM');
  const [revisitNotes, setRevisitNotes] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
      if (brandApproval) qs.set('brandApproval', brandApproval);
      if (filter !== 'All') qs.set('status', filter);
      const res = await apiRequest(`/super-admin/part-orders?${qs.toString()}`, { auth: true, envelope: true });
      const items = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
      setRequests(items);
      if (res?.meta) {
        setMeta({
          total: Number(res.meta.total ?? items.length),
          totalPages: Number(res.meta.totalPages ?? 1),
          counts: res.meta.counts || {},
        });
      }

      // If a modal is open, keep selectedRequest updated
      if (selectedRequest) {
        const updated = items.find(item => item.id === selectedRequest.id || item._id === selectedRequest._id);
        if (updated) setSelectedRequest(updated);
      }
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load part requests.');
    } finally {
      setLoading(false);
    }
  }, [filter, brandApproval, page]);

  useEffect(() => { load(); }, [load]);

  // Lock body scroll when modal is active
  useEffect(() => {
    if (selectedRequest) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [selectedRequest]);

  const decide = async (id, status, extraBody = null) => {
    if ((status === 'Handed Over' || status === 'Delivered') && !extraBody) {
      setRevisitDate(tomorrowDateInput());
      setRevisitSlot('10:00 AM - 01:00 PM');
      setRevisitNotes('');
      setHandoverModal({ id, status });
      return;
    }
    setBusyId(id);
    try {
      await apiRequest(`/super-admin/part-orders/${id}`, {
        method: 'PATCH',
        auth: true,
        body: extraBody ? { status, ...extraBody } : { status },
      });
      setHandoverModal(null);
      setToast(
        status === 'Approved'
          ? 'Approved — request approved.'
          : status === 'Ready to Hand Over'
          ? 'Marked ready — part is ready to hand over to the service partner.'
          : status === 'Handed Over'
          ? 'Handed over — stock updated & revisit has been rescheduled!'
          : status === 'Dispatched'
          ? 'Dispatched — spare parts are on the way to service partner.'
          : status === 'Delivered'
          ? 'Delivered — parts delivered & serviceProvider revisit has been rescheduled!'
          : `Request marked ${status}.`,
      );
      setTimeout(() => setToast(''), 4000);
      await load();
    } catch (err) {
      setError(err.message || `Could not mark this request ${status}.`);
    } finally {
      setBusyId(null);
    }
  };

  const counts = FILTERS.reduce((acc, f) => {
    acc[f] =
      meta.counts && Object.keys(meta.counts).length > 0
        ? (meta.counts[f] ?? 0)
        : (f === 'All' ? requests.length : requests.filter((r) => r.status === f).length);
    return acc;
  }, {});

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] relative text-slate-800">
      <Sidebar />
      <div className="flex-1 ml-64 min-h-screen flex flex-col min-w-0">
        <Topbar 
          title="Spare Part Requests" 
          subtitle="Manage serviceProvider spare part requests and warehouse fulfillment" 
        />

        <div className="p-6 flex flex-col gap-5">
          <label className="text-xs">Brand approval<select aria-label="Brand approval" value={brandApproval} onChange={e=>{ setBrandApproval(e.target.value); setPage(1); }} className="ml-2 border rounded p-2"><option value="">All</option>{['Pending','Approved','Rejected','Not Required'].map(s=><option key={s}>{s}</option>)}</select></label>
          {toast && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold rounded-xl px-4 py-3 flex items-center gap-2 animate-in fade-in">
              <CheckCircle2 size={15} /> {toast}
            </div>
          )}
          {error && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold rounded-xl px-4 py-3 flex items-center gap-2 animate-in fade-in">
              <AlertTriangle size={15} /> {error}
            </div>
          )}

          <div className="flex gap-2 flex-wrap">
            {FILTERS.map((f) => (
              <button
                key={f}
                onClick={() => { setFilter(f); setPage(1); }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                  filter === f ? 'bg-[#0D47A1] text-white border-[#0D47A1]' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {f} ({counts[f] ?? 0})
              </button>
            ))}
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-xs">
            {loading ? (
              <div className="p-12 text-center text-slate-400 font-semibold text-xs flex items-center justify-center gap-2">
                <div className="w-4 h-4 border-2 border-[#0D47A1] border-t-transparent rounded-full animate-spin"></div>
                Loading part requests…
              </div>
            ) : requests.length === 0 ? (
              <div className="p-12 text-center flex flex-col items-center gap-2">
                <Package size={32} className="text-slate-300" />
                <p className="text-sm font-bold text-[#1E293B]">No part requests{filter === 'All' ? '' : ` marked ${filter}`}</p>
                <p className="text-xs text-slate-500 max-w-sm">
                  When a service partner needs a spare part to finish a job, the request lands here for approval.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead className="bg-[#F8FAFC] text-[11px] uppercase tracking-wider text-[#64748B] border-b border-slate-200/80">
                    <tr>
                      <th className="px-5 py-3.5 font-bold">Request ID</th>
                      <th className="px-5 py-3.5 font-bold">Part Details</th>
                      <th className="px-5 py-3.5 font-bold">Service Provider</th>
                      <th className="px-5 py-3.5 font-bold">Job / Service Request</th>
                      <th className="px-5 py-3.5 font-bold">Source</th>
                      <th className="px-5 py-3.5 font-bold">Brand approval / Status</th>
                      <th className="px-5 py-3.5 font-bold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs font-medium">
                    {requests.map((r) => {
                      const sr = r.job?.serviceRequest;
                      return (
                        <tr key={r.id || r._id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="px-5 py-4 font-bold text-[#1E293B]">
                            <span className="font-mono text-xs text-[#0D47A1]">#{r.humanId || r.id?.slice(-6)}</span>
                          </td>

                          <td className="px-5 py-4">
                            <p className="font-bold text-[#1E293B] text-sm flex items-center gap-1.5">
                              <Package size={14} className="text-[#0D47A1]" /> {r.partName}
                            </p>
                            <p className="text-[11px] text-slate-500 font-semibold mt-0.5">
                              Qty {r.qty}{r.price ? ` · ₹${r.price}` : ''}{r.sku ? ` · SKU: ${r.sku}` : ''}
                            </p>
                          </td>

                          <td className="px-5 py-4 text-slate-700">
                            <p className="font-bold text-slate-800">{r.serviceProvider?.name || '—'}</p>
                            {r.serviceProvider?.phone && (
                              <p className="text-[11px] text-slate-500 font-medium">{r.serviceProvider.phone}</p>
                            )}
                          </td>

                          <td className="px-5 py-4 text-slate-600">
                            {sr ? (
                              <>
                                <span className="font-bold text-[#1E293B]">{sr.humanId}</span>
                                <span className="block text-[11px] text-slate-500 font-semibold">
                                  {sr.category}{sr.brand?.name ? ` · ${sr.brand.name}` : ' · D2C'}
                                </span>
                              </>
                            ) : (
                              <span className="text-[11px] text-slate-400 font-semibold">Restock (no job)</span>
                            )}
                          </td>

                          <td className="px-5 py-4">
                            <div className="flex flex-col gap-1">
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 uppercase w-fit">
                                {r.orderSource || 'NCC Warehouse'}
                              </span>
                              <span className="text-[9px] text-slate-400 font-bold uppercase tracking-wide">
                                {r.fulfillmentType === 'in_stock' ? 'In Stock — Hand Over' : 'Procurement — Ship'}
                              </span>
                            </div>
                          </td>

                          <td className="px-5 py-4">
                            <div className="flex flex-col gap-1">
                              <span className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-bold border w-fit ${STATUS_STYLES[r.status] || 'bg-slate-50 text-slate-600 border-slate-200'}`}>
                                {r.status}
                              </span>
                              <span className="block text-xs">Brand: {r.approval?.brand?.status || 'Not Required'}</span>
                              {r.status === 'Pending' && r.customerApprovalStatus === 'Pending' && (
                                <span className="text-[9px] text-amber-700 font-bold uppercase tracking-wide">Awaiting Customer</span>
                              )}
                            </div>
                          </td>

                          <td className="px-5 py-4 text-right">
                            <div className="flex gap-2 justify-end items-center">
                              {/* View Details Icon Button */}
                              <button
                                onClick={() => setSelectedRequest(r)}
                                className="inline-flex items-center gap-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer"
                                title="View Spare Part Details"
                              >
                                <Eye size={13} /> Details
                              </button>

                              {r.approval?.required?.includes('brand') && r.approval?.brand?.status !== 'Approved' ? <span className="text-amber-700">Awaiting brand approval</span> : r.status === 'Pending' && r.customerApprovalStatus === 'Pending' ? (
                                <>
                                  <span
                                    className="text-[10px] text-amber-700 font-bold bg-amber-50 border border-amber-200 px-2 py-1.5 rounded-lg inline-flex items-center gap-1"
                                    title="The customer hasn't approved this cost yet — nothing to action until they do."
                                  >
                                    <Clock size={11} /> Awaiting Customer
                                  </span>
                                  <button
                                    onClick={() => decide(r.id || r._id, 'Rejected')}
                                    disabled={busyId === (r.id || r._id) || (r.approval?.required?.includes('brand') && r.approval?.brand?.status !== 'Approved')}
                                    className="inline-flex items-center gap-1 bg-white hover:bg-slate-50 disabled:opacity-60 text-rose-600 text-[11px] font-bold px-2.5 py-1.5 rounded-lg border border-slate-200 transition-colors cursor-pointer"
                                  >
                                    <X size={13} /> Reject
                                  </button>
                                </>
                              ) : r.status === 'Pending' ? (
                                <>
                                  <button
                                    onClick={() => decide(r.id || r._id, 'Approved')}
                                    disabled={busyId === (r.id || r._id) || (r.approval?.required?.includes('brand') && r.approval?.brand?.status !== 'Approved')}
                                    className="inline-flex items-center gap-1 bg-[#0D47A1] hover:bg-blue-800 disabled:opacity-60 text-white text-[11px] font-bold px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer shadow-xs"
                                  >
                                    <CheckCircle2 size={13} /> Approve
                                  </button>
                                  <button
                                    onClick={() => decide(r.id || r._id, 'Rejected')}
                                    disabled={busyId === (r.id || r._id) || (r.approval?.required?.includes('brand') && r.approval?.brand?.status !== 'Approved')}
                                    className="inline-flex items-center gap-1 bg-white hover:bg-slate-50 disabled:opacity-60 text-rose-600 text-[11px] font-bold px-2.5 py-1.5 rounded-lg border border-slate-200 transition-colors cursor-pointer"
                                  >
                                    <X size={13} /> Reject
                                  </button>
                                </>
                              ) : r.status === 'Approved' && r.fulfillmentType === 'in_stock' ? (
                                <button
                                  onClick={() => decide(r.id || r._id, 'Ready to Hand Over')}
                                  disabled={busyId === (r.id || r._id) || (r.approval?.required?.includes('brand') && r.approval?.brand?.status !== 'Approved')}
                                  className="inline-flex items-center gap-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-[11px] font-bold px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer shadow-xs"
                                >
                                  <Package size={13} /> Mark Ready
                                </button>
                              ) : r.status === 'Ready to Hand Over' ? (
                                <button
                                  onClick={() => decide(r.id || r._id, 'Handed Over')}
                                  disabled={busyId === (r.id || r._id) || (r.approval?.required?.includes('brand') && r.approval?.brand?.status !== 'Approved')}
                                  className="inline-flex items-center gap-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-[11px] font-bold px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer shadow-xs"
                                >
                                  <CheckCircle2 size={13} /> Hand Over
                                </button>
                              ) : r.status === 'Handed Over' ? (
                                <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md inline-flex items-center gap-1">
                                  <CheckCircle2 size={11} /> Revisit Rescheduled
                                </span>
                              ) : r.status === 'Approved' ? (
                                <button
                                  onClick={() => decide(r.id || r._id, 'Dispatched')}
                                  disabled={busyId === (r.id || r._id) || (r.approval?.required?.includes('brand') && r.approval?.brand?.status !== 'Approved')}
                                  className="inline-flex items-center gap-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-[11px] font-bold px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer shadow-xs"
                                >
                                  <Truck size={13} /> Dispatch
                                </button>
                              ) : r.status === 'Dispatched' ? (
                                <button
                                  onClick={() => decide(r.id || r._id, 'Delivered')}
                                  disabled={busyId === (r.id || r._id) || (r.approval?.required?.includes('brand') && r.approval?.brand?.status !== 'Approved')}
                                  className="inline-flex items-center gap-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-[11px] font-bold px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer shadow-xs"
                                >
                                  <CheckCircle2 size={13} /> Deliver
                                </button>
                              ) : r.status === 'Delivered' ? (
                                <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md inline-flex items-center gap-1">
                                  <CheckCircle2 size={11} /> Revisit Rescheduled
                                </span>
                              ) : r.status === 'Rejected' &&
                                r.customerApprovalStatus === 'Rejected' ? (
                                // Only a CUSTOMER rejection cancels the job outright
                                // (see booking.service.js's respondToPartRequest) —
                                // an admin's own Reject just closes this one request
                                // and leaves the job where it was.
                                <span
                                  className="text-[10px] text-rose-700 font-bold bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-md inline-flex items-center gap-1"
                                  title="The customer declined this part's cost — the job was cancelled outright.">
                                  <X size={11} /> {r.warrantyClaim ? 'Rejected — revise part request' : 'Rejected — Service Cancelled'}
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-400 font-semibold inline-flex items-center gap-1">
                                  <Clock size={11} /> Closed ({r.status})
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {meta.totalPages > 1 && (
              <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100 bg-slate-50/60 text-xs text-slate-600">
                <span>
                  Page <strong>{page}</strong> of <strong>{meta.totalPages}</strong> · {meta.total} requests
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1 || loading}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= meta.totalPages || loading}
                    onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Revisit Date & Time Slot Picker Modal for Handed Over / Delivered */}
      {handoverModal && (
        <div className="fixed inset-0 z-[60] bg-slate-900/50 flex items-center justify-center p-4" onClick={() => setHandoverModal(null)}>
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-sm p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">Confirm {handoverModal.status} &amp; Revisit</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">Choose the customer revisit date &amp; time slot.</p>
              </div>
              <button type="button" onClick={() => setHandoverModal(null)} className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <label className="block">
                <span className="font-bold text-slate-700">Revisit Date</span>
                <input
                  type="date"
                  value={revisitDate}
                  onChange={(e) => setRevisitDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="font-bold text-slate-700">Time Slot</span>
                <select
                  value={revisitSlot}
                  onChange={(e) => setRevisitSlot(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                >
                  {TIME_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>{slot}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="font-bold text-slate-700">Notes (optional)</span>
                <input
                  type="text"
                  value={revisitNotes}
                  onChange={(e) => setRevisitNotes(e.target.value)}
                  placeholder="Courier / handover details..."
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </label>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button type="button" onClick={() => setHandoverModal(null)} className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === handoverModal.id}
                onClick={() => decide(handoverModal.id, handoverModal.status, {
                  scheduledDate: revisitDate || undefined,
                  timeSlot: revisitSlot || undefined,
                  notes: revisitNotes.trim() || undefined,
                })}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
              >
                {busyId === handoverModal.id ? 'Saving…' : `Confirm ${handoverModal.status}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Spare Part Details Modal */}
      {selectedRequest && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 animate-in fade-in duration-200 p-4 text-left">
          <div className="bg-white rounded-2xl border border-slate-100 shadow-2xl max-w-lg w-full p-6 space-y-5 animate-in zoom-in-95 duration-200 max-h-[85vh] flex flex-col">
            
            {/* Header */}
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-mono font-bold text-[#0D47A1] uppercase tracking-wider">
                  Request #{selectedRequest.humanId || selectedRequest.id?.slice(-6)}
                </span>
                <h3 className="font-extrabold text-base text-slate-900 flex items-center gap-2 mt-0.5">
                  <Package size={18} className="text-[#0D47A1]" /> {selectedRequest.partName}
                </h3>
              </div>
              <button 
                onClick={() => setSelectedRequest(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body Content */}
            <div className="flex-1 overflow-y-auto space-y-4 pr-1 text-xs">
              
              {/* Part Specifications Grid */}
              <div className="bg-slate-50/80 p-4 rounded-xl border border-slate-200/80 space-y-3">
                <h4 className="text-[11px] font-black text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Wrench size={13} className="text-[#0D47A1]" /> Spare Part Technical Details
                </h4>

                <div className="grid grid-cols-2 gap-3 text-xs font-semibold">
                  <div className="bg-white p-2.5 rounded-lg border border-slate-100 shadow-2xs">
                    <span className="text-[10px] text-slate-400 block font-bold uppercase">Part Name</span>
                    <span className="text-slate-900 font-bold">{selectedRequest.partName}</span>
                  </div>

                  <div className="bg-white p-2.5 rounded-lg border border-slate-100 shadow-2xs">
                    <span className="text-[10px] text-slate-400 block font-bold uppercase">SKU / Code</span>
                    <span className="text-slate-900 font-mono font-bold">{selectedRequest.sku || 'N/A'}</span>
                  </div>

                  <div className="bg-white p-2.5 rounded-lg border border-slate-100 shadow-2xs">
                    <span className="text-[10px] text-slate-400 block font-bold uppercase">Quantity Requested</span>
                    <span className="text-[#0D47A1] font-black">{selectedRequest.qty} Unit(s)</span>
                  </div>

                  <div className="bg-white p-2.5 rounded-lg border border-slate-100 shadow-2xs">
                    <span className="text-[10px] text-slate-400 block font-bold uppercase">Unit Price</span>
                    <span className="text-emerald-600 font-black">
                      {selectedRequest.price ? `₹${selectedRequest.price}` : 'Quote Pending'}
                    </span>
                  </div>
                </div>

                {selectedRequest.price && selectedRequest.qty && (
                  <div className="flex justify-between items-center bg-blue-50 p-2.5 rounded-lg border border-blue-100 text-xs font-bold text-[#0D47A1]">
                    <span>Total Estimated Cost:</span>
                    <span>₹{Number(selectedRequest.price) * Number(selectedRequest.qty)}</span>
                  </div>
                )}
              </div>

              {/* Source & Status Info */}
              <div className="grid grid-cols-2 gap-3 font-semibold">
                <div className="p-3 bg-white rounded-xl border border-slate-200/80 shadow-2xs">
                  <span className="text-[10px] text-slate-400 block font-bold uppercase">Fulfillment Source</span>
                  <span className="text-slate-800 font-bold flex items-center gap-1 mt-0.5">
                    <Building size={13} className="text-slate-500" />
                    {selectedRequest.orderSource || 'NCC Warehouse'}
                  </span>
                  <span className="block text-[9px] text-slate-400 font-bold uppercase tracking-wide mt-1">
                    {selectedRequest.fulfillmentType === 'in_stock' ? 'Already in stock — hand over only' : 'Needs procurement — ship & deliver'}
                  </span>
                </div>

                <div className="p-3 bg-white rounded-xl border border-slate-200/80 shadow-2xs">
                  <span className="text-[10px] text-slate-400 block font-bold uppercase">Current Status</span>
                  <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-black uppercase mt-0.5 border ${STATUS_STYLES[selectedRequest.status]}`}>
                    {selectedRequest.status}
                  </span>
                  {selectedRequest.status === 'Pending' && (
                    <span className={`block text-[10px] font-bold mt-1.5 ${selectedRequest.customerApprovalStatus === 'Approved' ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {selectedRequest.customerApprovalStatus === 'Approved'
                        ? '✓ Customer approved this cost'
                        : selectedRequest.customerApprovalStatus === 'Rejected'
                          ? '✕ Customer declined this cost'
                          : 'Awaiting customer approval'}
                    </span>
                  )}
                </div>
              </div>

              {/* Job & Service Request Info */}
              <div className="p-4 bg-white rounded-xl border border-slate-200/80 space-y-2">
                <h4 className="text-[11px] font-black text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <FileText size={13} className="text-[#0D47A1]" /> Associated Job & Customer Service Request
                </h4>

                {selectedRequest.job?.serviceRequest ? (
                  <div className="space-y-1.5 text-xs text-slate-700 font-semibold bg-slate-50 p-3 rounded-lg border border-slate-100">
                    <div className="flex justify-between">
                      <span className="text-slate-500 font-medium">Service Ticket:</span>
                      <span className="font-bold text-[#0D47A1]">{selectedRequest.job.serviceRequest.humanId}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 font-medium">Appliance Category:</span>
                      <span>{selectedRequest.job.serviceRequest.category}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 font-medium">Brand:</span>
                      <span>{selectedRequest.job.serviceRequest.brand?.name || 'D2C Direct'}</span>
                    </div>
                  </div>
                ) : (
                  <p className="text-slate-500 italic text-xs">Direct serviceProvider warehouse restock (no specific job ticket).</p>
                )}
              </div>

              {/* ServiceProvider Info */}
              <div className="p-4 bg-white rounded-xl border border-slate-200/80 space-y-2">
                <h4 className="text-[11px] font-black text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <User size={13} className="text-[#0D47A1]" /> Requesting Service Provider
                </h4>

                <div className="flex items-center justify-between text-xs font-semibold bg-slate-50 p-3 rounded-lg border border-slate-100">
                  <span className="font-bold text-slate-900">{selectedRequest.serviceProvider?.name || '—'}</span>
                  {selectedRequest.serviceProvider?.phone && (
                    <span className="text-slate-600 flex items-center gap-1">
                      <Phone size={12} className="text-slate-400" /> {selectedRequest.serviceProvider.phone}
                    </span>
                  )}
                </div>
              </div>

            </div>

            {/* Modal Actions Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <button 
                onClick={() => setSelectedRequest(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                Close
              </button>

              <div className="flex gap-2">
                {selectedRequest.status === 'Pending' && (
                  <>
                    <button
                      onClick={() => decide(selectedRequest.id || selectedRequest._id, 'Approved')}
                      disabled={busyId === (selectedRequest.id || selectedRequest._id) || selectedRequest.customerApprovalStatus !== 'Approved' || (selectedRequest.approval?.required?.includes('brand') && selectedRequest.approval?.brand?.status !== 'Approved')}
                      title={selectedRequest.customerApprovalStatus !== 'Approved' ? "The customer hasn't approved this cost yet" : undefined}
                      className="px-3.5 py-2 bg-[#0D47A1] hover:bg-blue-800 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Approve Request
                    </button>
                    <button
                      onClick={() => decide(selectedRequest.id || selectedRequest._id, 'Rejected')}
                      disabled={busyId === (selectedRequest.id || selectedRequest._id) || (selectedRequest.approval?.required?.includes('brand') && selectedRequest.approval?.brand?.status !== 'Approved')}
                      className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs"
                    >
                      Reject
                    </button>
                  </>
                )}

                {selectedRequest.status === 'Approved' && selectedRequest.fulfillmentType === 'in_stock' && (
                  <button
                    onClick={() => decide(selectedRequest.id || selectedRequest._id, 'Ready to Hand Over')}
                    disabled={busyId === (selectedRequest.id || selectedRequest._id) || (selectedRequest.approval?.required?.includes('brand') && selectedRequest.approval?.brand?.status !== 'Approved')}
                    className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs"
                  >
                    Mark Ready to Hand Over
                  </button>
                )}

                {selectedRequest.status === 'Ready to Hand Over' && (
                  <button
                    onClick={() => decide(selectedRequest.id || selectedRequest._id, 'Handed Over')}
                    disabled={busyId === (selectedRequest.id || selectedRequest._id) || (selectedRequest.approval?.required?.includes('brand') && selectedRequest.approval?.brand?.status !== 'Approved')}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs"
                  >
                    Mark Handed Over
                  </button>
                )}

                {selectedRequest.status === 'Approved' && selectedRequest.fulfillmentType !== 'in_stock' && (
                  <button
                    onClick={() => decide(selectedRequest.id || selectedRequest._id, 'Dispatched')}
                    disabled={busyId === (selectedRequest.id || selectedRequest._id) || (selectedRequest.approval?.required?.includes('brand') && selectedRequest.approval?.brand?.status !== 'Approved')}
                    className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs"
                  >
                    Mark Dispatched
                  </button>
                )}

                {selectedRequest.status === 'Dispatched' && (
                  <button
                    onClick={() => decide(selectedRequest.id || selectedRequest._id, 'Delivered')}
                    disabled={busyId === (selectedRequest.id || selectedRequest._id) || (selectedRequest.approval?.required?.includes('brand') && selectedRequest.approval?.brand?.status !== 'Approved')}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs"
                  >
                    Mark Delivered
                  </button>
                )}
              </div>
            </div>

          </div>
        </div>
      )}
    </div>
  );
};

export default PartRequests;

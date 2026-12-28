import { useState } from 'react';
import { ClipboardList, PlusCircle, ShieldCheck, X } from 'lucide-react';
import { useTech } from '../../context/ServiceProviderContext';
import { LoadingSection, SkeletonList } from '../common/Skeleton';

const FocClaimsTab = () => {
  const { claims, raiseClaim, claimsLoading } = useTech();

  const [claimFilter, setClaimFilter] = useState('Pending'); // 'Pending' | 'Approved' | 'Rejected'
  const [selectedPendingClaim, setSelectedPendingClaim] = useState(null);
  const [showClaimModal, setShowClaimModal] = useState(false);
  const [newClaim, setNewClaim] = useState({ brand: 'LG Partner Warranty', item: '', amount: '' });
  const [actionError, setActionError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const filteredClaims = claims.filter((claim) => {
    if (claimFilter === 'Pending' && claim.status !== 'Pending Approval' && claim.status !== 'Pending') return false;
    if (claimFilter === 'Approved' && claim.status !== 'Approved') return false;
    if (claimFilter === 'Rejected' && claim.status !== 'Rejected') return false;
    return true;
  });

  const handleCreateClaim = async (e) => {
    e.preventDefault();
    if (!newClaim.item || !newClaim.amount) {
      setActionError('Please fill all fields.');
      return;
    }

    setActionError('');
    setSubmitting(true);
    const result = await raiseClaim(newClaim);
    setSubmitting(false);

    if (!result?.ok) {
      setActionError(result?.error || 'Could not raise the claim.');
      return;
    }
    setNewClaim({ brand: 'LG Partner Warranty', item: '', amount: '' });
    setShowClaimModal(false);
  };

  return (
    <div className="flex flex-col gap-3.5">
      {/* Claim Filters: Pending / Approved / Rejected */}
      <div className="flex bg-slate-200/60 p-1.5 rounded-2xl gap-1.5">
        {['Pending', 'Approved', 'Rejected'].map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => setClaimFilter(status)}
            className={`flex-1 text-center py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
              claimFilter === status
                ? 'bg-white text-[#052355] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {status}
          </button>
        ))}
      </div>

      {/* Claims List */}
      <div className="flex flex-col gap-2.5">
        {claimsLoading ? (
          <LoadingSection loading label="claims" skeleton={<SkeletonList rows={3} />} />
        ) : filteredClaims.length > 0 ? (
          filteredClaims.map((claim) => {
            const isPending = claim.status === 'Pending Approval' || claim.status === 'Pending';
            return (
              <div
                key={claim.id}
                onClick={() => {
                  if (isPending) setSelectedPendingClaim(claim);
                }}
                className={`bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs flex justify-between items-start hover:shadow-sm transition-all ${
                  isPending ? 'cursor-pointer hover:border-blue-200' : ''
                }`}
              >
                <div className="flex-1 min-w-0 text-left pr-2">
                  <span className="text-[9.5px] font-extrabold text-[#0D47A1] bg-blue-50 border border-blue-150 px-2 py-0.5 rounded-md uppercase tracking-wider mb-1.5 inline-block truncate max-w-full">
                    {claim.brand}
                  </span>
                  <h4 className="text-xs sm:text-sm font-extrabold text-[#052355] truncate">
                    {claim.item}
                  </h4>
                  <p className="text-[10px] text-slate-500 font-semibold mt-1">
                    Claim #{claim.claimId} • Date: {claim.date}
                  </p>
                </div>

                <div className="flex flex-col items-end justify-between shrink-0 gap-2">
                  <span className="text-sm sm:text-base font-black text-[#052355]">₹{claim.amount}</span>
                  <span
                    className={`text-[9.5px] font-black px-2.5 py-0.5 rounded-full uppercase border ${
                      isPending
                        ? 'border-amber-300 text-amber-800 bg-amber-50'
                        : claim.status === 'Approved'
                          ? 'border-emerald-300 text-emerald-800 bg-emerald-50'
                          : 'border-red-300 text-red-800 bg-red-50'
                    }`}
                  >
                    {isPending ? 'PENDING' : claim.status}
                  </span>
                </div>
              </div>
            );
          })
        ) : (
          <div className="text-center py-12 bg-white rounded-3xl border border-dashed border-slate-200 p-6 text-slate-500 flex flex-col items-center gap-2">
            <ShieldCheck className="h-10 w-10 text-slate-300 stroke-[1.5]" />
            <p className="text-sm font-bold text-slate-700">No {claimFilter.toLowerCase()} claims found</p>
            <p className="text-xs text-slate-400">Claims submitted to brands will be tracked here.</p>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => {
          setActionError('');
          setShowClaimModal(true);
        }}
        className="w-full bg-[#052355] hover:bg-[#0D47A1] text-white font-extrabold py-4 rounded-2xl text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shadow-md mt-1 cursor-pointer active:scale-[0.99]"
      >
        <PlusCircle className="h-4.5 w-4.5" />
        <span>Raise New FOC Claim</span>
      </button>

      {/* Pending Claim Detail Modal */}
      {selectedPendingClaim && (
        <div className="fixed inset-0 bg-[#052355]/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl p-5 shadow-2xl relative border border-slate-200 flex flex-col gap-4 text-left">
            <button
              type="button"
              onClick={() => setSelectedPendingClaim(null)}
              className="p-1.5 bg-slate-100 rounded-full hover:bg-slate-200 transition-colors absolute top-4 right-4 text-slate-500 cursor-pointer"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex justify-between items-center pr-8">
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Pending Part Tracking</span>
              <span className="bg-amber-50 text-amber-800 text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border border-amber-200 uppercase tracking-wider">
                Pending Approval
              </span>
            </div>

            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 bg-indigo-50 border border-indigo-100 rounded-2xl flex items-center justify-center text-indigo-600 shrink-0">
                <ClipboardList className="w-6 h-6" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-extrabold text-[#052355] truncate">{selectedPendingClaim.item}</h3>
                <p className="text-[11px] text-slate-500 font-semibold mt-0.5">Claim #{selectedPendingClaim.claimId}</p>
                <p className="text-[11px] text-[#0D47A1] font-bold mt-0.5">Brand: {selectedPendingClaim.brand}</p>
              </div>
            </div>

            <div className="h-px bg-slate-100" />

            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-slate-500 font-medium">Requested On</span>
                <span className="text-slate-800 font-bold">
                  {selectedPendingClaim.date === 'Just now' ? 'Today' : selectedPendingClaim.date}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500 font-medium">Estimated Arrival</span>
                <span className="text-emerald-700 font-bold">24-48 Hours</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500 font-medium">Claim Amount</span>
                <span className="text-lg font-black text-[#052355]">₹{selectedPendingClaim.amount}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSelectedPendingClaim(null)}
              className="w-full py-3 bg-[#052355] hover:bg-[#0a2c66] text-white font-extrabold text-xs rounded-2xl cursor-pointer transition-all shadow-sm"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Raise New FOC Claim Modal */}
      {showClaimModal && (
        <div className="fixed inset-0 bg-[#052355]/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl p-5 shadow-2xl relative border border-slate-200 flex flex-col gap-4 text-left">
            <button
              type="button"
              onClick={() => setShowClaimModal(false)}
              className="p-1.5 bg-slate-100 rounded-full hover:bg-slate-200 transition-colors absolute top-4 right-4 text-slate-500 cursor-pointer"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>

            <div>
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Warranty Claim</span>
              <h3 className="text-base font-black text-[#052355] mt-0.5">Raise New FOC Claim</h3>
            </div>

            <form onSubmit={handleCreateClaim} className="flex flex-col gap-3.5">
              {actionError && (
                <p className="text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                  {actionError}
                </p>
              )}
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-bold text-slate-600">Brand Partner</label>
                <select
                  value={newClaim.brand}
                  onChange={(e) => setNewClaim({ ...newClaim, brand: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-semibold text-[#052355] focus:outline-none focus:border-[#0D47A1]"
                >
                  <option>LG Partner Warranty</option>
                  <option>Samsung Warranty</option>
                  <option>Voltas Warranty</option>
                  <option>NCC EW Claim</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-bold text-slate-600">Spare Item Name</label>
                <input
                  type="text"
                  value={newClaim.item}
                  onChange={(e) => setNewClaim({ ...newClaim, item: e.target.value })}
                  placeholder="e.g. Compressor Coil, Washing Machine Motor"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-semibold text-[#052355] focus:outline-none focus:border-[#0D47A1]"
                  required
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-bold text-slate-600">Claim Amount (₹)</label>
                <input
                  type="number"
                  value={newClaim.amount}
                  onChange={(e) => setNewClaim({ ...newClaim, amount: e.target.value })}
                  placeholder="e.g. 1850"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-semibold text-[#052355] focus:outline-none focus:border-[#0D47A1]"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full bg-[#052355] hover:bg-[#0a2c66] disabled:opacity-60 text-white font-extrabold py-3.5 rounded-2xl text-xs transition-all shadow-md mt-2 cursor-pointer"
              >
                {submitting ? 'Submitting…' : 'Submit FOC Claim'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default FocClaimsTab;

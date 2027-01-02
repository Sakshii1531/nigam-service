import { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { 
  Bell, ArrowLeft, Shield, TrendingUp, ChevronDown, Check, Clock, 
  Zap, FileText, Building2, ChevronRight,
  AlertCircle, ArrowUpRight
} from 'lucide-react';
import ServiceProviderBottomNav from '../../components/ServiceProviderBottomNav';
import B2b2cPayoutPanel from '../../components/service-provider/B2b2cPayoutPanel';
import { useTech } from '../../context/ServiceProviderContext';
import { useNotifications } from '../../context/NotificationContext';
import { apiRequest } from '../../lib/apiClient';
import { LoadingSection, Skeleton, SkeletonList, InlineValue } from '../../components/common/Skeleton';

const EarningsPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { earningsTally, earningsLoading, appSettings } = useTech();
  const { unreadCount: unreadNotificationsCount } = useNotifications();

  const [stats, setStats] = useState(null);
  const [payouts, setPayouts] = useState([]);
  const [trendDays, setTrendDays] = useState(7);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [loadingPayouts, setLoadingPayouts] = useState(false);
  
  // Real Payout Method & Admin Withdrawal Rules
  const [primaryAccount, setPrimaryAccount] = useState(null);
  const [payoutConfig, setPayoutConfig] = useState({ minWithdrawalAmount: 2000, quickPayoutEnabled: false, quickPayoutFeePercent: 2 });

  // Available Balance state initialized from real earnings tally
  const [withdrawableBalance, setWithdrawableBalance] = useState(earningsTally?.available ?? 0);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [withdrawStep, setWithdrawStep] = useState('confirm'); // 'confirm', 'success'
  const [withdrawSubmitting, setWithdrawSubmitting] = useState(false);
  const [withdrawError, setWithdrawError] = useState('');
  const [useDifferentAccount, setUseDifferentAccount] = useState(false);
  const [editAccType, setEditAccType] = useState('bank');
  const [editHolderName, setEditHolderName] = useState('');
  const [editBankName, setEditBankName] = useState('');
  const [editAccountNo, setEditAccountNo] = useState('');
  const [editIfsc, setEditIfsc] = useState('');
  const [editUpiId, setEditUpiId] = useState('');
  const [saveAsDefault, setSaveAsDefault] = useState(true);
  const [detailsConfirmed, setDetailsConfirmed] = useState(false);

  // Keep withdrawableBalance in sync with earningsTally
  useEffect(() => {
    if (earningsTally?.available !== undefined) {
      setWithdrawableBalance(earningsTally.available);
    }
  }, [earningsTally?.available]);

  // Load Primary Payout Account + Admin Withdrawal Rules
  const loadPayoutConfig = useCallback(() => {
    apiRequest('/service-provider/earnings/payout-config', { auth: true })
      .then((cfg) => {
        if (!cfg) return;
        setPayoutConfig({
          minWithdrawalAmount: Number(cfg.minWithdrawalAmount ?? 2000),
          quickPayoutEnabled: Boolean(cfg.quickPayoutEnabled),
          quickPayoutFeePercent: Number(cfg.quickPayoutFeePercent ?? 2),
        });
        setPrimaryAccount(cfg.primaryAccount || null);
      })
      .catch((err) => console.warn('[earnings] Could not load payout config:', err.message));
  }, []);

  useEffect(() => {
    loadPayoutConfig();
  }, [loadPayoutConfig]);

  // Load Analytics
  const loadAnalytics = useCallback(() => {
    setLoadingAnalytics(true);
    apiRequest(`/service-provider/earnings/analytics?days=${trendDays}`, { auth: true })
      .then((res) => setStats(res))
      .catch((err) => console.warn('[earnings] Could not load analytics:', err.message))
      .finally(() => setLoadingAnalytics(false));
  }, [trendDays]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  // Load Payouts List
  const loadPayouts = useCallback(() => {
    setLoadingPayouts(true);
    apiRequest('/service-provider/earnings/payouts?limit=20', { auth: true })
      .then((res) => setPayouts(res || []))
      .catch((err) => console.warn('[earnings] Could not load payouts:', err.message))
      .finally(() => setLoadingPayouts(false));
  }, []);

  useEffect(() => {
    loadPayouts();
  }, [loadPayouts]);

  // Read ?tab=quick or ?tab=invoice from URL (default to 'invoice' when Quick is disabled).
  const searchParams = new URLSearchParams(location.search);
  const initialTab = searchParams.get('tab') === 'quick' && payoutConfig.quickPayoutEnabled ? 'quick' : 'invoice';
  const [activeTab, setActiveTab] = useState(initialTab);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('tab') === 'quick' && payoutConfig.quickPayoutEnabled) {
      setActiveTab('quick');
    } else if (!payoutConfig.quickPayoutEnabled) {
      setActiveTab('invoice');
    }
  }, [location.search, payoutConfig.quickPayoutEnabled]);

  // Filtered Payouts (when Quick is disabled, show all Bank/UPI withdrawals together so legacy rows stay visible)
  const visiblePayouts = payouts
    .filter((p) => {
      const t = (p.payoutType || 'Invoice').toLowerCase();
      if (t === 'visit') return false;
      if (!payoutConfig.quickPayoutEnabled) return true;
      return t === activeTab;
    })
    .map((p) => ({
      id: p.id || p._id,
      job: p.status === 'Settled' && p.transactionId
        ? `Paid · Ref ${p.transactionId}`
        : p.status === 'Rejected'
          ? `Rejected${p.rejectedReason ? ` · ${p.rejectedReason}` : ''}`
          : `Withdrawal${p.creditedTo ? ` → ${p.creditedTo}` : ''}`,
      date: p.createdAt ? new Date(p.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—',
      amount: `${p.status === 'Rejected' ? 'Refunded ' : ''}₹${(p.netAmount || p.baseAmount || 0).toLocaleString('en-IN')}`,
      status: (p.status || 'Pending').toUpperCase(),
      subText: p.status === 'Pending'
        ? 'Under NCC Finance review'
        : p.status === 'Rejected'
          ? 'Returned to your wallet balance'
          : (p.payoutType === 'Quick' ? 'Legacy Quick payout' : 'Bank / UPI transfer'),
    }));

  const openWithdrawModal = () => {
    setWithdrawError('');
    setWithdrawStep('confirm');
    setWithdrawAmount(String(withdrawableBalance > 0 ? withdrawableBalance : ''));
    setDetailsConfirmed(false);
    setUseDifferentAccount(!primaryAccount);
    setEditAccType(primaryAccount?.type || 'bank');
    setEditHolderName(primaryAccount?.holderName || '');
    setEditBankName(primaryAccount?.name || '');
    setEditAccountNo('');
    setEditIfsc(primaryAccount?.ifsc || '');
    setEditUpiId(primaryAccount?.upiId || '');
    setShowWithdrawModal(true);
  };

  const handleWithdraw = async () => {
    const amt = Number(withdrawAmount);
    const minAmt = Number(payoutConfig.minWithdrawalAmount || 0);
    if (!Number.isFinite(amt) || amt <= 0) {
      setWithdrawError('Enter a valid withdrawal amount.');
      return;
    }
    if (minAmt > 0 && amt < minAmt) {
      setWithdrawError(`Minimum withdrawal amount is ₹${minAmt.toLocaleString('en-IN')}.`);
      return;
    }
    if (amt > withdrawableBalance) {
      setWithdrawError(`Insufficient balance. You can withdraw up to ₹${withdrawableBalance.toLocaleString('en-IN')}.`);
      return;
    }
    if (!useDifferentAccount && !detailsConfirmed) {
      setWithdrawError('Please confirm your payout account details before submitting.');
      return;
    }

    const body = {
      amount: amt,
      payoutType: 'Invoice',
      idempotencyKey: `wd_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
    };
    if (useDifferentAccount) {
      body.accountOverride = {
        type: editAccType,
        holderName: editHolderName.trim(),
        bankName: editBankName.trim(),
        accountNo: editAccountNo.trim(),
        ifsc: editIfsc.trim().toUpperCase(),
        upiId: editUpiId.trim(),
        saveAsDefault,
      };
    }

    setWithdrawSubmitting(true);
    setWithdrawError('');
    try {
      await apiRequest('/service-provider/earnings/payouts', {
        method: 'POST',
        auth: true,
        silentError: true,
        body,
      });
      setWithdrawStep('success');
      setWithdrawableBalance((prev) => Math.max(0, Math.round((prev - amt) * 100) / 100));
      loadPayouts();
      loadPayoutConfig();
    } catch (err) {
      setWithdrawError(err.message || 'Withdrawal request failed. Please try again.');
    } finally {
      setWithdrawSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col pb-20 lg:pb-8 relative font-sans">

      {/* Withdraw Modal */}
      {showWithdrawModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl border border-slate-100 flex flex-col gap-4 animate-in fade-in zoom-in-95 duration-200 my-auto">
            {withdrawStep === 'confirm' ? (
              <>
                <div className="w-12 h-12 bg-blue-50 border border-blue-100 rounded-2xl flex items-center justify-center text-[#0D47A1] mx-auto shadow-2xs">
                  <TrendingUp className="h-6 w-6" />
                </div>
                <div className="text-center">
                  <h3 className="text-base font-black text-[#052355]">Request Wallet Withdrawal</h3>
                  <p className="text-xs text-slate-500 mt-1">
                    0% processing fee · Reviewed &amp; transferred by NCC Finance
                    {payoutConfig.minWithdrawalAmount > 0 ? ` · Min ₹${payoutConfig.minWithdrawalAmount.toLocaleString('en-IN')}` : ''}
                  </p>
                </div>

                {withdrawError && (
                  <div className="bg-red-50 border border-red-200 rounded-xl p-3 flex items-center gap-2 text-red-600 text-xs font-semibold">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{withdrawError}</span>
                  </div>
                )}

                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="text-[11px] font-bold uppercase text-slate-500">Amount to Withdraw (₹)</label>
                    <button type="button" onClick={() => setWithdrawAmount(String(withdrawableBalance))} className="text-[11px] font-bold text-[#0D47A1] hover:underline cursor-pointer">
                      Use Max (₹{withdrawableBalance.toLocaleString('en-IN')})
                    </button>
                  </div>
                  <input
                    type="number"
                    min={payoutConfig.minWithdrawalAmount || 1}
                    max={withdrawableBalance}
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    placeholder={`Min ₹${payoutConfig.minWithdrawalAmount || 1}`}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-black text-[#052355] focus:outline-none focus:border-[#0D47A1]"
                  />
                </div>

                {/* Confirm / Edit Bank or UPI Details */}
                <div className="bg-slate-50 rounded-2xl p-3.5 border border-slate-200/80 text-left text-xs space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-black text-[#052355] uppercase text-[10px] tracking-wider">Payout Account</span>
                    {primaryAccount && (
                      <button
                        type="button"
                        onClick={() => { setUseDifferentAccount((v) => !v); setDetailsConfirmed(false); setWithdrawError(''); }}
                        className="text-[11px] font-bold text-[#0D47A1] hover:underline cursor-pointer"
                      >
                        {useDifferentAccount ? 'Use Saved Account' : 'Edit / Use Different'}
                      </button>
                    )}
                  </div>

                  {!useDifferentAccount && primaryAccount ? (
                    <>
                      <div className="space-y-1 text-slate-700">
                        <p><strong>Type:</strong> {primaryAccount.type === 'upi' ? 'UPI' : 'Bank Account'}</p>
                        {primaryAccount.holderName && <p><strong>Holder:</strong> {primaryAccount.holderName}</p>}
                        <p><strong>Account / UPI:</strong> <span className="font-semibold">{primaryAccount.detail || primaryAccount.upiId || primaryAccount.name}</span></p>
                        {primaryAccount.ifsc && <p><strong>IFSC:</strong> <span className="font-mono">{primaryAccount.ifsc}</span></p>}
                      </div>
                      <label className="flex items-start gap-2 pt-1.5 border-t border-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={detailsConfirmed}
                          onChange={(e) => setDetailsConfirmed(e.target.checked)}
                          className="mt-0.5 h-3.5 w-3.5 accent-[#0D47A1]"
                        />
                        <span className="text-[11px] font-semibold text-slate-700">I confirm these bank / UPI details are correct.</span>
                      </label>
                    </>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setEditAccType('bank')} className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${editAccType === 'bank' ? 'bg-[#0D47A1] text-white border-[#0D47A1]' : 'bg-white text-slate-600 border-slate-200'}`}>Bank Account</button>
                        <button type="button" onClick={() => setEditAccType('upi')} className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${editAccType === 'upi' ? 'bg-[#0D47A1] text-white border-[#0D47A1]' : 'bg-white text-slate-600 border-slate-200'}`}>UPI ID</button>
                      </div>
                      {editAccType === 'upi' ? (
                        <>
                          <input type="text" value={editHolderName} onChange={(e) => setEditHolderName(e.target.value)} placeholder="Your Name (optional)" className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs" />
                          <input type="text" value={editUpiId} onChange={(e) => setEditUpiId(e.target.value)} placeholder="UPI ID * (e.g. name@okaxis)" className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs" />
                        </>
                      ) : (
                        <>
                          <input type="text" value={editHolderName} onChange={(e) => setEditHolderName(e.target.value)} placeholder="Account Holder Name *" className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs" />
                          <input type="text" value={editBankName} onChange={(e) => setEditBankName(e.target.value)} placeholder="Bank Name *" className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs" />
                          <input type="text" value={editAccountNo} onChange={(e) => setEditAccountNo(e.target.value.replace(/\D/g, ''))} placeholder="Account Number *" className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-mono" />
                          <input type="text" value={editIfsc} onChange={(e) => setEditIfsc(e.target.value.toUpperCase())} placeholder="IFSC Code * (e.g. SBIN0001234)" className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-mono" />
                        </>
                      )}
                      <label className="flex items-center gap-2 pt-1 cursor-pointer">
                        <input type="checkbox" checked={saveAsDefault} onChange={(e) => setSaveAsDefault(e.target.checked)} className="h-3.5 w-3.5 accent-[#0D47A1]" />
                        <span className="text-[11px] font-semibold text-slate-600">Save as my default payout account</span>
                      </label>
                    </div>
                  )}
                </div>

                <div className="flex justify-between items-center text-xs px-1">
                  <span className="text-slate-500 font-medium">Processing Fee</span>
                  <span className="text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md text-[10px]">₹0 (Free)</span>
                </div>

                <div className="flex gap-3 mt-1">
                  <button
                    onClick={() => { setShowWithdrawModal(false); setWithdrawError(''); }}
                    className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-3 rounded-xl text-xs transition-all cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleWithdraw}
                    disabled={withdrawSubmitting || withdrawableBalance <= 0}
                    className="flex-1 bg-[#0D47A1] hover:bg-[#0A3F91] disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-3 rounded-xl text-xs transition-all shadow-sm cursor-pointer"
                  >
                    {withdrawSubmitting ? 'Submitting...' : 'Submit Request'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="w-16 h-16 bg-emerald-50 rounded-2xl flex items-center justify-center text-emerald-600 mx-auto border border-emerald-200 shadow-2xs">
                  <Check className="h-8 w-8 stroke-[3]" />
                </div>
                <div className="text-center">
                  <h3 className="text-lg font-black text-[#052355]">Withdrawal Requested!</h3>
                  <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                    Your request is now <strong>Pending</strong> with NCC Finance. Once verified and transferred to your account, you&apos;ll see the UTR reference and get a notification.
                  </p>
                </div>
                <button
                  onClick={() => {
                    setShowWithdrawModal(false);
                    setWithdrawStep('confirm');
                  }}
                  className="w-full bg-[#0D47A1] hover:bg-[#0A3F91] text-white font-bold py-3.5 rounded-2xl text-xs transition-all shadow-md mt-2 cursor-pointer"
                >
                  Great, Got it
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Mobile Top Header */}
      <div className="bg-white border-b border-slate-100 p-4 flex items-center justify-between sticky top-0 z-10 lg:hidden">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(-1)} className="p-1 hover:bg-slate-50 rounded-full text-slate-700">
            <ArrowLeft className="h-6 w-6" />
          </button>
          <h1 className="text-lg font-black text-[#052355]">Earnings & Payouts</h1>
        </div>
        <button 
          onClick={() => navigate('/service-provider/notifications')}
          className="p-2 hover:bg-slate-50 rounded-full transition-colors relative"
        >
          <Bell className="h-5 w-5 text-slate-700" />
          {unreadNotificationsCount > 0 && (
            <span className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full"></span>
          )}
        </button>
      </div>

      {/* Desktop Page Top Header Bar (lg+ only) */}
      <div className="hidden lg:block max-w-screen-xl mx-auto w-full px-6 xl:px-8 pt-6 pb-2">
        <div className="flex items-center justify-between bg-white rounded-3xl p-5 border border-slate-200/80 shadow-2xs">
          <div className="flex items-center gap-3.5">
            <button
              onClick={() => navigate(-1)}
              className="p-2 bg-slate-100 hover:bg-slate-200 rounded-2xl text-[#052355] transition-colors cursor-pointer"
              title="Back"
            >
              <ArrowLeft className="h-5 w-5 stroke-[2.5]" />
            </button>
            <div>
              <h1 className="text-xl font-black text-[#052355] tracking-tight">Earnings & Payouts</h1>
              <p className="text-xs text-slate-500 font-medium mt-0.5">Track your weekly performance, available balance and settlements</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate('/service-provider/payout-settings')}
              className="flex items-center gap-2 px-4 py-2.5 bg-slate-100 hover:bg-slate-200/80 border border-slate-200 text-slate-700 text-xs font-bold rounded-2xl transition-all cursor-pointer shadow-2xs"
            >
              <Building2 className="h-4 w-4 text-[#0D47A1]" />
              <span>Payout Settings</span>
            </button>
            <button
              onClick={() => navigate('/service-provider/recent-earnings')}
              className="flex items-center gap-2 px-4 py-2.5 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[#0D47A1] text-xs font-bold rounded-2xl transition-all cursor-pointer shadow-2xs"
            >
              <FileText className="h-4 w-4 text-[#0D47A1]" />
              <span>Earnings History</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 p-3.5 lg:px-6 xl:px-8 flex flex-col lg:grid lg:grid-cols-12 lg:gap-6 gap-4 max-w-screen-xl mx-auto w-full">

        {/* LEFT COLUMN (Desktop 5 Columns): Available Balance & Key Summaries */}
        <div className="lg:col-span-5 flex flex-col gap-4">

          {/* Available Balance Card */}
          <div className="bg-linear-to-br from-[#052355] via-[#082E6E] to-[#0D47A1] text-white rounded-3xl p-5 sm:p-6 shadow-md border border-blue-900/40 flex flex-col gap-4 relative overflow-hidden text-left">
            <div className="absolute top-0 right-0 w-64 h-64 bg-white/5 rounded-full blur-2xl pointer-events-none"></div>

            <div className="flex justify-between items-center relative z-10">
              <span className="text-[11px] font-black text-blue-200 uppercase tracking-wider flex items-center gap-1.5">
                <Shield className="h-3.5 w-3.5 text-emerald-400" /> Withdrawable Balance
              </span>
              <div className="inline-flex items-center gap-1.5 bg-emerald-500/20 border border-emerald-400/30 px-2.5 py-0.5 rounded-full">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                <span className="text-[9.5px] font-bold text-emerald-200">Verified Funds</span>
              </div>
            </div>

            <div className="relative z-10">
              <p className="text-3xl sm:text-4xl font-black text-white leading-none">
                ₹{withdrawableBalance.toLocaleString('en-IN')}
              </p>
              <p className="text-[11px] text-blue-200/80 mt-2 flex items-center gap-1.5 font-medium">
                <Clock className="h-3.5 w-3.5 text-blue-300" />
                Platform payout cycle: <span className="capitalize">{String(appSettings?.payoutCycle || 'weekly').replace('-', ' ')}</span>
              </p>
            </div>

            {earningsTally?.cashInHand > 0 && (
              <div className="relative z-10 rounded-2xl bg-amber-400/15 border border-amber-300/40 px-3.5 py-2.5">
                <p className="text-[11px] font-bold text-amber-200">Customer cash you are holding</p>
                <p className="text-lg font-black text-white leading-tight">₹{Number(earningsTally.cashInHand).toLocaleString('en-IN')}</p>
                <p className="text-[10px] text-amber-100/80 mt-0.5">Hand this to Nigam Care — it is not part of your earnings.</p>
              </div>
            )}

            <div className="pt-2 flex flex-col gap-2.5 relative z-10">
              <button
                onClick={() => {
                  if (withdrawableBalance <= 0) {
                    alert('No funds currently available for withdrawal. Complete jobs to build your balance.');
                  } else if (payoutConfig.minWithdrawalAmount > 0 && withdrawableBalance < payoutConfig.minWithdrawalAmount) {
                    alert(`Minimum withdrawal amount is ₹${payoutConfig.minWithdrawalAmount.toLocaleString('en-IN')}. Current balance: ₹${withdrawableBalance.toLocaleString('en-IN')}.`);
                  } else {
                    openWithdrawModal();
                  }
                }}
                className="w-full bg-linear-to-r from-[#FFD400] to-[#FFCA00] text-[#051F42] hover:brightness-105 font-black py-3.5 rounded-2xl text-xs transition-all shadow-md cursor-pointer flex items-center justify-center gap-2 active:scale-98"
              >
                <span>Withdraw Funds</span>
                <ArrowUpRight className="h-4 w-4" />
              </button>
              {payoutConfig.minWithdrawalAmount > 0 && (
                <p className="text-[10.5px] text-blue-200/90 text-center font-medium">
                  Minimum withdrawal: ₹{payoutConfig.minWithdrawalAmount.toLocaleString('en-IN')} · 0% fee
                </p>
              )}

              <button 
                onClick={() => navigate('/service-provider/payout-settings')}
                className="w-full bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold py-2.5 rounded-2xl text-xs transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                <Building2 className="h-3.5 w-3.5 text-blue-200" />
                <span>
                  {primaryAccount 
                    ? `Linked: ${primaryAccount.name || 'Bank Account'}`
                    : 'Configure Payout Account'}
                </span>
              </button>
            </div>
          </div>

          {/* Today's Stats Card */}
          <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-2xs flex items-center justify-between">
            <div className="flex items-center gap-3.5">
              <div className="p-3 bg-emerald-50 border border-emerald-100 rounded-2xl text-emerald-600 shrink-0">
                <TrendingUp className="h-6 w-6" />
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Today's Earnings</span>
                <p className="text-2xl font-black text-[#052355] mt-0.5"><InlineValue value={earningsLoading ? null : earningsTally.today} className="h-6 w-24">₹{earningsTally.today.toLocaleString('en-IN')}</InlineValue></p>
                <p className="text-[10px] text-slate-500 font-semibold mt-0.5">
                  {earningsTally.completedToday || 0} completed job{earningsTally.completedToday === 1 ? '' : 's'} today
                </p>
              </div>
            </div>
            
            <button
              onClick={() => navigate('/service-provider/recent-earnings')}
              className="p-2 bg-slate-50 hover:bg-slate-100 rounded-xl text-slate-400 hover:text-[#0D47A1] transition-colors cursor-pointer"
              title="View detailed logs"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          {/* Tab Switcher & Breakdown */}
          <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-2xs flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-black text-[#052355] uppercase tracking-wider">Payout Categories</h3>
              <span className="text-[10px] font-bold text-slate-400">Total <InlineValue value={earningsLoading ? null : earningsTally.total} className="h-2.5 w-12">₹{earningsTally.total.toLocaleString('en-IN')}</InlineValue></span>
            </div>

            {/* Segmented Controls — hide QuickPayout while Quick is disabled */}
            {payoutConfig.quickPayoutEnabled && (
            <div className="bg-slate-100 p-1.5 rounded-2xl flex gap-1.5">
              <button
                onClick={() => setActiveTab('quick')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  activeTab === 'quick'
                    ? 'bg-white text-[#052355] shadow-xs'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Zap className={`h-3.5 w-3.5 text-amber-500 ${activeTab === 'quick' ? 'fill-amber-400' : ''}`} />
                <span>QuickPayout</span>
              </button>
              <button
                onClick={() => setActiveTab('invoice')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  activeTab === 'invoice'
                    ? 'bg-[#052355] text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>InvoicePayout</span>
              </button>
            </div>
            )}

            {/* Active Category Summary */}
            {activeTab === 'quick' ? (
              <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-4 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-900">D2C On-Demand Services</span>
                  <span className="text-[9px] font-black text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-md">Instant</span>
                </div>
                <p className="text-2xl font-black text-[#052355]"><InlineValue value={earningsLoading ? null : earningsTally.split.quick.amount} className="h-6 w-24">₹{earningsTally.split.quick.amount.toLocaleString('en-IN')}</InlineValue></p>
                <p className="text-[10.5px] text-amber-700 font-medium">
                  {earningsTally.split.quick.jobs} Job{earningsTally.split.quick.jobs === 1 ? '' : 's'} • Direct credited to available balance
                </p>
              </div>
            ) : (
              <div className="bg-blue-50/70 border border-blue-200/80 rounded-2xl p-4 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#052355]">AMC, Warranty &amp; Invoices</span>
                  <span className="text-[9px] font-black text-blue-800 bg-blue-100 border border-blue-300 px-2 py-0.5 rounded-md">Approval Cycle</span>
                </div>
                <p className="text-2xl font-black text-[#052355]"><InlineValue value={earningsLoading ? null : earningsTally.split.invoice.amount} className="h-6 w-24">₹{earningsTally.split.invoice.amount.toLocaleString('en-IN')}</InlineValue></p>
                <p className="text-[10.5px] text-slate-600 font-medium">
                  {earningsTally.split.invoice.jobs} Job{earningsTally.split.invoice.jobs === 1 ? '' : 's'} • Verified and credited per billing schedule
                </p>
              </div>
            )}
            {activeTab === 'invoice' && <B2b2cPayoutPanel />}
          </div>

        </div>

        {/* RIGHT COLUMN (Desktop 7 Columns): Analytics, Chart & Recent Payouts */}
        <div className="lg:col-span-7 flex flex-col gap-4">

          {/* Income Trends Chart Card */}
          <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-2xs flex flex-col gap-4">
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#0D47A1]" />
                <h3 className="text-xs font-black text-[#052355] uppercase tracking-wider">Income Trends</h3>
              </div>

              <div className="relative">
                <select
                  value={trendDays}
                  onChange={(e) => setTrendDays(Number(e.target.value))}
                  className="appearance-none bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-700 focus:outline-none pr-8 cursor-pointer hover:bg-slate-100"
                >
                  <option value={7}>Last 7 Days</option>
                  <option value={30}>Last 30 Days</option>
                </select>
                <div className="absolute inset-y-0 right-2 flex items-center pointer-events-none">
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                </div>
              </div>
            </div>
            
            {/* Chart Area */}
            <div className="pt-2">
              {loadingAnalytics ? (
                <LoadingSection
                  loading
                  label="earnings trend"
                  skeleton={
                    <div className="h-44 flex items-end gap-2 px-1">
                      {[40, 65, 30, 80, 55, 70, 45].map((h, i) => (
                        <Skeleton key={i} className="flex-1" style={{ height: `${h}%` }} rounded="rounded-t-lg" />
                      ))}
                    </div>
                  }
                />
              ) : (stats?.daily || []).length === 0 ? (
                <div className="h-44 flex flex-col items-center justify-center text-slate-400 text-xs font-medium gap-1 bg-slate-50/50 rounded-2xl border border-dashed border-slate-200">
                  <TrendingUp className="h-8 w-8 text-slate-300 stroke-[1.5]" />
                  <span>No recorded earnings for this timeframe</span>
                </div>
              ) : (
                <div className="flex justify-between items-end h-44 gap-2 sm:gap-3 px-2 pt-4 pb-1">
                  {(() => {
                    const daily = stats?.daily || [];
                    const max = Math.max(...daily.map((d) => d.amount || 0), 1);
                    return daily.map((d) => {
                      const heightPercent = Math.max(Math.round(((d.amount || 0) / max) * 100), 8);
                      const isZero = (d.amount || 0) === 0;
                      return (
                        <div key={d.date} className="flex-1 flex flex-col items-center gap-2 group relative">
                          {/* Tooltip on hover */}
                          <div className="opacity-0 group-hover:opacity-100 absolute -top-8 bg-[#052355] text-white text-[10px] font-bold py-1 px-2 rounded-md shadow-md transition-opacity pointer-events-none whitespace-nowrap z-20">
                            ₹{(d.amount || 0).toLocaleString('en-IN')}
                          </div>

                          <div className="w-full bg-slate-100 rounded-t-xl h-32 flex items-end overflow-hidden">
                            <div
                              className={`w-full rounded-t-xl transition-all duration-300 ${
                                isZero 
                                  ? 'bg-slate-200 h-2' 
                                  : 'bg-linear-to-t from-[#0D47A1] to-blue-500 group-hover:brightness-110'
                              }`}
                              style={{ height: `${heightPercent}%` }}
                            ></div>
                          </div>
                          
                          <span className="text-[10px] text-slate-500 font-bold">
                            {new Date(d.date).toLocaleDateString('en-IN', { weekday: 'short' })}
                          </span>
                        </div>
                      );
                    });
                  })()}
                </div>
              )}
            </div>
          </div>

          {/* Recent Payouts Table Card */}
          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-2xs overflow-hidden flex flex-col">
            <div className="p-4 sm:p-5 flex justify-between items-center border-b border-slate-100">
              <div>
                <h3 className="text-xs font-black text-[#052355] uppercase tracking-wider">Recent Payout Settlements</h3>
                <p className="text-[10.5px] text-slate-400 font-medium mt-0.5">{payoutConfig.quickPayoutEnabled ? `Showing recent ${activeTab === 'quick' ? 'QuickPayout' : 'InvoicePayout'} records` : 'All wallet withdrawal requests & bank settlements'}</p>
              </div>

              <button 
                onClick={() => navigate('/service-provider/recent-earnings')}
                className="text-xs text-[#0D47A1] font-extrabold hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>View Full History</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex flex-col divide-y divide-slate-100">
              {loadingPayouts ? (
                <LoadingSection loading label="payout history" skeleton={<SkeletonList rows={3} className="divide-y divide-slate-100" rowClassName="p-4" />} />
              ) : visiblePayouts.length === 0 ? (
                <div className="p-10 text-center text-slate-400 flex flex-col items-center justify-center gap-2">
                  <FileText className="h-8 w-8 text-slate-300 stroke-[1.5]" />
                  <p className="text-xs font-semibold text-slate-500">{payoutConfig.quickPayoutEnabled ? `No ${activeTab === 'quick' ? 'QuickPayout' : 'InvoicePayout'} settlements found` : 'No withdrawal requests yet'}</p>
                  <p className="text-[10.5px] text-slate-400">Completed jobs will be credited and displayed here</p>
                </div>
              ) : (
                visiblePayouts.map((p) => (
                  <div key={p.id} className="p-4 flex justify-between items-center hover:bg-slate-50/70 transition-colors">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                        p.status === 'SETTLED' ? 'bg-emerald-50 text-emerald-600 border border-emerald-200/60' : p.status === 'REJECTED' ? 'bg-rose-50 text-rose-600 border border-rose-200/60' : 'bg-amber-50 text-amber-600 border border-amber-200/60'
                      }`}>
                        {p.status === 'SETTLED' ? (
                          <Check className="h-5 w-5 stroke-[2.5]" />
                        ) : p.status === 'REJECTED' ? (
                          <AlertCircle className="h-5 w-5 stroke-[2]" />
                        ) : (
                          <Clock className="h-5 w-5 stroke-[2]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-xs sm:text-sm font-extrabold text-[#052355] truncate">{p.job}</h4>
                        <p className="text-[10.5px] text-slate-400 font-medium truncate">{p.date} · {p.subText}</p>
                      </div>
                    </div>

                    <div className="text-right shrink-0 ml-2">
                      <span className={`text-xs sm:text-sm font-black ${p.status === 'REJECTED' ? 'text-rose-700' : 'text-emerald-700'}`}>{p.amount}</span>
                      <div className="mt-0.5">
                        <span className={`text-[9.5px] font-bold px-2 py-0.5 rounded-md ${
                          p.status === 'SETTLED'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : p.status === 'REJECTED'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}>
                          {p.status}
                        </span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

        </div>

      </div>

      {/* Bottom Navigation */}
      <ServiceProviderBottomNav activeTab="profile" />

    </div>
  );
};

export default EarningsPage;

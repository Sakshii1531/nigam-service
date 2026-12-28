import { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Zap,
  FileText,
  CheckCircle,
  Clock,
  AlertCircle,
  ShieldCheck,
  Calendar,
  Briefcase,
  User,
  MapPin,
  CreditCard,
  Building2,
  Copy,
  ChevronRight,
} from "lucide-react";
import { apiRequest } from "../../lib/apiClient";
import { SkeletonScreen } from '../../components/common/Skeleton';

const statusConfig = {
  Credited: {
    color: "text-green-600",
    bg: "bg-green-50",
    border: "border-green-200",
    icon: <CheckCircle className="h-4 w-4 text-green-600" />,
  },
  Approved: {
    color: "text-green-600",
    bg: "bg-green-50",
    border: "border-green-200",
    icon: <CheckCircle className="h-4 w-4 text-green-600" />,
  },
  "Approval Pending": {
    color: "text-orange-600",
    bg: "bg-orange-50",
    border: "border-orange-200",
    icon: <Clock className="h-4 w-4 text-orange-500" />,
  },
  Verification: {
    color: "text-blue-600",
    bg: "bg-blue-50",
    border: "border-blue-200",
    icon: <ShieldCheck className="h-4 w-4 text-blue-500" />,
  },
};

function formatAddress(addr) {
  if (!addr) return "—";
  if (typeof addr === "string") return addr;
  if (typeof addr === "object") {
    const parts = [
      addr.house,
      addr.area,
      addr.landmark,
      addr.city,
      addr.pincode,
    ].filter(Boolean);
    return parts.length ? parts.join(", ") : "—";
  }
  return String(addr);
}

const EarningDetailPage = () => {
  const navigate = useNavigate();
  const { id } = useParams();
  const [earning, setEarning] = useState(null);
  const [loading, setLoading] = useState(true);

  // Built from the job itself — the breakdown, the customer and the timeline all
  // come off the Job record rather than a lookup table in this file.
  useEffect(() => {
    apiRequest(`/service-provider/jobs/${id}`, { auth: true })
      .then((res) => {
        const job = res;
        if (!job) return;
        const bill = job.billingEstimate || {};
        const sr = job.serviceRequest || {};
        const quick = job.type === "NCC Paid Service";
        setEarning({
          title: sr.category
            ? `${sr.category} — ${job.type}`
            : job.type || "Service",
          tag: quick ? "QuickPayout" : "InvoicePayout",
          status: job.activeStep === "completed" ? "Credited" : "Pending",
          date: job.updatedAt
            ? new Date(job.updatedAt).toLocaleString("en-IN", {
                day: "numeric",
                month: "short",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })
            : "—",
          jobId: sr.humanId || job.humanId || job.id,
          customer: sr.user?.name || sr.customerName || "—",
          address: formatAddress(sr.booking?.address || sr.zone),
          description: sr.description || "—",
          // The partner's own fixed payout, by component (docs/master-catalogue
          // Phase 5) — not "customer bill minus a platform fee", which would
          // show NCC's margin to the partner.
          payoutBase: job.payout?.base ?? bill.serviceProviderEarnings ?? 0,
          payoutExpress: job.payout?.expressIncentive || 0,
          payoutAddOns: job.payout?.addOns || 0,
          sparePartsIncentive: Number(job.sparePartsIncentive || 0),
          netAmount:
            Math.round(
              ((bill.serviceProviderEarnings ?? job.payout?.total ?? 0) +
                Number(job.sparePartsIncentive || 0)) *
                100,
            ) / 100,
          creditedTo: "Earnings balance",
          payoutNote: quick
            ? "Credited to your balance on job completion"
            : "Settles on the brand invoice cycle",
          transactionId: job.humanId || job.id,
          timeline: (job.serviceRequest?.timeline || []).map((t) => ({
            label: t.stepLabel,
            time: t.timestamp
              ? new Date(t.timestamp).toLocaleString("en-IN", {
                  day: "numeric",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : "",
            done: Boolean(t.done),
          })),
        });
      })
      .catch(() => setEarning(null))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return <SkeletonScreen variant="detail" label="earning details" className="min-h-screen bg-[#F4F6FA]" />;
  }

  if (!earning) {
    return (
      <div className="min-h-screen bg-[#F4F6FA] flex items-center justify-center">
        <div className="text-center p-6">
          <AlertCircle className="h-12 w-12 text-slate-400 mx-auto mb-3" />
          <p className="text-sm text-slate-600">Earning record not found.</p>
          <button
            onClick={() => navigate(-1)}
            className="mt-4 text-xs text-[#0D47A1] font-semibold underline">
            Go Back
          </button>
        </div>
      </div>
    );
  }

  const sc = statusConfig[earning.status] || statusConfig["Credited"];
  const isQuick = earning.tag === "QuickPayout";

  return (
    <div className="min-h-screen bg-[#F4F6FA] flex flex-col pb-8 font-sans">
      {/* Mobile Top Header */}
      <div className="bg-white border-b border-slate-200 px-4 py-3 flex items-center gap-3 sticky top-0 z-10 lg:hidden">
        <button
          onClick={() => navigate(-1)}
          className="p-1 hover:bg-slate-50 rounded-full">
          <ArrowLeft className="h-5 w-5 text-slate-700" />
        </button>
        <h1 className="text-sm font-semibold text-[#052355] flex-1">
          Earning Detail
        </h1>
        <div
          className={`flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10px] font-semibold ${sc.bg} ${sc.border} ${sc.color}`}>
          {sc.icon}
          {earning.status}
        </div>
      </div>

      {/* Desktop Page Top Header Bar (lg+ only) */}
      <div className="hidden lg:block max-w-screen-xl mx-auto w-full px-6 xl:px-8 pt-6 pb-2">
        <div className="flex items-center justify-between bg-white rounded-3xl p-5 border border-slate-200/80 shadow-2xs">
          <div className="flex items-center gap-3.5">
            <button
              onClick={() => navigate(-1)}
              className="p-2 bg-slate-100 hover:bg-slate-200 rounded-2xl text-[#052355] transition-colors cursor-pointer"
              title="Back">
              <ArrowLeft className="h-5 w-5 stroke-[2.5]" />
            </button>
            <div>
              <h1 className="text-xl font-black text-[#052355] tracking-tight">
                Earning Settlement Detail
              </h1>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                Transaction reference, payout split and job earnings breakdown
              </p>
            </div>
          </div>

          <div
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-bold ${sc.bg} ${sc.border} ${sc.color}`}>
            {sc.icon}
            <span>{earning.status}</span>
          </div>
        </div>
      </div>

      <div className="flex-1 flex flex-col gap-3 p-3.5 lg:px-6 xl:px-8 max-w-screen-xl mx-auto w-full">
        {/* Amount Card */}
        <div
          className={`rounded-2xl p-4 ${isQuick ? "bg-[#0A2D6E]" : "bg-[#0A2D6E]"} shadow-lg`}>
          <div className="flex items-center gap-2 mb-3">
            <div
              className={`p-1.5 rounded-lg ${isQuick ? "bg-amber-400/20" : "bg-white/10"}`}>
              {isQuick ? (
                <Zap className="h-4 w-4 text-amber-400 fill-amber-300" />
              ) : (
                <FileText className="h-4 w-4 text-blue-200" />
              )}
            </div>
            <div>
              <p
                className={`text-[10px] font-semibold ${isQuick ? "text-amber-300" : "text-blue-300"}`}>
                {earning.tag}
              </p>
              <p className="text-[9px] text-blue-300/70">
                {earning.payoutNote}
              </p>
            </div>
          </div>
          <p className="text-3xl font-bold text-white">₹{earning.netAmount}</p>
          <p className="text-[10px] text-blue-300 mt-1">{earning.date}</p>
          <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between">
            <span className="text-[10px] text-blue-300">Transaction ID</span>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-semibold text-white">
                {earning.transactionId}
              </span>
              <button
                onClick={() =>
                  navigator.clipboard?.writeText(earning.transactionId)
                }
                className="p-1 bg-white/10 rounded-md hover:bg-white/20 transition-colors">
                <Copy className="h-3 w-3 text-blue-200" />
              </button>
            </div>
          </div>
        </div>

        {/* Job Details */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 pt-3.5 pb-2 border-b border-slate-100">
            <p className="text-xs font-semibold text-[#052355]">Job Details</p>
          </div>
          <div className="px-4 py-3 flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <div className="p-1.5 bg-blue-50 rounded-lg shrink-0 mt-0.5">
                <Briefcase className="h-4 w-4 text-[#0D47A1]" />
              </div>
              <div className="flex-1">
                <p className="text-[10px] text-slate-400">Job ID</p>
                <p className="text-xs font-semibold text-[#052355]">
                  {earning.jobId}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="p-1.5 bg-blue-50 rounded-lg shrink-0 mt-0.5">
                <Briefcase className="h-4 w-4 text-[#0D47A1]" />
              </div>
              <div className="flex-1">
                <p className="text-[10px] text-slate-400">Service</p>
                <p className="text-xs font-semibold text-[#052355]">
                  {earning.title}
                </p>
                <p className="text-[10px] text-slate-500 mt-0.5">
                  {earning.description}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="p-1.5 bg-green-50 rounded-lg shrink-0 mt-0.5">
                <User className="h-4 w-4 text-green-600" />
              </div>
              <div className="flex-1">
                <p className="text-[10px] text-slate-400">Customer</p>
                <p className="text-xs font-semibold text-[#052355]">
                  {earning.customer}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="p-1.5 bg-orange-50 rounded-lg shrink-0 mt-0.5">
                <MapPin className="h-4 w-4 text-orange-500" />
              </div>
              <div className="flex-1">
                <p className="text-[10px] text-slate-400">Location</p>
                <p className="text-xs font-semibold text-[#052355]">
                  {earning.address}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="p-1.5 bg-slate-50 rounded-lg shrink-0 mt-0.5">
                <Calendar className="h-4 w-4 text-slate-500" />
              </div>
              <div className="flex-1">
                <p className="text-[10px] text-slate-400">Date & Time</p>
                <p className="text-xs font-semibold text-[#052355]">
                  {earning.date}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Payout Breakdown */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 pt-3.5 pb-2 border-b border-slate-100">
            <p className="text-xs font-semibold text-[#052355]">
              Payout Breakdown
            </p>
          </div>
          <div className="px-4 py-3 flex flex-col gap-2.5">
            <div className="flex justify-between items-center">
              <span className="text-[11px] text-slate-500">Booked service payout</span>
              <span className="text-[11px] font-semibold text-[#052355]">
                ₹{earning.payoutBase}
              </span>
            </div>
            {earning.payoutExpress > 0 && (
              <div className="flex justify-between items-center">
                <span className="text-[11px] text-slate-500">Express bonus</span>
                <span className="text-[11px] font-semibold text-[#052355]">₹{earning.payoutExpress}</span>
              </div>
            )}
            {earning.payoutAddOns > 0 && (
              <div className="flex justify-between items-center">
                <span className="text-[11px] text-slate-500">Extra work on site</span>
                <span className="text-[11px] font-semibold text-[#052355]">₹{earning.payoutAddOns}</span>
              </div>
            )}
            {earning.sparePartsIncentive > 0 && (
              <div className="flex justify-between items-center">
                <span className="text-[11px] text-emerald-700 font-medium">Spare parts incentive</span>
                <span className="text-[11px] font-semibold text-emerald-700">+₹{earning.sparePartsIncentive}</span>
              </div>
            )}
            <div className="h-px bg-slate-100 my-0.5" />
            <div className="flex justify-between items-center">
              <span className="text-xs font-bold text-[#052355]">
                Net Payout
              </span>
              <span className="text-sm font-bold text-[#0D47A1]">
                ₹{earning.netAmount}
              </span>
            </div>
            <div className="flex items-center gap-2 mt-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5">
              <div className="p-1 bg-white border border-slate-200 rounded-lg">
                {earning.creditedTo.includes("Wallet") ? (
                  <CreditCard className="h-3.5 w-3.5 text-[#0D47A1]" />
                ) : (
                  <Building2 className="h-3.5 w-3.5 text-[#0D47A1]" />
                )}
              </div>
              <div>
                <p className="text-[9px] text-slate-400">Credited To</p>
                <p className="text-[11px] font-semibold text-[#052355]">
                  {earning.creditedTo}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Timeline */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 pt-3.5 pb-2 border-b border-slate-100">
            <p className="text-xs font-semibold text-[#052355]">
              Status Timeline
            </p>
          </div>
          <div className="px-4 py-3">
            {earning.timeline.map((step, idx) => (
              <div key={idx} className="flex gap-3 relative">
                {/* Vertical line */}
                {idx < earning.timeline.length - 1 && (
                  <div
                    className={`absolute left-3.5 top-6 w-0.5 h-full -translate-x-1/2 ${step.done ? "bg-[#0D47A1]" : "bg-slate-200"}`}
                  />
                )}
                <div
                  className={`w-7 h-7 rounded-full shrink-0 flex items-center justify-center z-10 border-2 ${
                    step.done
                      ? "bg-[#0D47A1] border-[#0D47A1]"
                      : "bg-white border-slate-300"
                  }`}>
                  {step.done ? (
                    <CheckCircle className="h-3.5 w-3.5 text-white fill-white" />
                  ) : (
                    <div className="w-2 h-2 rounded-full bg-slate-300" />
                  )}
                </div>
                <div
                  className={`pb-5 flex-1 ${idx === earning.timeline.length - 1 ? "pb-0" : ""}`}>
                  <p
                    className={`text-[11px] font-semibold ${step.done ? "text-[#052355]" : "text-slate-400"}`}>
                    {step.label}
                  </p>
                  <p
                    className={`text-[10px] mt-0.5 ${step.done ? "text-slate-500" : "text-slate-400"}`}>
                    {step.time}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Help CTA */}
        <button
          onClick={() => navigate("/service-provider/technical-support")}
          className="w-full bg-white rounded-2xl border border-slate-200 shadow-sm px-4 py-3.5 flex items-center justify-between hover:bg-slate-50 transition-colors">
          <div className="text-left">
            <p className="text-xs font-semibold text-[#052355]">
              Need help with this payout?
            </p>
            <p className="text-[10px] text-slate-400 mt-0.5">
              Contact NCC support team
            </p>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-400" />
        </button>
      </div>
    </div>
  );
};

export default EarningDetailPage;

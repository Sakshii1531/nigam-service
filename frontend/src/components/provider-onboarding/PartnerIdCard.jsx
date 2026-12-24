import { Printer, ShieldCheck, User, X } from 'lucide-react';
import { useAppLogo } from '../../context/LogoContext';
import { resolveMediaUrl } from '../../lib/apiClient';

function formatIssueDate(value) {
  if (!value) return new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

/**
 * Reusable CR80-proportioned Front + Back Partner ID Card.
 * Read-only — renders directly from existing ServiceProvider / ProviderKitOrder fields.
 */
export function PartnerIdCard({ name, humanId, phone, city, photoUrl, categories = [], issuedAt, status = 'Active' }) {
  const { logoUrl } = useAppLogo();
  const resolvedPhoto = photoUrl ? resolveMediaUrl(photoUrl) : '';
  const categoryText = Array.isArray(categories) && categories.length > 0 ? categories.join(', ') : '';

  return (
    <div id="ncc-id-card-print" className="grid gap-5 sm:grid-cols-2">
      {/* Front Side */}
      <div className="relative flex aspect-[1.586/1] w-full flex-col justify-between overflow-hidden rounded-2xl border border-[#072C63]/20 bg-gradient-to-br from-[#072C63] via-[#0B4EA2] to-[#0D47A1] p-4 text-white shadow-lg">
        <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-[#FFD400]/15" />
        <div className="relative flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {logoUrl && (
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white p-1 shadow-xs">
                <img src={logoUrl} alt="NCC" className="h-full w-full object-contain" />
              </div>
            )}
            <div className="leading-tight">
              <p className="text-[11px] font-black tracking-wide text-white">NIGAM CARE</p>
              <p className="text-[8px] font-semibold uppercase tracking-[0.16em] text-[#FFD400]">Authorized Partner</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[9px] font-bold text-white backdrop-blur-xs">
            <ShieldCheck size={10} className="text-[#FFD400]" />
            {status}
          </span>
        </div>

        <div className="relative flex items-center gap-3.5 py-1">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-[#FFD400] bg-white text-slate-400 shadow-md">
            {resolvedPhoto ? (
              <img src={resolvedPhoto} alt={name || 'Partner'} className="h-full w-full object-cover" />
            ) : (
              <User size={28} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-black leading-tight text-white">{name || 'NCC Partner'}</p>
            <p className="mt-0.5 font-mono text-[11px] font-bold tracking-wider text-[#FFD400]">{humanId || 'ID PENDING'}</p>
            {categoryText && (
              <p className="mt-1 truncate text-[9px] font-medium text-blue-100">{categoryText}</p>
            )}
            <p className="mt-0.5 truncate text-[9px] text-blue-100/90">
              {phone || '—'}{city ? ` · ${city}` : ''}
            </p>
          </div>
        </div>

        <div className="relative flex items-center justify-between border-t border-white/15 pt-2 text-[8px] text-blue-100/90">
          <span>Issued: <strong className="text-white">{formatIssueDate(issuedAt)}</strong></span>
          <span className="font-bold uppercase tracking-wider text-[#FFD400]">Identity Card</span>
        </div>
      </div>

      {/* Back Side */}
      <div className="flex aspect-[1.586/1] w-full flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 text-slate-800 shadow-lg">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <p className="text-[10px] font-black uppercase tracking-[0.14em] text-[#072C63]">Nigam Care Company</p>
          <p className="font-mono text-[10px] font-bold text-slate-500">{humanId || 'ID PENDING'}</p>
        </div>

        <div className="space-y-1.5 text-[9px] leading-relaxed text-slate-600">
          <p>
            The holder of this card is a verified service partner authorized to perform
            home-appliance services on behalf of <strong className="text-slate-900">Nigam Care Company (NCC)</strong>.
          </p>
          <p>
            Always verify the Partner ID and booking details in your NCC Customer App before
            allowing service entry.
          </p>
        </div>

        <div className="space-y-1 border-t border-slate-100 pt-2 text-[8px] text-slate-500">
          <p className="font-semibold text-slate-700">If found, please return to Nigam Care Company.</p>
          <p className="text-[#0B4EA2] font-bold">Property of Nigam Care Company · Official Service ID</p>
        </div>
      </div>
    </div>
  );
}

/**
 * Modal wrapper with print-only CSS so clicking Print outputs ONLY the ID card.
 */
export function PartnerIdCardModal({ open, onClose, card }) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="partner-id-modal-title"
      onClick={onClose}
    >
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #ncc-id-card-print, #ncc-id-card-print * { visibility: visible !important; }
          #ncc-id-card-print {
            position: fixed !important;
            left: 16px !important;
            right: 16px !important;
            top: 24px !important;
            display: grid !important;
            grid-template-columns: 1fr 1fr !important;
            gap: 16px !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>
      <div
        className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6"
        onClick={e => e.stopPropagation()}
      >
        <div className="mb-5 flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#0D47A1]">Official NCC Credential</p>
            <h3 id="partner-id-modal-title" className="mt-0.5 text-lg font-extrabold text-slate-900">
              Partner ID Card (Front &amp; Back)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ID card preview"
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={18} />
          </button>
        </div>

        <PartnerIdCard {...card} />

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <p className="text-xs text-slate-500">
            Enable <strong className="text-slate-700">Background graphics</strong> in the print dialog for full colors.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0D47A1] px-4 py-2 text-xs font-bold text-white hover:bg-[#09377E]"
            >
              <Printer size={14} />
              Print / Save PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

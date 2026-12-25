import { CheckCircle2, Globe, Headphones, Home, Printer, User, Wrench, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useAppLogo } from '../../context/LogoContext';
import { resolveMediaUrl } from '../../lib/apiClient';

const SUPPORT_PHONE = '1800-123-4567';
const WEBSITE_LABEL = 'www.nigamcarecompany.com';
const WEBSITE_URL = 'https://nigamcarecompany.com/';

function parseValidDate(value) {
  const d = value ? new Date(value) : new Date();
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function formatCardDate(d) {
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function computeValidUpto(issuedDate) {
  const end = new Date(issuedDate);
  end.setFullYear(end.getFullYear() + 1);
  end.setDate(end.getDate() - 1);
  return end;
}

function BrandLockup({ logoUrl }) {
  return (
    <div className="flex flex-col items-center text-center">
      <div className="flex items-center justify-center gap-2">
        {logoUrl ? (
          <img src={logoUrl} alt="NCC" className="h-11 w-auto max-w-[140px] object-contain" />
        ) : (
          <div className="flex items-center gap-1.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#072C63] text-white">
              <Wrench size={18} />
            </div>
            <span className="rounded-lg bg-[#FFD400] px-2.5 py-1 text-xl font-black tracking-tight text-[#072C63]">
              NCC
            </span>
          </div>
        )}
      </div>
      <p className="mt-1.5 text-[14px] font-black tracking-tight text-[#072C63] leading-none">
        NIGAM CARE COMPANY
      </p>
      <div className="mt-1.5 flex w-full items-center justify-center gap-1.5">
        <span className="h-[2px] flex-1 max-w-[20px] rounded-full bg-[#FFD400]" />
        <p className="text-[7px] font-extrabold uppercase tracking-[0.14em] text-[#072C63] whitespace-nowrap">
          Care &bull; Trust &bull; Service &bull; Technology
        </p>
        <span className="h-[2px] flex-1 max-w-[20px] rounded-full bg-[#FFD400]" />
      </div>
    </div>
  );
}

/**
 * Reusable vertical PVC-style (CR80 portrait) Front + Back Partner ID Card.
 * Read-only — renders directly from existing ServiceProvider / ProviderKitOrder fields.
 */
export function PartnerIdCard({
  name,
  humanId,
  phone,
  city,
  state,
  district,
  photoUrl,
  issuedAt,
  status = 'Active',
}) {
  const { logoUrl } = useAppLogo();
  const resolvedPhoto = photoUrl ? resolveMediaUrl(photoUrl) : '';
  const issuedDate = parseValidDate(issuedAt);
  const validUptoDate = computeValidUpto(issuedDate);
  const displayName = (name || 'NCC Partner').toUpperCase();
  const displayId = humanId || 'ID PENDING';
  const displayState = state || '—';
  const displayDistrict = district || city || '—';
  const displayStatus = status === 'Verified' || status === 'Authorized' ? 'Active' : (status || 'Active');
  const qrValue = `NCC Partner ID: ${displayId} | ${name || 'NCC Partner'} | ${displayStatus}`;

  return (
    <div id="ncc-id-card-print" className="mx-auto grid max-w-[660px] gap-6 sm:grid-cols-2">
      {/* ── Front Side ────────────────────────────────────────────────────── */}
      <div className="relative mx-auto flex aspect-[1/1.586] w-full max-w-[310px] flex-col overflow-hidden rounded-[20px] border border-slate-200 bg-white shadow-xl">
        {/* Top-right diagonal navy/yellow corner accents */}
        <div
          className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rotate-45 bg-[#FFD400]"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -right-12 -top-12 h-24 w-24 rotate-45 bg-[#072C63]"
          aria-hidden="true"
        />

        {/* Subtle blue side swoosh */}
        <div
          className="pointer-events-none absolute -left-16 top-1/2 h-56 w-56 -translate-y-1/2 rounded-full bg-[#0B4EA2]/[0.06]"
          aria-hidden="true"
        />

        {/* Watermark house + wrench icon behind photo */}
        <div
          className="pointer-events-none absolute right-2 top-[38%] text-[#072C63]/[0.08]"
          aria-hidden="true"
        >
          <Home size={96} strokeWidth={1.6} />
          <Wrench size={40} strokeWidth={2} className="absolute left-7 top-9 rotate-12" />
        </div>

        {/* Header */}
        <div className="relative z-10 px-4 pt-4">
          <BrandLockup logoUrl={logoUrl} />
        </div>

        {/* Authorised Service Partner Pill */}
        <div className="relative z-10 mt-2.5 px-3">
          <div className="rounded-full bg-[#072C63] px-3 py-1.5 text-center shadow-xs">
            <p className="text-[10.5px] font-black uppercase tracking-[0.08em] text-white">
              Authorised Service Partner
            </p>
          </div>
          <div className="mx-4 h-[3px] rounded-b-full bg-[#FFD400]" />
        </div>

        {/* Portrait Photo */}
        <div className="relative z-10 mt-3 flex justify-center">
          <div className="flex h-[126px] w-[112px] items-center justify-center overflow-hidden rounded-xl border-[3px] border-[#FFD400] bg-slate-100 text-slate-400 shadow-md">
            {resolvedPhoto ? (
              <img src={resolvedPhoto} alt={name || 'Partner'} className="h-full w-full object-cover" />
            ) : (
              <User size={48} />
            )}
          </div>
        </div>

        {/* Name Banner */}
        <div className="relative z-10 mt-3 px-3">
          <div className="rounded-full bg-[#072C63] px-4 py-1.5 text-center shadow-xs">
            <p className="truncate text-[13px] font-black tracking-wide text-white">
              {displayName}
            </p>
          </div>
        </div>

        {/* Partner Details */}
        <div className="relative z-10 mt-2.5 px-5 text-[10.5px] leading-[1.45]">
          <div className="grid grid-cols-[64px_8px_1fr] items-baseline">
            <span className="font-bold text-slate-800">Partner ID</span>
            <span className="font-bold text-slate-500">:</span>
            <span className="truncate font-mono font-black text-[#072C63]">{displayId}</span>

            <span className="font-bold text-slate-800">State</span>
            <span className="font-bold text-slate-500">:</span>
            <span className="truncate font-bold text-[#072C63]">{displayState}</span>

            <span className="font-bold text-slate-800">District</span>
            <span className="font-bold text-slate-500">:</span>
            <span className="truncate font-bold text-[#072C63]">{displayDistrict}</span>
          </div>
        </div>

        {/* QR + Active Badge + Dates */}
        <div className="relative z-10 mt-2.5 flex items-stretch gap-2.5 px-4">
          <div className="flex shrink-0 flex-col items-center">
            <div className="rounded-lg border border-slate-200 bg-white p-1.5 shadow-2xs">
              <QRCodeSVG value={qrValue} size={72} level="M" fgColor="#072C63" bgColor="#FFFFFF" />
            </div>
            <span className="mt-1 rounded-full bg-[#072C63] px-2.5 py-0.5 text-[7px] font-black uppercase tracking-wider text-white">
              Scan to Verify
            </span>
          </div>

          <div className="my-1 w-[1.5px] bg-[#072C63]/30" />

          <div className="flex min-w-0 flex-1 flex-col justify-center gap-2">
            <div className="inline-flex w-fit items-center gap-1 rounded-full bg-[#1B8A3E] px-3 py-1 text-[11px] font-extrabold text-white shadow-xs">
              <CheckCircle2 size={13} className="fill-white text-[#1B8A3E]" />
              {displayStatus}
            </div>
            <div className="space-y-0.5 text-[9.5px] leading-tight">
              <p className="flex items-center gap-1">
                <span className="font-bold text-slate-800">Issue Date:</span>
                <span className="font-bold text-[#072C63]">{formatCardDate(issuedDate)}</span>
              </p>
              <p className="flex items-center gap-1">
                <span className="font-bold text-slate-800">Valid Upto:</span>
                <span className="font-bold text-[#072C63]">{formatCardDate(validUptoDate)}</span>
              </p>
            </div>
          </div>
        </div>

        {/* Bottom Navy Strip */}
        <div className="relative z-10 mt-auto">
          <div className="relative overflow-hidden bg-[#072C63] px-3 py-2.5 text-center">
            <div
              className="pointer-events-none absolute -right-4 -top-4 h-12 w-12 rotate-45 bg-[#FFD400]"
              aria-hidden="true"
            />
            <p className="relative text-[8.5px] font-extrabold uppercase tracking-[0.14em] text-white">
              Care &bull; Trust &bull; Service &bull; Technology
            </p>
          </div>
        </div>
      </div>

      {/* ── Back Side ─────────────────────────────────────────────────────── */}
      <div className="relative mx-auto flex aspect-[1/1.586] w-full max-w-[310px] flex-col overflow-hidden rounded-[20px] border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="px-4 pt-5 pb-3">
          <BrandLockup logoUrl={logoUrl} />
        </div>

        <div className="mx-4 h-[2px] rounded-full bg-[#FFD400]" />

        {/* Verification Copy */}
        <div className="flex flex-1 flex-col justify-center space-y-4 px-6 py-4 text-center text-[12px] leading-relaxed font-semibold text-[#072C63]">
          <p>
            This card identifies an authorised service partner of{' '}
            <strong className="font-black">Nigam Care Company (NCC)</strong>.
          </p>
          <p>
            Verify partner identity and service booking through official NCC channels before
            permitting service entry.
          </p>
        </div>

        <div className="mx-4 h-[2px] rounded-full bg-[#FFD400]" />

        {/* Contact Info */}
        <div className="space-y-3.5 px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#072C63] text-white shadow-xs">
              <Headphones size={19} />
            </div>
            <div className="leading-tight">
              <p className="text-[10.5px] font-bold text-[#072C63]">Customer Support</p>
              <p className="text-[14px] font-black tracking-tight text-[#072C63]">{SUPPORT_PHONE}</p>
              <p className="text-[9.5px] font-semibold text-slate-600">(Toll Free)</p>
            </div>
          </div>

          <a
            href={WEBSITE_URL}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-3 group"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#072C63] text-white shadow-xs">
              <Globe size={19} />
            </div>
            <span className="truncate text-[11.5px] font-extrabold text-[#072C63] group-hover:underline">
              {WEBSITE_LABEL}
            </span>
          </a>

          {phone && (
            <p className="text-center text-[9.5px] font-semibold text-slate-500">
              Registered Mobile: <span className="font-bold text-slate-700">{phone}</span>
            </p>
          )}
        </div>

        {/* Bottom Yellow + Navy Footer */}
        <div className="relative mt-auto overflow-hidden bg-[#FFD400] px-4 py-4">
          <div
            className="pointer-events-none absolute -bottom-10 -right-6 h-24 w-44 -rotate-12 rounded-tl-full bg-[#072C63]"
            aria-hidden="true"
          />
          <p className="relative text-center text-[13.5px] font-black italic text-[#072C63]">
            NCC &ndash; Always with You.
          </p>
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
      className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-900/55 p-4 backdrop-blur-xs"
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
            left: 50% !important;
            top: 28px !important;
            transform: translateX(-50%) !important;
            display: grid !important;
            grid-template-columns: 300px 300px !important;
            gap: 24px !important;
            max-width: none !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>
      <div
        className="my-auto w-full max-w-[740px] rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6"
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

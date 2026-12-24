import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Bell, ChevronDown, User, LogOut, Phone, Calendar, Copy, Check, Mail, Menu } from 'lucide-react';
import { useNotifications } from '../../context/NotificationContext';
import { apiRequest } from '../../lib/apiClient';

const dateLabel = (date) => date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const rangeLabel = (from, to = from) => `${dateLabel(from)} – ${dateLabel(to)}`;

function buildDateOptions() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const week = new Date(today);
  week.setDate(today.getDate() - 6);
  const month = new Date(today);
  month.setDate(today.getDate() - 29);
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0);
  return [
    { label: `Today (${dateLabel(today)})`, val: rangeLabel(today) },
    { label: `Yesterday (${dateLabel(yesterday)})`, val: rangeLabel(yesterday) },
    { label: 'Last 7 Days', val: rangeLabel(week, today) },
    { label: 'Last 30 Days', val: rangeLabel(month, today) },
    { label: 'This Month', val: rangeLabel(monthStart, monthEnd) },
  ];
}

const Topbar = ({ title, subtitle }) => {
  const { unreadCount } = useNotifications();
  const { logout, user } = useAuth();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isPhoneDropdownOpen, setIsPhoneDropdownOpen] = useState(false);
  const [isDateDropdownOpen, setIsDateDropdownOpen] = useState(false);
  const dateOptions = buildDateOptions();
  const [selectedDateRange, setSelectedDateRange] = useState(() => dateOptions[0].val);
  const [copied, setCopied] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [contact, setContact] = useState({ supportPhone: '', supportEmail: '' });
  
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    apiRequest('/brand/settings', { auth: true, silentError: true })
      .then((settings) => {
        if (!cancelled) setContact({
          supportPhone: settings?.supportPhone || '',
          supportEmail: settings?.supportEmail || '',
        });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const handleCopyPhone = (e) => {
    e.stopPropagation();
    if (!contact.supportPhone) return;
    navigator.clipboard.writeText(contact.supportPhone);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="h-16 bg-white border-b border-[#E2E8F0] flex items-center justify-between px-6 sticky top-0 z-30 gap-4">
      
      {/* Left: Sidebar Toggle + Title */}
      <div className="flex items-center gap-3 min-w-40">
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event('brand-sidebar:toggle'))}
          aria-label="Toggle sidebar"
          title="Toggle sidebar"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] hover:bg-[#E8EFF7] hover:text-[#0D47A1] transition-colors cursor-pointer"
        >
          <Menu size={18} />
        </button>
        <div className="flex flex-col justify-center min-w-0">
          <h1 className="text-base font-bold text-[#1E293B] font-sans leading-tight truncate">{title}</h1>
          {subtitle && <p className="text-[10px] text-[#64748B] leading-tight truncate">{subtitle}</p>}
        </div>
      </div>

      {/* Center: Toll-free + Date Range */}
      <div className="flex items-center gap-3 flex-1 justify-center relative">
        
        {/* Toll-Free Dropdown */}
        <div className="relative">
          <div 
            onClick={() => { setIsPhoneDropdownOpen(!isPhoneDropdownOpen); setIsDateDropdownOpen(false); }}
            className="flex items-center gap-2 bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg px-3 py-1.5 cursor-pointer hover:bg-[#E8EFF7] transition-all select-none"
          >
            <Phone size={13} className="text-[#0D47A1]" />
            <div className="flex flex-col text-left">
              <span className="text-[9px] font-bold text-[#64748B] uppercase tracking-wider leading-none">Toll Free Number</span>
              <span className="text-xs font-bold text-[#1E293B] leading-tight">{contact.supportPhone || 'Not configured'}</span>
            </div>
            <ChevronDown size={12} className={`text-[#64748B] transition-transform duration-200 ${isPhoneDropdownOpen ? 'rotate-180' : ''}`} />
          </div>

          {isPhoneDropdownOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setIsPhoneDropdownOpen(false)} />
              <div className="absolute left-0 mt-2 w-56 bg-white border border-[#E2E8F0] rounded-xl shadow-lg p-3 z-50 animate-in fade-in slide-in-from-top-2 duration-150 text-left">
                <p className="text-[10px] font-bold text-[#64748B] uppercase tracking-wider mb-2">Support Hotline</p>
                <div className="flex items-center justify-between bg-[#F8FAFC] rounded-lg p-2 mb-2 border border-[#E2E8F0]">
                  <div>
                    <p className="text-[9px] text-[#64748B] font-medium leading-none">Toll-Free</p>
                    <p className="text-xs font-bold text-[#1E293B] mt-0.5">{contact.supportPhone || 'Not configured'}</p>
                  </div>
                  <button 
                    onClick={handleCopyPhone}
                    className="p-1.5 hover:bg-[#EEF2F6] rounded-md text-[#64748B] hover:text-[#1E293B] transition-colors"
                    title="Copy Number"
                  >
                    {copied ? <Check size={13} className="text-green-600" /> : <Copy size={13} />}
                  </button>
                </div>
                <div className="space-y-1.5">
                  <a href={contact.supportPhone ? `tel:${contact.supportPhone.replace(/[^+\d]/g, '')}` : undefined} className={`flex items-center gap-2 px-2 py-1.5 text-xs font-bold rounded-lg transition-colors ${contact.supportPhone ? 'text-[#0D47A1] hover:bg-[#EEF4FF]' : 'text-slate-400 pointer-events-none'}`}>
                    <Phone size={13} />
                    <span>Call Helpline Now</span>
                  </a>
                  <a href={contact.supportEmail ? `mailto:${contact.supportEmail}` : undefined} className={`flex items-center gap-2 px-2 py-1.5 text-xs rounded-lg transition-colors ${contact.supportEmail ? 'text-[#1E293B] hover:bg-[#F8FAFC]' : 'text-slate-400 pointer-events-none'}`}>
                    <Mail size={13} className="text-[#64748B]" />
                    <span>Email Support</span>
                  </a>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Date Range Dropdown */}
        <div className="relative">
          <div 
            onClick={() => { setIsDateDropdownOpen(!isDateDropdownOpen); setIsPhoneDropdownOpen(false); }}
            className="flex items-center gap-2 bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg px-3 py-1.5 cursor-pointer hover:bg-[#E8EFF7] transition-all select-none"
          >
            <Calendar size={13} className="text-[#0D47A1]" />
            <span className="text-xs font-semibold text-[#1E293B] whitespace-nowrap">{selectedDateRange}</span>
            <ChevronDown size={12} className={`text-[#64748B] transition-transform duration-200 ${isDateDropdownOpen ? 'rotate-180' : ''}`} />
          </div>

          {isDateDropdownOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setIsDateDropdownOpen(false)} />
              <div className="absolute right-0 mt-2 w-48 bg-white border border-[#E2E8F0] rounded-xl shadow-lg py-1.5 z-50 animate-in fade-in slide-in-from-top-2 duration-150 text-left">
                <p className="text-[10px] font-bold text-[#64748B] uppercase tracking-wider px-3 py-1.5 border-b border-[#F1F5F9]">Select Date Range</p>
                <div className="py-1">
                  {dateOptions.map((opt) => (
                    <button
                      key={opt.label}
                      onClick={() => { setSelectedDateRange(opt.val); setIsDateDropdownOpen(false); }}
                      className={`w-full text-left px-3 py-2 text-xs font-semibold flex items-center justify-between transition-colors ${
                        selectedDateRange === opt.val 
                          ? 'bg-[#EEF4FF] text-[#0D47A1]' 
                          : 'text-[#1E293B] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {selectedDateRange === opt.val && <Check size={12} className="text-[#0D47A1]" />}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

      </div>

      {/* Right: Bell + Profile */}
      <div className="flex items-center gap-4">
        <div
          onClick={() => navigate('/brand-admin/notifications')}
          className="relative cursor-pointer text-[#64748B] hover:text-[#1E293B] p-1"
        >
          <Bell size={20} />
          {/* Was a hardcoded "9". */}
          {unreadCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 bg-red-500 rounded-full flex items-center justify-center text-white text-[9px] font-bold">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </div>

        <div className="relative">
          <div
            onClick={() => { setIsDropdownOpen(!isDropdownOpen); setIsPhoneDropdownOpen(false); setIsDateDropdownOpen(false); }}
            className="flex items-center gap-2.5 cursor-pointer select-none group"
          >
            <div className="w-8 h-8 bg-[#0D47A1] rounded-full flex items-center justify-center text-white font-bold text-xs">
              BP
            </div>
            <div className="hidden md:block text-left">
              <span className="text-xs font-semibold text-[#1E293B] block leading-tight">{user?.name || 'Brand Admin'}</span>
              <span className="text-[10px] text-[#64748B] leading-tight">{user?.email || 'Brand Admin'}</span>
            </div>
            <ChevronDown
              size={14}
              className={`text-[#64748B] group-hover:text-[#1E293B] transition-transform duration-200 ${isDropdownOpen ? 'rotate-180' : ''}`}
            />
          </div>

          {isDropdownOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setIsDropdownOpen(false)} />
              <div className="absolute right-0 mt-2 w-48 bg-white border border-[#E2E8F0] rounded-xl shadow-lg py-1 z-40 animate-in fade-in slide-in-from-top-2 duration-150">
                <button
                  onClick={() => { setIsDropdownOpen(false); navigate('/brand-admin/settings'); }}
                  className="w-full text-left px-4 py-2 text-sm text-[#1E293B] hover:bg-[#F8FAFC] flex items-center gap-2 transition-colors"
                >
                  <User size={16} className="text-[#64748B]" />
                  <span>Profile</span>
                </button>
                <button
                  onClick={() => { setIsDropdownOpen(false); setShowLogoutConfirm(true); }}
                  className="w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-red-50 flex items-center gap-2 transition-colors border-t border-[#F1F5F9]"
                >
                  <LogOut size={16} className="text-red-500" />
                  <span>Logout</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Logout Confirmation Modal Overlay */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-6 z-[100] animate-fade-in">
          <div className="bg-white border border-slate-100 rounded-[28px] p-6 max-w-xs w-full flex flex-col items-center text-center gap-4 shadow-xl">
            <div className="w-12 h-12 bg-red-50 text-red-600 rounded-full flex items-center justify-center">
              <LogOut className="h-5 w-5 text-red-600" />
            </div>
            <div>
              <h4 className="text-sm font-black text-slate-900 mb-1">Log Out</h4>
              <p className="text-[11px] text-slate-500 font-semibold leading-normal">
                Are you sure you want to log out of your account?
              </p>
            </div>
            <div className="flex gap-2.5 w-full mt-2">
              <button
                onClick={() => setShowLogoutConfirm(false)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10.5px] font-black py-2.5 rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  setShowLogoutConfirm(false);
                  // Clearing the session is what actually logs the user out;
                  // navigating alone left the tokens in place, so the route
                  // guard saw an authenticated user and sent them straight back.
                  await logout();
                  navigate('/brand-admin/login', { replace: true });
                }}
                className="flex-1 bg-red-600 hover:bg-red-700 text-white text-[10.5px] font-black py-2.5 rounded-xl transition-colors cursor-pointer shadow-sm"
              >
                Yes, Log Out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Topbar;

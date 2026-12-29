import {
  useRef,
  useEffect,
  useState } from "react";
import { createPortal } from "react-dom";
import { NavLink,
  useNavigate,
  useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { useAdminSidebar } from "../../context/AdminSidebarContext";
import { apiRequest } from "../../lib/apiClient";
import {
  LayoutDashboard,
  Users,
  UserCheck,
  UserX,
  XCircle,
  ClipboardList,
  MapPin,
  Headphones,
  Clock,
  ChevronDown,
  ChevronRight,
  LogOut,
  RefreshCw,
  Search,
  User,
  ClipboardCheck,
  X,
} from "lucide-react";
import logo from "../../assets/nigam-care.png";
import { asmCanOpen } from "./asmAccess";
import { staffCanOpen } from "./staffAccess";
import { applySidebarLayout, flattenSidebar, cachedSidebarLayout, rememberSidebarLayout, LAYOUT_EVENT } from "./sidebarMenu";

const Sidebar = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { logout, user } = useAuth();
  const isAsm = user?.role === "asm";
  const { isSidebarOpen, closeSidebar } = useAdminSidebar();

  // Auto-close the mobile drawer whenever the route changes.
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      closeSidebar();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);
  const scrollContainerRef = useRef(null);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  // Track collapsible sections open/close states
  const [openSections, setOpenSections] = useState({
    customerApp: location.pathname.includes(
      "/super-admin/customer-app-customization",
    ),
    loyalty: location.pathname.includes("/super-admin/loyalty-program"),
  });

  // Track Profile Menu open/close
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);

  // "Needs attention" badges — keyed by badgeKey on a menu item (see
  // asmMenuSections/fullMenuSections above). One shared count works for both
  // super_admin and asm: the endpoint is already zone-scoped server-side for
  // an asm caller (adminServiceProvider.routes.js's scopeCityForCaller), so
  // this reads correctly for either role with no branching here. Polled
  // rather than event-driven — nothing currently pushes a "counts changed"
  // signal, and this list rarely needs sub-minute freshness.
  const [badgeCounts, setBadgeCounts] = useState({});
  useEffect(() => {
    let cancelled = false;
    const loadBadgeCounts = async () => {
      try {
        const [providers, cityChanges, warrantyNoPartner, amcRefunds] = await Promise.all([
          // Submitted applications waiting for verification or approval
          // (zone-scoped for an ASM). Drafts and rejected ones are not counted.
          apiRequest("/super-admin/service-partners/summary", { auth: true }).catch(() => null),
          // Zone-scoped server-side for an ASM, like the provider list above.
          apiRequest(
            "/super-admin/city-change-requests?status=Pending&limit=1",
            { auth: true, envelope: true },
          ).catch(() => null),
          // Partner warranty claims whose job found no eligible partner —
          // they wait on a manual assignment. Super-admin only (403 for an ASM).
          apiRequest("/super-admin/warranty-claims?allocationFailed=true&limit=1", {
            auth: true,
            envelope: true,
          }).catch(() => null),
          // AMCs whose first-visit check failed and wait for a refund decision (super-admin only).
          apiRequest("/super-admin/amc/orders?stage=Refund%20to%20decide&limit=1", { auth: true, envelope: true }).catch(() => null),
        ]);
        if (!cancelled) {
          setBadgeCounts((prev) => ({
            ...prev,
            pendingServiceProviders: providers?.pending || 0,
            ekycFollowUps: providers?.followUpsDue || 0,
            assignedToMe: providers?.assignedToMe || 0,
            pendingCityChanges: cityChanges?.meta?.total || 0,
            warrantyNoPartner: warrantyNoPartner?.meta?.total || 0,
            amcRefunds: amcRefunds?.meta?.total || 0,
          }));
        }
      } catch {
        // Non-fatal — the sidebar just shows no badge rather than a stale/wrong one.
      }
    };
    loadBadgeCounts();
    const interval = setInterval(loadBadgeCounts, 60000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    let timer;
    const savedScroll = sessionStorage.getItem("super-sidebar-scroll");
    if (savedScroll) {
      const scrollVal = parseInt(savedScroll, 10);
      container.scrollTop = scrollVal;
      timer = setTimeout(() => {
        container.scrollTop = scrollVal;
      }, 50);
    }

    const handleScroll = () => {
      if (
        container.scrollTop > 0 ||
        container.scrollHeight > container.clientHeight
      ) {
        sessionStorage.setItem(
          "super-sidebar-scroll",
          container.scrollTop.toString(),
        );
      }
    };

    container.addEventListener("scroll", handleScroll);
    return () => {
      container.removeEventListener("scroll", handleScroll);
      if (timer) clearTimeout(timer);
    };
  }, []);

  const [searchQuery, setSearchQuery] = useState("");

  // Super Admins see the menu as arranged in Settings → Sidebar. The last
  // layout is cached so the menu does not jump while the server answers.
  const isSuperAdmin = user?.role === "super_admin";
  const [sidebarLayout, setSidebarLayout] = useState(() => (isSuperAdmin ? cachedSidebarLayout() : null));
  useEffect(() => {
    if (!isSuperAdmin) return undefined;
    let alive = true;
    apiRequest("/super-admin/settings/sidebar-layout", { auth: true, silentError: true })
      .then((layout) => { if (alive) { setSidebarLayout(layout || null); rememberSidebarLayout(layout || null); } })
      .catch(() => {});
    const onChange = (e) => setSidebarLayout(e.detail || null);
    window.addEventListener(LAYOUT_EVENT, onChange);
    return () => { alive = false; window.removeEventListener(LAYOUT_EVENT, onChange); };
  }, [isSuperAdmin]);

  // An ASM's role-scoped access to this panel (not a separate portal — see
  // App.jsx's route guard) shows only what they can actually do, all scoped
  // server-side to their own zone (city). Everything else below this array
  // is the full super-admin nav and never renders for an ASM.
  const asmMenuSections = [
    { type: "link", label: "Dashboard", path: "/super-admin/zone-dashboard", icon: <LayoutDashboard size={18} /> },
    { type: "header", label: "MY AREA" },
    { type: "link", label: "Bookings", path: "/super-admin/requests", icon: <ClipboardList size={18} /> },
    { type: "link", label: "Brand Jobs (B2B)", path: "/super-admin/requests?mode=B2B2C", icon: <ClipboardList size={18} /> },
    { type: "link", label: "Job Assignment", path: "/super-admin/assignment", icon: <ClipboardCheck size={18} /> },
    { type: "link", label: "Live Tracking", path: "/super-admin/tracking", icon: <MapPin size={18} /> },
    { type: "header", label: "SERVICE PARTNER MANAGEMENT" },
    { type: "link", label: "All Service Partners", path: "/super-admin/service-partners", icon: <Users size={18} /> },
    { type: "link", label: "Pending Applications", path: "/super-admin/service-partners?tab=pending", icon: <Clock size={18} />, badgeKey: "pendingServiceProviders" },
    { type: "link", label: "Active Partners", path: "/super-admin/service-partners?tab=active", icon: <UserCheck size={18} /> },
    { type: "link", label: "Inactive Partners", path: "/super-admin/service-partners?tab=inactive", icon: <UserX size={18} /> },
    { type: "link", label: "Rejected Applications", path: "/super-admin/service-partners?tab=rejected", icon: <XCircle size={18} /> },
    { type: "link", label: "E-KYC Pending & Follow-ups", path: "/super-admin/service-partners?tab=incomplete", icon: <Headphones size={18} />, badgeKey: "ekycFollowUps" },
    { type: "link", label: "City Change Requests", path: "/super-admin/city-change-requests", icon: <RefreshCw size={18} />, badgeKey: "pendingCityChanges" },
    { type: "header", label: "ACCOUNT" },
    { type: "link", label: "My Profile", path: "/super-admin/profile", icon: <User size={18} /> },
  ];

  // The full Super Admin menu, arranged as saved in Settings → Sidebar
  // (see sidebarMenu.jsx); without a saved arrangement it is the default order.
  const fullMenuSections = flattenSidebar(applySidebarLayout(sidebarLayout));

  // Onboarding executives: registered partners and E-KYC follow-up only.
  const executiveMenuSections = [
    { type: "header", label: "E-KYC ONBOARDING" },
    { type: "link", label: "My Partners", path: "/super-admin/service-partners?tab=incomplete&assignee=me", icon: <Headphones size={18} />, badgeKey: "assignedToMe" },
    { type: "link", label: "Follow-ups Due", path: "/super-admin/service-partners?tab=incomplete&followUp=due", icon: <Clock size={18} />, badgeKey: "ekycFollowUps" },
    { type: "link", label: "All E-KYC Pending", path: "/super-admin/service-partners?tab=incomplete", icon: <Users size={18} /> },
    { type: "header", label: "ACCOUNT" },
    { type: "link", label: "My Profile", path: "/super-admin/profile", icon: <User size={18} /> },
  ];
  const isSubAdmin = user?.role === "sub_admin";
  // A manager sees only the modules they are allowed, and no empty headings.
  const allowedAsmSections = asmMenuSections.filter((s) => s.type !== "link" || asmCanOpen(user, s.path)).filter((s, i, list) => s.type !== "header" || list[i + 1]?.type === "link");
  const allowedStaffSections = fullMenuSections
    .filter((s) => s.type !== "link" || staffCanOpen(user, s.path))
    .filter((s, i, list) => {
      if (s.type !== "header") return true;
      for (let j = i + 1; j < list.length; j += 1) {
        if (list[j].type === "header") return false;
        if (list[j].type === "link") return true;
      }
      return false;
    });
  const menuSections =
    user?.role === "onboarding_executive"
      ? executiveMenuSections
      : isAsm
        ? allowedAsmSections
        : isSubAdmin
          ? allowedStaffSections
          : fullMenuSections;

  // Filter sections by search query. Previously this dropped every header,
  // so a search for e.g. "banner" showed two identically-labeled "Banner
  // Customization" results with no way to tell the customer-app one from
  // the service-provider one apart — the section header carrying that
  // context was filtered out along with every other non-matching header.
  // Keeping each match's own header (once, right before its first match)
  // fixes that without changing the no-search view at all.
  const filteredSections =
    searchQuery.trim() === ""
      ? menuSections
      : (() => {
          const result = [];
          let pendingHeader = null;
          let headerIncluded = false;
          for (const item of menuSections) {
            if (item.type === "header") {
              pendingHeader = item;
              headerIncluded = false;
              continue;
            }
            if (
              item.type === "link" &&
              item.label.toLowerCase().includes(searchQuery.toLowerCase())
            ) {
              if (pendingHeader && !headerIncluded) {
                result.push(pendingHeader);
                headerIncluded = true;
              }
              result.push(item);
            }
          }
          return result;
        })();

  return (
    <>
      {isSidebarOpen && (
        <div
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px] z-30 lg:hidden"
          onClick={closeSidebar}
          aria-hidden="true"
        />
      )}
      <div
        className={`w-64 bg-[#F4F7FE] h-screen border-r border-[#E2E8F0] flex flex-col fixed left-0 top-0 z-40 lg:z-30 transition-transform duration-300 ease-in-out ${
          isSidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}>
      {/* Premium Logo Header */}
      <div className="p-4 border-b border-[#E2E8F0] bg-white flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src={logo}
              alt="Nigam Care Logo"
              className="h-9 w-9 object-contain"
            />
            <div>
              <div className="flex items-center">
                <span className="text-base font-extrabold text-[#0D47A1] tracking-tight">
                  NIGAM
                </span>
                <span className="text-base font-extrabold text-[#FFB300] tracking-tight ml-1">
                  CARE
                </span>
              </div>
              <p className="text-[10px] text-[#64748B] font-bold tracking-wider leading-none mt-0.5">
                {isAsm ? "AREA SERVICE MANAGER" : "SUPER ADMIN"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeSidebar}
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors"
            aria-label="Close sidebar"
          >
            <X size={18} />
          </button>
        </div>

        {/* Sidebar Navigation Search Bar */}
        <div className="relative w-full">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search menu sections..."
            className="w-full pl-9 pr-3 py-1.5 bg-slate-100 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#0D47A1] focus:ring-1 focus:ring-[#0D47A1] transition-all"
          />
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 hover:text-slate-600">
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Navigation Menu */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto py-4 space-y-1 scrollbar-thin scrollbar-thumb-slate-200">
        {filteredSections.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-slate-400 font-medium">
            No sections match "{searchQuery}"
          </div>
        ) : (
          filteredSections.map((item, idx) => {
            if (item.type === "header") {
              return (
                <div
                  key={idx}
                  className="px-6 pt-5 pb-1 text-[10px] font-black uppercase text-[#8A95A5] tracking-widest">
                  {item.label}
                </div>
              );
            }

            if (item.type === "collapsible") {
              const isAnySubActive = item.subItems.some(
                (sub) =>
                  location.pathname + location.search === sub.path ||
                  (sub.path.includes("categories") &&
                    location.pathname + location.search ===
                      "/super-admin/customer-app-customization"),
              );
              const isOpen = openSections[item.id];
              return (
                <div key={idx} className="flex flex-col">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenSections((prev) => ({
                        ...prev,
                        [item.id]: !prev[item.id],
                      }))
                    }
                    className={`flex items-center justify-between w-full mx-3 py-2 text-sm font-semibold transition-colors cursor-pointer text-left rounded-lg max-w-58 px-3 ${
                      isAnySubActive
                        ? "text-[#0D47A1] bg-[#E8F0FE]"
                        : "text-[#5F6368] hover:text-[#1E293B] hover:bg-[#EAEFF9]"
                    }`}>
                    <div className="flex items-center gap-3">
                      <span className="shrink-0">{item.icon}</span>
                      <span>{item.label}</span>
                    </div>
                    {isOpen ? (
                      <ChevronDown size={14} />
                    ) : (
                      <ChevronRight size={14} />
                    )}
                  </button>

                  {isOpen && (
                    <div className="flex flex-col pl-4 border-l border-slate-200 ml-8 mb-1 mt-1 gap-1">
                      {item.subItems.map((sub, sIdx) => {
                        const isSubActive =
                          location.pathname + location.search === sub.path ||
                          (sub.path.includes("categories") &&
                            location.pathname + location.search ===
                              "/super-admin/customer-app-customization");
                        return (
                          <NavLink
                            key={sIdx}
                            to={sub.path}
                            onClick={() => {
                              if (scrollContainerRef.current) {
                                sessionStorage.setItem(
                                  "super-sidebar-scroll",
                                  scrollContainerRef.current.scrollTop.toString(),
                                );
                              }
                            }}
                            className={`
                            pl-3 py-1.5 text-xs font-semibold rounded-md transition-colors block max-w-45
                            ${
                              isSubActive
                                ? "text-[#0D47A1] bg-[#E8F0FE] font-bold"
                                : "text-[#64748B] hover:text-[#1E293B] hover:bg-[#EAEFF9]"
                            }
                          `}>
                            {sub.label}
                          </NavLink>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            }

            // Default link item
            // "All Service Partners" stays unlit while one of its own tabs
            // (?tab=pending etc.) has a menu entry of its own.
            const tabHasOwnEntry = filteredSections.some((other) => other.type === "link" && other.path.includes("?") && location.pathname + location.search === other.path);
            const isLinkActive = item.path.includes("?")
              ? location.pathname + location.search === item.path
              : (location.pathname === item.path && !tabHasOwnEntry) || location.pathname.startsWith(`${item.path}/`); // detail pages keep their section lit
            const badgeCount = item.badgeKey ? badgeCounts[item.badgeKey] : 0;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={() => {
                  if (scrollContainerRef.current) {
                    sessionStorage.setItem(
                      "super-sidebar-scroll",
                      scrollContainerRef.current.scrollTop.toString(),
                    );
                  }
                }}
                className={`
                flex items-center gap-3 mx-3 px-3 py-2 text-sm font-semibold rounded-lg transition-colors max-w-58
                ${
                  isLinkActive
                    ? "text-[#0D47A1] bg-[#E8F0FE]"
                    : "text-[#5F6368] hover:text-[#1E293B] hover:bg-[#EAEFF9]"
                }
              `}>
                <span className="shrink-0">{item.icon || (item.Icon && <item.Icon size={18} />)}</span>
                <span className="truncate flex-1">{item.label}</span>
                {badgeCount > 0 && (
                  <span
                    className="shrink-0 min-w-4.5 h-4.5 px-1 rounded-full bg-amber-500 text-white text-[10px] font-black flex items-center justify-center animate-pulse"
                    title={`${badgeCount} needs your attention`}>
                    {badgeCount > 99 ? "99+" : badgeCount}
                  </span>
                )}
              </NavLink>
            );
          })
        )}
      </div>

      {/* Profile Box Footer with popup options */}
      <div className="relative p-4 border-t border-[#E2E8F0] bg-white">
        {isProfileMenuOpen && (
          <div className="absolute bottom-16 left-4 right-4 bg-white border border-[#E2E8F0] rounded-xl shadow-lg py-1.5 z-30 animate-in fade-in slide-in-from-bottom-2 duration-150">
            <button
              onClick={() => {
                setIsProfileMenuOpen(false);
                navigate(
                  isAsm ? "/super-admin/profile" : "/super-admin/settings",
                );
              }}
              className="w-full text-left px-4 py-2 text-xs text-[#1E293B] hover:bg-[#F8FAFC] transition-colors font-semibold">
              {isAsm ? "My Profile" : "System Settings"}
            </button>
            <button
              onClick={() => {
                setIsProfileMenuOpen(false);
                setShowLogoutConfirm(true);
              }}
              className="w-full text-left px-4 py-2 text-xs text-red-600 hover:bg-red-50 transition-colors font-semibold border-t border-[#F1F5F9]">
              Logout
            </button>
          </div>
        )}
        <div
          onClick={() => setIsProfileMenuOpen((prev) => !prev)}
          className="flex items-center justify-between p-2 rounded-lg hover:bg-slate-100 cursor-pointer transition-colors">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 bg-[#0D47A1] text-white rounded-full flex items-center justify-center font-bold text-xs select-none shrink-0">
              {user?.name
                ? user.name
                    .split(" ")
                    .map((p) => p[0])
                    .join("")
                    .toUpperCase()
                    .slice(0, 2)
                : "SA"}
            </div>
            <div className="truncate min-w-0 leading-tight">
              <p className="text-xs font-bold text-[#1E293B] truncate">
                {user?.name || "Super Admin"}
              </p>
              <p className="text-[10px] text-[#64748B] truncate">
                {user?.email || user?.phone || "superadmin@ncc.com"}
              </p>
            </div>
          </div>
          <ChevronDown
            size={14}
            className={`text-[#64748B] shrink-0 transition-transform duration-200 ${isProfileMenuOpen ? "rotate-180" : ""}`}
          />
        </div>
      </div>

      {/* Logout Confirmation Modal Overlay rendered via Portal */}
      {showLogoutConfirm &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            onClick={() => setShowLogoutConfirm(false)}
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-6 z-[9999] animate-fade-in text-slate-800">
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white border border-slate-100 rounded-[28px] p-6 max-w-xs w-full flex flex-col items-center text-center gap-4 shadow-2xl">
              <div className="w-12 h-12 bg-red-50 text-red-600 rounded-full flex items-center justify-center">
                <LogOut className="h-5 w-5 text-red-600" />
              </div>
              <div>
                <h4 className="text-sm font-black text-slate-900 mb-1">
                  Log Out
                </h4>
                <p className="text-[11px] text-slate-500 font-semibold leading-normal">
                  Are you sure you want to log out of your account?
                </p>
              </div>
              <div className="flex gap-2.5 w-full mt-2">
                <button
                  onClick={() => setShowLogoutConfirm(false)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10.5px] font-black py-2.5 rounded-xl transition-colors cursor-pointer">
                  Cancel
                </button>
                <button
                  onClick={async () => {
                    setShowLogoutConfirm(false);
                    await logout();
                    navigate("/super-admin/login");
                  }}
                  className="flex-1 bg-red-600 hover:bg-red-700 text-white text-[10.5px] font-black py-2.5 rounded-xl transition-colors cursor-pointer shadow-sm">
                  Yes, Log Out
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
      </div>
    </>
  );
};

export default Sidebar;

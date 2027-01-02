// The Super Admin sidebar menu: categories in their default order, each with its
// links. Super Admins can rearrange it in Settings → Sidebar (move any link to
// any category, rename, reorder, add categories); that layout is saved on the
// server and applied with applySidebarLayout(). A link added here later still
// shows up even in a saved layout, in its default category.
import {
  LayoutDashboard, Users, UserCheck, UserX, XCircle, Building, ClipboardList, UserPlus, MapPin, Package, Truck,
  AlertTriangle, Headphones, UserCog, Bell, Lock, Settings, Clock, Shield, CheckCircle, Video, Megaphone, TrendingUp,
  FileText, LayoutGrid, ListOrdered, Wrench, DollarSign, Image, Coins, Ticket, Award, RefreshCw, Star, Layers, ClipboardCheck,
  Percent, Wallet, BarChart3,
} from 'lucide-react';

const link = (label, path, Icon, badgeKey) => ({ label, path, Icon, ...(badgeKey ? { badgeKey } : {}) });

export const DEFAULT_SIDEBAR = [
  { id: 'top', label: '', items: [link('Dashboard', '/super-admin/dashboard', LayoutDashboard)] },
  { id: 'operations', label: 'OPERATIONS', items: [
    link('Service Requests', '/super-admin/requests', ClipboardList),
    link('Job Assignment', '/super-admin/assignment', ClipboardCheck),
    link('Live Tracking', '/super-admin/tracking', MapPin),
    link('Escalations', '/super-admin/complaints', AlertTriangle),
    link('Escalation Desk', '/super-admin/escalation-desk', Headphones),
  ] },
  { id: 'partners', label: 'SERVICE PARTNER MANAGEMENT', items: [
    link('All Service Partners', '/super-admin/service-partners', Users),
    link('Pending Applications', '/super-admin/service-partners?tab=pending', Clock, 'pendingServiceProviders'),
    link('Active Partners', '/super-admin/service-partners?tab=active', UserCheck),
    link('Inactive Partners', '/super-admin/service-partners?tab=inactive', UserX),
    link('Rejected Applications', '/super-admin/service-partners?tab=rejected', XCircle),
    link('E-KYC Pending & Follow-ups', '/super-admin/service-partners?tab=incomplete', Headphones, 'ekycFollowUps'),
    link('Onboarding Executives', '/super-admin/onboarding-executives', UserCog),
    link('City Change Requests', '/super-admin/city-change-requests', RefreshCw, 'pendingCityChanges'),
    link('ASM Management', '/super-admin/asm', Users),
    link('Partner Growth & Welfare', '/super-admin/partner-growth', Award),
    link('Partner Kit Catalog', '/super-admin/provider-kits', Package),
    link('Kit Payments & Delivery', '/super-admin/provider-kit-orders', Truck),
    link('Joining Kit Orders', '/super-admin/joining-kit-orders', Package),
    link('Payouts & Advance', '/super-admin/settings?tab=commission', Coins),
  ] },
  { id: 'catalogue', label: 'CATALOGUE & STORE', items: [
    link('Master Catalogue', '/super-admin/service-catalog', LayoutGrid),
    link('Categories & Brands', '/super-admin/product-categories', Layers),
    link('NCC Products', '/super-admin/products', Package),
    link('Orders & Returns', '/super-admin/orders', Truck),
  ] },
  { id: 'spareparts', label: 'SPARE PARTS & INVENTORY', items: [
    link('Catalogue & Stock', '/super-admin/inventory', Package),
    link('Categories & Subcategories', '/super-admin/inventory?tab=subcategories', Layers),
    link('Incentive Slabs', '/super-admin/inventory?tab=incentives', Percent),
    link('Deposits & Limits', '/super-admin/inventory?tab=deposits', Wallet),
    link('Stock Orders & Dispatch', '/super-admin/inventory?tab=orders', Truck),
    link('Reports & Wallet', '/super-admin/inventory?tab=reports', BarChart3),
    link('Part Requests', '/super-admin/part-requests', Wrench),
  ] },
  // AMC is its own section, separate from NCC Shield (client Buy Section brief).
  { id: 'amc', label: 'AMC', items: [
    link('AMC Orders & Visits', '/super-admin/amc/orders', ClipboardList, 'amcRefunds'),
    link('AMC Plans', '/super-admin/amc/plans', Award),
  ] },
  { id: 'plans', label: 'NCC SHIELD & CLAIMS', items: [
    link('NCC Shield Plans', '/super-admin/plans?tab=warranty', Shield),
    link('NCC Shield Verification', '/super-admin/warranty-verification', CheckCircle),
    link('Parts Claims', '/super-admin/warranty', Shield),
  ] },
  { id: 'customer-app', label: 'CUSTOMER APP', items: [
    link('Customers', '/super-admin/users', Users),
    link('Home Layout', '/super-admin/customer-app-customization?tab=layout', ListOrdered),
    link('Category Customization', '/super-admin/customer-app-customization?tab=categories', LayoutGrid),
    link('Home Page Banners', '/super-admin/customer-app-customization?tab=banners', Image),
    link('Brands & Offers', '/super-admin/customer-app-customization?tab=brands', Building),
    link('Most Booked Services', '/super-admin/customer-app-customization?tab=mostbooked', TrendingUp),
    link('Appliance Repair & Service', '/super-admin/customer-app-customization?tab=applianceservices', Wrench),
    link('Stories Customization', '/super-admin/customer-app-customization?tab=stories', FileText),
    link('Reviews Customization', '/super-admin/reviews-customization', Star),
  ] },
  { id: 'partner-app', label: 'PARTNER APP', items: [
    link('Partner App Banners', '/super-admin/service-provider-app-customization?tab=banners', Image),
    link('Partner Training & Videos', '/super-admin/service-provider-app-customization?tab=training', Video),
    link('Partner Announcements', '/super-admin/service-provider-app-customization?tab=announcements', Bell),
    link('Partner Skills & Certs', '/super-admin/service-provider-app-customization?tab=skills', Award),
    link('Partner App Settings', '/super-admin/service-provider-app-customization?tab=settings', Settings),
  ] },
  { id: 'marketing', label: 'MARKETING & REWARDS', items: [
    link('Push Notifications', '/super-admin/notifications', Bell),
    link('Advertisements', '/super-admin/advertisements', Megaphone),
    link('Rewards Program & Spin Wheel', '/super-admin/loyalty-program?tab=rewards', Coins),
    link('Referrals Program', '/super-admin/loyalty-program?tab=referrals', Users),
    link('Coupon Codes', '/super-admin/loyalty-program?tab=coupons', Ticket),
  ] },
  { id: 'brands', label: 'BRANDS PANEL', items: [
    link('Brand Partners', '/super-admin/brands', Building),
    link('Brand Administrators', '/super-admin/brand-administrators', UserPlus),
    link('Brand Rates', '/super-admin/brand-rates', DollarSign),
  ] },
  { id: 'warranty', label: 'PARTNER WARRANTY', items: [
    link('Brand Tickets', '/super-admin/partner-warranty/claims', ClipboardList, 'warrantyNoPartner'),
    link('Warranty SLA', '/super-admin/partner-warranty/sla', Clock),
    link('Warranty Catalogue', '/super-admin/partner-warranty/catalogue', Layers),
    link('Partner Eligibility', '/super-admin/partner-warranty/partners', UserCheck),
    link('B2B2C Payouts', '/super-admin/partner-warranty/payouts', DollarSign),
    link('Brand Webhook Log', '/super-admin/partner-warranty/webhooks', RefreshCw),
  ] },
  { id: 'finance', label: 'FINANCE', items: [
    link('Revenue Dashboard', '/super-admin/revenue', TrendingUp),
    link('Partner Payouts', '/super-admin/partner-payouts', Wallet),
    link('Invoices & GST', '/super-admin/billing', FileText),
    link('Brand Billing', '/super-admin/brand-billing', FileText),
    link('Transactions', '/super-admin/transactions', DollarSign),
  ] },
  { id: 'system', label: 'SYSTEM', items: [
    link('Roles & Permissions', '/super-admin/roles', Lock),
    link('Cities & Territories', '/super-admin/cities', MapPin),
    link('CMS & Pages', '/super-admin/cms', FileText),
    link('Audit Logs', '/super-admin/logs', Clock),
    link('Settings', '/super-admin/settings', Settings),
  ] },
];

/**
 * The menu as arranged by the saved layout. Links the layout does not know
 * (added to the app later) go to their default category; links that no longer
 * exist are dropped; a category the layout removed is recreated only when a
 * new link needs it.
 */
export function applySidebarLayout(layout, defaults = DEFAULT_SIDEBAR) {
  if (!layout?.sections?.length) return defaults;
  const known = new Map(defaults.flatMap((s) => s.items.map((i) => [i.path, { item: i, home: s }])));
  const placed = new Set();
  const sections = layout.sections.map((s) => ({
    id: s.id,
    label: s.label || '',
    items: (s.items || []).filter((p) => known.has(p) && !placed.has(p) && placed.add(p)).map((p) => known.get(p).item),
  }));
  for (const [path, { item, home }] of known) {
    if (placed.has(path)) continue;
    let section = sections.find((s) => s.id === home.id);
    if (!section) { section = { id: home.id, label: home.label, items: [] }; sections.push(section); }
    section.items.push(item);
  }
  return sections;
}

/** The saveable form of an arranged menu. */
export const toLayout = (sections) => ({ sections: sections.map((s) => ({ id: s.id, label: s.label.trim(), items: s.items.map((i) => i.path) })) });

/** Header + link rows, as the sidebar renders them. Empty categories are not shown. */
export const flattenSidebar = (sections) => sections.flatMap((s) => (s.items.length ? [...(s.label ? [{ type: 'header', label: s.label }] : []), ...s.items.map((i) => ({ type: 'link', ...i }))] : []));

// The sidebar shows the last saved layout at once, then refreshes it from the server.
const CACHE_KEY = 'ncc_admin_sidebar_layout';
export const LAYOUT_EVENT = 'ncc:admin-sidebar-layout';
export function cachedSidebarLayout() {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch { return null; }
}
export function rememberSidebarLayout(layout) {
  try { if (layout) localStorage.setItem(CACHE_KEY, JSON.stringify(layout)); else localStorage.removeItem(CACHE_KEY); } catch { /* storage full or blocked */ }
  window.dispatchEvent(new CustomEvent(LAYOUT_EVENT, { detail: layout }));
}

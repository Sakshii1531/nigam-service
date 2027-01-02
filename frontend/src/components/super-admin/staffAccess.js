// Sidebar-matched RBAC helper for internal staff (`sub_admin`) accounts.
// Kept 1:1 with backend/src/modules/super-admin/adminPermissions.js and
// frontend/src/components/super-admin/sidebarMenu.jsx (all 74 links covered).
// Non-sub_admin roles (super_admin, asm, etc.) always return true.

export const STAFF_PAGES = [
  // Overview
  { path: '/super-admin/dashboard', key: 'dashboard' },
  // Operations
  { path: '/super-admin/requests', key: 'requests' },
  { path: '/super-admin/assignment', key: 'assignment' },
  { path: '/super-admin/tracking', key: 'tracking' },
  { path: '/super-admin/complaints', key: 'complaints' },
  { path: '/super-admin/escalation-desk', key: 'escalation_desk' },
  // Service Partner Management (exact ?tab= matches BEFORE base /service-partners)
  { path: '/super-admin/service-partners?tab=pending', key: 'sp_pending' },
  { path: '/super-admin/pending-service-providers', key: 'sp_pending' },
  { path: '/super-admin/service-partners?tab=active', key: 'sp_active' },
  { path: '/super-admin/service-partners?tab=inactive', key: 'sp_inactive' },
  { path: '/super-admin/service-partners?tab=rejected', key: 'sp_rejected' },
  { path: '/super-admin/service-partners?tab=incomplete', key: 'sp_incomplete' },
  { path: '/super-admin/onboarding-executives', key: 'sp_onboarding' },
  { path: '/super-admin/city-change-requests', key: 'sp_city_req' },
  { path: '/super-admin/asm', key: 'asm_mgmt' },
  { path: '/super-admin/partner-growth', key: 'partner_growth' },
  { path: '/super-admin/provider-kits', key: 'provider_kits' },
  { path: '/super-admin/provider-kit-orders', key: 'provider_kit_orders' },
  { path: '/super-admin/joining-kit-orders', key: 'joining_kit_orders' },
  { path: '/super-admin/settings?tab=commission', key: 'payouts_advance' },
  { path: '/super-admin/service-partners', key: 'sp_all' },
  { path: '/super-admin/service-providers', key: 'sp_all' },
  // Catalogue & Store
  { path: '/super-admin/service-catalog', key: 'master_cat' },
  { path: '/super-admin/product-categories', key: 'prod_cats' },
  { path: '/super-admin/products', key: 'products' },
  { path: '/super-admin/orders', key: 'store_orders' },
  // Spare Parts & Inventory (exact ?tab= matches BEFORE base /inventory)
  { path: '/super-admin/inventory?tab=subcategories', key: 'inv_subcats' },
  { path: '/super-admin/inventory?tab=incentives', key: 'inv_incentives' },
  { path: '/super-admin/inventory?tab=deposits', key: 'inv_deposits' },
  { path: '/super-admin/inventory?tab=orders', key: 'inv_orders' },
  { path: '/super-admin/inventory?tab=reports', key: 'inv_reports' },
  { path: '/super-admin/inventory', key: 'inv_catalogue' },
  { path: '/super-admin/part-requests', key: 'part_requests' },
  // AMC
  { path: '/super-admin/amc/orders', key: 'amc_orders' },
  { path: '/super-admin/amc/plans', key: 'amc_plans' },
  // NCC Shield & Claims
  { path: '/super-admin/plans?tab=warranty', key: 'shield_plans' },
  { path: '/super-admin/plans', key: 'shield_plans' },
  { path: '/super-admin/warranty-verification', key: 'shield_verify' },
  { path: '/super-admin/warranty', key: 'parts_claims' },
  { path: '/super-admin/claims', key: 'parts_claims' },
  // Customer App
  { path: '/super-admin/users', key: 'customers' },
  { path: '/super-admin/customer-app-customization?tab=layout', key: 'cust_home_layout' },
  { path: '/super-admin/customer-app-customization?tab=categories', key: 'cust_categories' },
  { path: '/super-admin/customer-app-customization?tab=banners', key: 'cust_banners' },
  { path: '/super-admin/customer-app-customization?tab=brands', key: 'cust_brands' },
  { path: '/super-admin/customer-app-customization?tab=mostbooked', key: 'cust_mostbooked' },
  { path: '/super-admin/customer-app-customization?tab=applianceservices', key: 'cust_appliances' },
  { path: '/super-admin/customer-app-customization?tab=stories', key: 'cust_stories' },
  { path: '/super-admin/reviews-customization', key: 'cust_reviews' },
  // Partner App
  { path: '/super-admin/service-provider-app-customization?tab=banners', key: 'partner_banners' },
  { path: '/super-admin/service-provider-app-customization?tab=training', key: 'partner_training' },
  { path: '/super-admin/service-provider-app-customization?tab=announcements', key: 'partner_announcements' },
  { path: '/super-admin/service-provider-app-customization?tab=skills', key: 'partner_skills' },
  { path: '/super-admin/service-provider-app-customization?tab=settings', key: 'partner_settings' },
  // Marketing & Rewards
  { path: '/super-admin/notifications', key: 'push_notifications' },
  { path: '/super-admin/advertisements', key: 'mkt_ads' },
  { path: '/super-admin/loyalty-program?tab=rewards', key: 'mkt_rewards' },
  { path: '/super-admin/loyalty-program?tab=referrals', key: 'mkt_referrals' },
  { path: '/super-admin/loyalty-program?tab=coupons', key: 'mkt_coupons' },
  // Brands Panel
  { path: '/super-admin/brands', key: 'brands' },
  { path: '/super-admin/brand-administrators', key: 'brand_admins' },
  { path: '/super-admin/brand-rates', key: 'brand_rates' },
  // Partner Warranty
  { path: '/super-admin/partner-warranty/claims', key: 'warranty_tickets' },
  { path: '/super-admin/partner-warranty/sla', key: 'warranty_sla' },
  { path: '/super-admin/partner-warranty/catalogue', key: 'warranty_catalogue' },
  { path: '/super-admin/partner-warranty/partners', key: 'warranty_partners' },
  { path: '/super-admin/partner-warranty/payouts', key: 'b2b2c_payouts' },
  { path: '/super-admin/partner-warranty/webhooks', key: 'warranty_webhooks' },
  // Finance
  { path: '/super-admin/revenue', key: 'revenue' },
  { path: '/super-admin/partner-payouts', key: 'partner_payouts' },
  { path: '/super-admin/billing', key: 'billing' },
  { path: '/super-admin/brand-billing', key: 'brand_billing' },
  { path: '/super-admin/transactions', key: 'transactions' },
  // System
  { path: '/super-admin/roles', key: 'roles' },
  { path: '/super-admin/cities', key: 'cities' },
  { path: '/super-admin/cms', key: 'cms' },
  { path: '/super-admin/logs', key: 'logs' },
  { path: '/super-admin/settings', key: 'settings' },
];

// Personal account pages ONLY.
// NOTE: `/super-admin/notifications` (Marketing Broadcast composer) is NOT always-allowed;
// only `/super-admin/notifications?tab=inbox` (the bell icon's personal inbox) is always open.
const ALWAYS_ALLOWED = ['/super-admin/profile', '/super-admin/change-password'];

const FALLBACK_KEY_GROUPS = {
  '/super-admin/service-partners': ['sp_all', 'sp_pending', 'sp_active', 'sp_inactive', 'sp_rejected', 'sp_incomplete', 'sp_onboarding'],
  '/super-admin/inventory': ['inv_catalogue', 'inv_subcats', 'inv_incentives', 'inv_deposits', 'inv_orders', 'inv_reports'],
  '/super-admin/customer-app-customization': ['cust_home_layout', 'cust_categories', 'cust_banners', 'cust_brands', 'cust_mostbooked', 'cust_appliances', 'cust_stories'],
  '/super-admin/service-provider-app-customization': ['partner_banners', 'partner_training', 'partner_announcements', 'partner_skills', 'partner_settings'],
  '/super-admin/loyalty-program': ['mkt_rewards', 'mkt_referrals', 'mkt_coupons'],
  '/super-admin/provider-kits': ['provider_kits', 'sp_onboarding'],
  '/super-admin/provider-kit-orders': ['provider_kit_orders', 'sp_onboarding'],
};

function hasPagePermission(user, pageKey) {
  const perms = user?.permissions || [];
  return perms.includes(`${pageKey}:view`) || perms.includes(`${pageKey}:manage`);
}

export function staffCanOpen(user, fullPath = '') {
  if (user?.role !== 'sub_admin') return true;
  const cleanFull = String(fullPath || '');
  const [pathname, queryStr = ''] = cleanFull.split('?');

  if (ALWAYS_ALLOWED.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return true;

  // Personal notification inbox only (linked from the topbar bell icon).
  // Marketing Push Notifications (/super-admin/notifications without ?tab=inbox)
  // requires explicit `push_notifications` permission.
  if (pathname === '/super-admin/notifications') {
    const params = new URLSearchParams(queryStr);
    if (params.get('tab') === 'inbox') return true;
    return hasPagePermission(user, 'push_notifications');
  }

  // Exact query-string match first (e.g. /super-admin/inventory?tab=deposits)
  const exact = STAFF_PAGES.find((p) => p.path === cleanFull);
  if (exact) {
    if (hasPagePermission(user, exact.key)) return true;
    // Preserve backward compatibility for existing sp_onboarding holders on kit routes.
    if (FALLBACK_KEY_GROUPS[pathname]?.some((k) => hasPagePermission(user, k))) {
      return !queryStr;
    }
    if (exact.path === '/super-admin/provider-kits' || exact.path === '/super-admin/provider-kit-orders') {
      return hasPagePermission(user, 'sp_onboarding');
    }
    return false;
  }

  // Grouped base pages open when ANY sub-tab is allowed.
  if (!queryStr && FALLBACK_KEY_GROUPS[pathname]) {
    return FALLBACK_KEY_GROUPS[pathname].some((k) => hasPagePermission(user, k));
  }

  // Prefix match for detail routes (e.g. /super-admin/service-partners/:id, /super-admin/amc/orders/:id)
  const byPath = STAFF_PAGES.find((p) => {
    if (p.path.includes('?')) return false;
    return pathname === p.path || pathname.startsWith(`${p.path}/`);
  });
  if (byPath) {
    if (hasPagePermission(user, byPath.key)) return true;
    if (FALLBACK_KEY_GROUPS[byPath.path]?.some((k) => hasPagePermission(user, k))) return true;
  }

  return false;
}

export function firstAllowedStaffRoute(user) {
  for (const p of STAFF_PAGES) {
    if (hasPagePermission(user, p.key)) return p.path;
  }
  return '/super-admin/profile';
}

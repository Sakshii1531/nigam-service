// Sidebar-matched RBAC helper for internal staff (`sub_admin`) accounts.
// Mirrors asmAccess.js: non-sub_admin roles always return true.

const STAFF_PAGES = [
  // Operations
  { path: '/super-admin/requests', key: 'requests' },
  { path: '/super-admin/assignment', key: 'assignment' },
  { path: '/super-admin/tracking', key: 'tracking' },
  { path: '/super-admin/complaints', key: 'complaints' },
  { path: '/super-admin/escalation-desk', key: 'escalation_desk' },
  // Service Partners
  { path: '/super-admin/service-partners?tab=pending', key: 'sp_pending' },
  { path: '/super-admin/pending-service-providers', key: 'sp_pending' },
  { path: '/super-admin/onboarding-executives', key: 'sp_onboarding' },
  { path: '/super-admin/joining-kit-orders', key: 'joining_kit_orders' },
  { path: '/super-admin/provider-kits', key: 'sp_onboarding' },
  { path: '/super-admin/provider-kit-orders', key: 'sp_onboarding' },
  { path: '/super-admin/city-change-requests', key: 'sp_city_req' },
  { path: '/super-admin/service-partners', key: 'sp_all' },
  { path: '/super-admin/service-providers', key: 'sp_all' },
  // Spare Parts & Inventory
  { path: '/super-admin/inventory?tab=subcategories', key: 'inv_subcats' },
  { path: '/super-admin/inventory?tab=incentives', key: 'inv_incentives' },
  { path: '/super-admin/inventory?tab=deposits', key: 'inv_deposits' },
  { path: '/super-admin/inventory?tab=orders', key: 'inv_orders' },
  { path: '/super-admin/inventory?tab=reports', key: 'inv_reports' },
  { path: '/super-admin/inventory', key: 'inv_catalogue' },
  { path: '/super-admin/part-requests', key: 'part_requests' },
  // Catalogue & Store
  { path: '/super-admin/service-catalog', key: 'master_cat' },
  { path: '/super-admin/product-categories', key: 'prod_cats' },
  { path: '/super-admin/products', key: 'products' },
  { path: '/super-admin/orders', key: 'store_orders' },
  // NCC Shield & AMC
  { path: '/super-admin/plans', key: 'shield_plans' },
  { path: '/super-admin/claims', key: 'parts_claims' },
  { path: '/super-admin/amc/orders', key: 'amc_orders' },
  { path: '/super-admin/amc/plans', key: 'amc_plans' },
  // Brands & Warranty
  { path: '/super-admin/brands', key: 'brands' },
  { path: '/super-admin/brand-administrators', key: 'brand_admins' },
  { path: '/super-admin/brand-rates', key: 'brand_rates' },
  { path: '/super-admin/partner-warranty/claims', key: 'warranty_tickets' },
  // Finance
  { path: '/super-admin/revenue', key: 'revenue' },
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

const ALWAYS_ALLOWED = ['/super-admin/profile', '/super-admin/notifications', '/super-admin/change-password'];

function hasPagePermission(user, pageKey) {
  const perms = user?.permissions || [];
  return perms.includes(`${pageKey}:view`) || perms.includes(`${pageKey}:manage`);
}

export function staffCanOpen(user, fullPath = '') {
  if (user?.role !== 'sub_admin') return true;
  const cleanFull = String(fullPath || '');
  const pathname = cleanFull.split('?')[0];
  if (ALWAYS_ALLOWED.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return true;

  // Exact query-string match first (e.g. /super-admin/inventory?tab=deposits)
  const exact = STAFF_PAGES.find((p) => p.path === cleanFull);
  if (exact) return hasPagePermission(user, exact.key);

  // Special case: /super-admin/inventory without specific ?tab= opens if ANY inventory tab is allowed
  if (pathname === '/super-admin/inventory' || pathname.startsWith('/super-admin/inventory/')) {
    return ['inv_catalogue', 'inv_subcats', 'inv_incentives', 'inv_deposits', 'inv_orders', 'inv_reports']
      .some((k) => hasPagePermission(user, k));
  }

  // Fallback prefix match by pathname
  const byPath = STAFF_PAGES.find((p) => {
    const base = p.path.split('?')[0];
    return pathname === base || pathname.startsWith(`${base}/`);
  });
  return Boolean(byPath) && hasPagePermission(user, byPath.key);
}

export function firstAllowedStaffRoute(user) {
  for (const p of STAFF_PAGES) {
    if (hasPagePermission(user, p.key)) return p.path;
  }
  return '/super-admin/profile';
}

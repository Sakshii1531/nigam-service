// Single source of truth for Super Admin sidebar-matched RBAC permissions.
// Each page maps to `<key>:view` and (when editable) `<key>:manage`.
// Used by seedAdminPermissions.js, requireAdminAccess(), platformRole.routes.js,
// and the Roles & Staff Access UI.

export const ADMIN_PERMISSION_SECTIONS = Object.freeze([
  {
    id: 'ops',
    title: 'Operations',
    pages: [
      { key: 'requests', label: 'Service Requests', path: '/super-admin/requests', manageLabel: 'Manage' },
      { key: 'assignment', label: 'Job Assignment', path: '/super-admin/assignment', manageLabel: 'Assign' },
      { key: 'tracking', label: 'Live Tracking', path: '/super-admin/tracking', manageLabel: null },
      { key: 'complaints', label: 'Escalations', path: '/super-admin/complaints', manageLabel: 'Manage' },
      { key: 'escalation_desk', label: 'Escalation Desk', path: '/super-admin/escalation-desk', manageLabel: 'Manage' },
    ],
  },
  {
    id: 'partners',
    title: 'Service Partners',
    pages: [
      { key: 'sp_all', label: 'All Service Partners', path: '/super-admin/service-partners', manageLabel: 'Manage' },
      { key: 'sp_pending', label: 'Pending Applications', path: '/super-admin/pending-service-providers', manageLabel: 'Approve' },
      { key: 'sp_onboarding', label: 'Onboarding Executives', path: '/super-admin/onboarding-executives', manageLabel: 'Manage' },
      { key: 'joining_kit_orders', label: 'Joining Kit Orders', path: '/super-admin/joining-kit-orders', manageLabel: 'Fulfill' },
      { key: 'sp_city_req', label: 'City Change Requests', path: '/super-admin/city-change-requests', manageLabel: 'Approve' },
    ],
  },
  {
    id: 'spareparts',
    title: 'Spare Parts & Inventory',
    pages: [
      { key: 'inv_catalogue', label: 'Catalogue & Stock', path: '/super-admin/inventory', manageLabel: 'Edit' },
      { key: 'inv_subcats', label: 'Categories & Subcategories', path: '/super-admin/inventory?tab=subcategories', manageLabel: 'Manage' },
      { key: 'inv_incentives', label: 'Incentive Slabs', path: '/super-admin/inventory?tab=incentives', manageLabel: 'Edit' },
      { key: 'inv_deposits', label: 'Deposits & Limits', path: '/super-admin/inventory?tab=deposits', manageLabel: 'Approve' },
      { key: 'inv_orders', label: 'Stock Orders & Dispatch', path: '/super-admin/inventory?tab=orders', manageLabel: 'Dispatch' },
      { key: 'inv_reports', label: 'Reports & Wallet', path: '/super-admin/inventory?tab=reports', manageLabel: null },
      { key: 'part_requests', label: 'Part Requests', path: '/super-admin/part-requests', manageLabel: 'Fulfill' },
    ],
  },
  {
    id: 'catalogue',
    title: 'Catalogue & Store',
    pages: [
      { key: 'master_cat', label: 'Master Catalogue', path: '/super-admin/service-catalog', manageLabel: 'Edit' },
      { key: 'prod_cats', label: 'Categories & Brands', path: '/super-admin/product-categories', manageLabel: 'Manage' },
      { key: 'products', label: 'NCC Products', path: '/super-admin/products', manageLabel: 'Edit' },
      { key: 'store_orders', label: 'Orders & Returns', path: '/super-admin/orders', manageLabel: 'Manage' },
    ],
  },
  {
    id: 'warranty',
    title: 'NCC Shield & AMC',
    pages: [
      { key: 'shield_plans', label: 'NCC Shield Plans', path: '/super-admin/plans', manageLabel: 'Manage' },
      { key: 'parts_claims', label: 'Parts Claims', path: '/super-admin/claims', manageLabel: 'Approve' },
      { key: 'amc_orders', label: 'AMC Orders & Visits', path: '/super-admin/amc/orders', manageLabel: 'Manage' },
      { key: 'amc_plans', label: 'AMC Plans', path: '/super-admin/amc/plans', manageLabel: 'Manage' },
    ],
  },
  {
    id: 'brands',
    title: 'Brands & Warranty',
    pages: [
      { key: 'brands', label: 'Brand Partners', path: '/super-admin/brands', manageLabel: 'Manage' },
      { key: 'brand_admins', label: 'Brand Administrators', path: '/super-admin/brand-administrators', manageLabel: 'Manage' },
      { key: 'brand_rates', label: 'Brand Rates', path: '/super-admin/brand-rates', manageLabel: 'Edit' },
      { key: 'warranty_tickets', label: 'Brand Tickets', path: '/super-admin/partner-warranty/claims', manageLabel: 'Manage' },
    ],
  },
  {
    id: 'finance',
    title: 'Finance & Billing',
    pages: [
      { key: 'revenue', label: 'Revenue Dashboard', path: '/super-admin/revenue', manageLabel: null },
      { key: 'billing', label: 'Invoices & GST', path: '/super-admin/billing', manageLabel: 'Export' },
      { key: 'brand_billing', label: 'Brand Billing', path: '/super-admin/brand-billing', manageLabel: 'Export' },
      { key: 'transactions', label: 'Transactions', path: '/super-admin/transactions', manageLabel: 'Refund' },
    ],
  },
  {
    id: 'system',
    title: 'System & Roles',
    pages: [
      { key: 'roles', label: 'Roles & Permissions', path: '/super-admin/roles', manageLabel: 'Manage' },
      { key: 'cities', label: 'Cities & Territories', path: '/super-admin/cities', manageLabel: 'Manage' },
      { key: 'cms', label: 'CMS & Pages', path: '/super-admin/cms', manageLabel: 'Edit' },
      { key: 'logs', label: 'Audit Logs', path: '/super-admin/logs', manageLabel: null },
      { key: 'settings', label: 'Settings', path: '/super-admin/settings', manageLabel: 'Edit' },
    ],
  },
]);

export function listSeedAdminPermissions() {
  const out = [];
  for (const section of ADMIN_PERMISSION_SECTIONS) {
    for (const page of section.pages) {
      out.push({
        key: `${page.key}:view`,
        domain: section.id,
        scope: 'platform',
        description: `View ${page.label} (${section.title})`,
      });
      if (page.manageLabel) {
        out.push({
          key: `${page.key}:manage`,
          domain: section.id,
          scope: 'platform',
          description: `${page.manageLabel} ${page.label} (${section.title})`,
        });
      }
    }
  }
  return out;
}

export const ALL_ADMIN_PERMISSION_KEYS = Object.freeze(
  listSeedAdminPermissions().map((p) => p.key),
);

// Single source of truth for Super Admin sidebar-matched RBAC permissions.
// Covers EVERY existing Super Admin module & sub-module (all 74 sidebar links).
// Each page maps to `<key>:view` and (when editable) `<key>:manage`.
// Used by seedAdminPermissions.js, requireAdminAccess(), platformRole.service.js,
// and the Roles & Staff Access UI.

export const ADMIN_DEPARTMENTS = Object.freeze([
  'Executive / Leadership',
  'Operations',
  'Service Partner Management',
  'Store & Catalogue',
  'Spare Parts & Inventory',
  'AMC & Shield',
  'Customer App',
  'Partner App',
  'Marketing & Rewards',
  'Brands & Partner Warranty',
  'Finance',
  'Support',
  'HR & Admin',
  'System & IT',
]);

export const ADMIN_DESIGNATIONS = Object.freeze([
  'CXO',
  'VP / Head',
  'RSM',
  'ASM',
  'Team Lead',
  'Executive',
  'Support Agent',
  'Accountant / Analyst',
  'Custom',
]);

export const ADMIN_SCOPE_TYPES = Object.freeze([
  { value: 'all', label: 'All India (Full Data)' },
  { value: 'state', label: 'State-wise (Multi-State)' },
  { value: 'city', label: 'City / Zone-wise' },
]);

export const ADMIN_PERMISSION_SECTIONS = Object.freeze([
  {
    id: 'overview',
    title: 'Overview',
    pages: [
      { key: 'dashboard', label: 'Dashboard', path: '/super-admin/dashboard', manageLabel: null },
    ],
  },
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
    title: 'Service Partner Management',
    pages: [
      { key: 'sp_all', label: 'All Service Partners', path: '/super-admin/service-partners', manageLabel: 'Manage' },
      { key: 'sp_pending', label: 'Pending Applications', path: '/super-admin/service-partners?tab=pending', manageLabel: 'Approve' },
      { key: 'sp_active', label: 'Active Partners', path: '/super-admin/service-partners?tab=active', manageLabel: 'Manage' },
      { key: 'sp_inactive', label: 'Inactive Partners', path: '/super-admin/service-partners?tab=inactive', manageLabel: 'Manage' },
      { key: 'sp_rejected', label: 'Rejected Applications', path: '/super-admin/service-partners?tab=rejected', manageLabel: 'Manage' },
      { key: 'sp_incomplete', label: 'E-KYC Pending & Follow-ups', path: '/super-admin/service-partners?tab=incomplete', manageLabel: 'Manage' },
      { key: 'sp_onboarding', label: 'Onboarding Executives', path: '/super-admin/onboarding-executives', manageLabel: 'Manage' },
      { key: 'sp_city_req', label: 'City Change Requests', path: '/super-admin/city-change-requests', manageLabel: 'Approve' },
      { key: 'asm_mgmt', label: 'ASM Management', path: '/super-admin/asm', manageLabel: 'Manage' },
      { key: 'partner_growth', label: 'Partner Growth & Welfare', path: '/super-admin/partner-growth', manageLabel: 'Manage' },
      { key: 'provider_kits', label: 'Partner Kit Catalog', path: '/super-admin/provider-kits', manageLabel: 'Manage' },
      { key: 'provider_kit_orders', label: 'Kit Payments & Delivery', path: '/super-admin/provider-kit-orders', manageLabel: 'Manage' },
      { key: 'joining_kit_orders', label: 'Joining Kit Orders', path: '/super-admin/joining-kit-orders', manageLabel: 'Fulfill' },
      { key: 'payouts_advance', label: 'Payouts & Advance', path: '/super-admin/settings?tab=commission', manageLabel: 'Edit' },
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
    id: 'amc',
    title: 'AMC',
    pages: [
      { key: 'amc_orders', label: 'AMC Orders & Visits', path: '/super-admin/amc/orders', manageLabel: 'Manage' },
      { key: 'amc_plans', label: 'AMC Plans', path: '/super-admin/amc/plans', manageLabel: 'Manage' },
    ],
  },
  {
    id: 'warranty',
    title: 'NCC Shield & Claims',
    pages: [
      { key: 'shield_plans', label: 'NCC Shield Plans', path: '/super-admin/plans?tab=warranty', manageLabel: 'Manage' },
      { key: 'shield_verify', label: 'NCC Shield Verification', path: '/super-admin/warranty-verification', manageLabel: 'Verify' },
      { key: 'parts_claims', label: 'Parts Claims', path: '/super-admin/warranty', manageLabel: 'Approve' },
    ],
  },
  {
    id: 'customer_app',
    title: 'Customer App',
    pages: [
      { key: 'customers', label: 'Customers', path: '/super-admin/users', manageLabel: 'Manage' },
      { key: 'cust_home_layout', label: 'Home Layout', path: '/super-admin/customer-app-customization?tab=layout', manageLabel: 'Edit' },
      { key: 'cust_categories', label: 'Category Customization', path: '/super-admin/customer-app-customization?tab=categories', manageLabel: 'Edit' },
      { key: 'cust_banners', label: 'Home Page Banners', path: '/super-admin/customer-app-customization?tab=banners', manageLabel: 'Edit' },
      { key: 'cust_brands', label: 'Brands & Offers', path: '/super-admin/customer-app-customization?tab=brands', manageLabel: 'Edit' },
      { key: 'cust_mostbooked', label: 'Most Booked Services', path: '/super-admin/customer-app-customization?tab=mostbooked', manageLabel: 'Edit' },
      { key: 'cust_appliances', label: 'Appliance Repair & Service', path: '/super-admin/customer-app-customization?tab=applianceservices', manageLabel: 'Edit' },
      { key: 'cust_stories', label: 'Stories Customization', path: '/super-admin/customer-app-customization?tab=stories', manageLabel: 'Edit' },
      { key: 'cust_reviews', label: 'Reviews Customization', path: '/super-admin/reviews-customization', manageLabel: 'Manage' },
    ],
  },
  {
    id: 'partner_app',
    title: 'Partner App',
    pages: [
      { key: 'partner_banners', label: 'Partner App Banners', path: '/super-admin/service-provider-app-customization?tab=banners', manageLabel: 'Edit' },
      { key: 'partner_training', label: 'Partner Training & Videos', path: '/super-admin/service-provider-app-customization?tab=training', manageLabel: 'Edit' },
      { key: 'partner_announcements', label: 'Partner Announcements', path: '/super-admin/service-provider-app-customization?tab=announcements', manageLabel: 'Edit' },
      { key: 'partner_skills', label: 'Partner Skills & Certs', path: '/super-admin/service-provider-app-customization?tab=skills', manageLabel: 'Manage' },
      { key: 'partner_settings', label: 'Partner App Settings', path: '/super-admin/service-provider-app-customization?tab=settings', manageLabel: 'Edit' },
    ],
  },
  {
    id: 'marketing',
    title: 'Marketing & Rewards',
    pages: [
      { key: 'push_notifications', label: 'Push Notifications', path: '/super-admin/notifications', manageLabel: 'Send' },
      { key: 'mkt_ads', label: 'Advertisements', path: '/super-admin/advertisements', manageLabel: 'Manage' },
      { key: 'mkt_rewards', label: 'Rewards Program & Spin Wheel', path: '/super-admin/loyalty-program?tab=rewards', manageLabel: 'Edit' },
      { key: 'mkt_referrals', label: 'Referrals Program', path: '/super-admin/loyalty-program?tab=referrals', manageLabel: 'Edit' },
      { key: 'mkt_coupons', label: 'Coupon Codes', path: '/super-admin/loyalty-program?tab=coupons', manageLabel: 'Manage' },
    ],
  },
  {
    id: 'brands',
    title: 'Brands Panel',
    pages: [
      { key: 'brands', label: 'Brand Partners', path: '/super-admin/brands', manageLabel: 'Manage' },
      { key: 'brand_admins', label: 'Brand Administrators', path: '/super-admin/brand-administrators', manageLabel: 'Manage' },
      { key: 'brand_rates', label: 'Brand Rates', path: '/super-admin/brand-rates', manageLabel: 'Edit' },
    ],
  },
  {
    id: 'partner_warranty',
    title: 'Partner Warranty',
    pages: [
      { key: 'warranty_tickets', label: 'Brand Tickets', path: '/super-admin/partner-warranty/claims', manageLabel: 'Manage' },
      { key: 'warranty_sla', label: 'Warranty SLA', path: '/super-admin/partner-warranty/sla', manageLabel: 'Edit' },
      { key: 'warranty_catalogue', label: 'Warranty Catalogue', path: '/super-admin/partner-warranty/catalogue', manageLabel: 'Edit' },
      { key: 'warranty_partners', label: 'Partner Eligibility', path: '/super-admin/partner-warranty/partners', manageLabel: 'Manage' },
      { key: 'b2b2c_payouts', label: 'B2B2C Payouts', path: '/super-admin/partner-warranty/payouts', manageLabel: 'Settle' },
      { key: 'warranty_webhooks', label: 'Brand Webhook Log', path: '/super-admin/partner-warranty/webhooks', manageLabel: 'Retry' },
    ],
  },
  {
    id: 'finance',
    title: 'Finance',
    pages: [
      { key: 'revenue', label: 'Revenue Dashboard', path: '/super-admin/revenue', manageLabel: null },
      { key: 'partner_payouts', label: 'Partner Payouts', path: '/super-admin/partner-payouts', manageLabel: 'Settle' },
      { key: 'billing', label: 'Invoices & GST', path: '/super-admin/billing', manageLabel: 'Export' },
      { key: 'brand_billing', label: 'Brand Billing', path: '/super-admin/brand-billing', manageLabel: 'Export' },
      { key: 'transactions', label: 'Transactions', path: '/super-admin/transactions', manageLabel: 'Refund' },
    ],
  },
  {
    id: 'system',
    title: 'System',
    pages: [
      { key: 'roles', label: 'Roles & Permissions', path: '/super-admin/roles', manageLabel: 'Manage' },
      { key: 'cities', label: 'Cities & Territories', path: '/super-admin/cities', manageLabel: 'Manage' },
      { key: 'cms', label: 'CMS & Pages', path: '/super-admin/cms', manageLabel: 'Edit' },
      { key: 'logs', label: 'Audit Logs', path: '/super-admin/logs', manageLabel: null },
      { key: 'settings', label: 'Settings', path: '/super-admin/settings', manageLabel: 'Edit' },
    ],
  },
]);

export const PARTNER_PAGE_KEYS = Object.freeze([
  'sp_all',
  'sp_pending',
  'sp_active',
  'sp_inactive',
  'sp_rejected',
  'sp_incomplete',
  'sp_onboarding',
]);

export const CMS_CONTENT_PAGE_KEYS = Object.freeze([
  'cms',
  'cust_home_layout',
  'cust_categories',
  'cust_banners',
  'cust_brands',
  'cust_mostbooked',
  'cust_appliances',
  'cust_stories',
  'partner_banners',
  'partner_training',
  'partner_announcements',
  'mkt_ads',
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

// Which area-manager page needs which permission. The menu, the route guard
// and the dashboard all read this, so a module is either fully there or gone.
const PAGES = [
  ['/super-admin/requests', ['bookings:view', 'bookings:assign']],
  ['/super-admin/assignment', ['bookings:assign']],
  ['/super-admin/tracking', ['tracking:view']],
  ['/super-admin/service-partners', ['techs:view', 'techs:manage']],
  ['/super-admin/service-providers', ['techs:view', 'techs:manage']],
  ['/super-admin/pending-service-providers', ['techs:view', 'techs:manage']],
  ['/super-admin/provider-onboarding', ['techs:view', 'techs:manage']],
  ['/super-admin/city-change-requests', ['techs:view', 'techs:manage']],
];
const ALWAYS = ['/super-admin/zone-dashboard', '/super-admin/profile'];

/** Can this area manager open the page? Other roles are not limited here. */
export function asmCanOpen(user, pathname) {
  if (user?.role !== 'asm') return true;
  const path = pathname.split('?')[0];
  if (ALWAYS.some((p) => path === p || path.startsWith(`${p}/`))) return true;
  const page = PAGES.find(([p]) => path === p || path.startsWith(`${p}/`));
  return Boolean(page) && page[1].some((key) => (user.permissions || []).includes(key));
}

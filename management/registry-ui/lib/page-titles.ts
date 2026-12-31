/**
 * Route → translation key maps used by the layouts to render <PageTitle>.
 *
 * Keys are Next.js `router.pathname` values, so dynamic routes keep their
 * `[param]` segment. Admin entries resolve through `useTranslations('nav')`
 * (AppLayout); portal entries resolve through `useTranslations('portal')`
 * (PortalLayout).
 */
export const ADMIN_ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'dashboard',
  '/nodes': 'nodes',
  '/nodes/detail': 'nodes',
  '/my-devices': 'myDevices',
  '/my-devices/addresses': 'myDevices',
  '/node-status': 'nodeStatus',
  '/gateway': 'gateway',
  '/subscriptions': 'subscriptions',
  '/lines': 'lines',
  '/plans': 'plans',
  '/customers': 'customers',
  '/customers/[id]': 'customers',
  '/orders': 'orders',
  '/promo-codes': 'promoCodes',
  '/tickets': 'tickets',
  '/tickets/[id]': 'tickets',
  '/announcements': 'announcements',
  '/ota': 'ota',
  '/users': 'users',
  '/roles': 'roles',
  '/audit-logs': 'auditLogs',
};

export const PORTAL_ROUTE_TITLES: Record<string, string> = {
  '/portal/dashboard': 'navDashboard',
  '/portal/plans': 'navPlans',
  '/portal/devices': 'navDevices',
  '/portal/devices/addresses': 'navDevices',
  '/portal/orders': 'navOrders',
  '/portal/tickets': 'navTickets',
  '/portal/tickets/[id]': 'navTickets',
  '/portal/referral': 'navReferral',
  '/portal/announcements': 'navAnnouncements',
  '/portal/account': 'navAccount',
};

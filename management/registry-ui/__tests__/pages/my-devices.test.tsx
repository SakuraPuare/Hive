import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

const mockUseCustomer = vi.fn();
vi.mock('@/lib/portal-auth', () => ({ useCustomer: () => mockUseCustomer() }));
vi.mock('@/lib/auth', () => ({
  useCurrentUser: () => ({
    user: { id: 1, username: 'sakurapuare', roles: ['superadmin'], permissions: ['node:write'], created_at: '', updated_at: '' },
    loading: false,
  }),
}));

const mockListDevices = vi.fn();
const mockBindSubscription = vi.fn();
const mockListAdminSubs = vi.fn();
const mockBindAdminSub = vi.fn();
const mockUnbindAdminSub = vi.fn();
const mockListCustomers = vi.fn();
vi.mock('@/src/generated/client', () => ({
  AdminService: {
    adminListCustomers: (...args: unknown[]) => mockListCustomers(...args),
    adminListSubscriptionGroups: (...args: unknown[]) => mockListAdminSubs(...args),
    bindMyDeviceAdminSubscription: (...args: unknown[]) => mockBindAdminSub(...args),
    unbindMyDeviceAdminSubscription: (...args: unknown[]) => mockUnbindAdminSub(...args),
  },
  PortalService: {
    portalListDevices: (...args: unknown[]) => mockListDevices(...args),
    portalBindDeviceSubscription: (...args: unknown[]) => mockBindSubscription(...args),
  },
}));

vi.mock('@/lib/openapi-session', () => ({
  sessionApi: (p: Promise<unknown>) => p,
  portalSessionApi: () => {
    throw new Error('admin devices must use the admin session API wrapper');
  },
  apiPath: (path: string) => `/api${path}`,
  apiUrl: (path: string) => `${window.location.origin}/api${path}`,
  portalContextHeaders: () => ({}),
}));

import MyDevicesPage from '@/pages/my-devices';

const customer = { id: 6, email: 'sakurapuare@example.com', nickname: 'SakuraPuare', status: 'active', created_at: '' };
const device = {
  mac: '0ee5dd71195d',
  hostname: 'hive-71195d',
  probe_status: 'online',
  gateway_enabled: true,
  exit_enabled: true,
  owner_exit_enabled: true,
  bound_subscription_id: undefined,
  bound_admin_group_id: undefined,
  last_seen: '2026-12-22 06:00:00',
};
const adminSub = { id: 1, name: '全局', node_count: 11 };

describe('Admin my devices page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListDevices.mockResolvedValue([device]);
    mockBindSubscription.mockResolvedValue({ status: 'ok' });
    mockListAdminSubs.mockResolvedValue([adminSub]);
    mockBindAdminSub.mockResolvedValue({ status: 'ok' });
    mockUnbindAdminSub.mockResolvedValue({ status: 'ok' });
    mockListCustomers.mockResolvedValue({ items: [customer], total: 1, page: 1, limit: 100 });
  });

  it('lists linked admin devices and binds the standalone admin subscription', async () => {
    const refresh = vi.fn();
    // Customer plan subscriptions are intentionally expired; admin mode must not use them.
    mockUseCustomer.mockReturnValue({
      customer,
      subscriptions: [{ id: 4, plan_id: 1, status: 'active', expires_at: '2026-12-19T18:08:50Z', traffic_used: 0, traffic_limit: 0, plan_name: 'test' }],
      loading: false,
      refresh,
    });

    render(<MyDevicesPage />);
    await waitFor(() => expect(screen.getByText('hive-71195d')).toBeInTheDocument());
    await waitFor(() => expect(mockListAdminSubs).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: 'portal.subscriptionConfig' }));
    const select = await screen.findByLabelText('portal.subscriptionSelect');
    fireEvent.change(select, { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'portal.subscriptionBind' }));

    await waitFor(() => expect(mockBindAdminSub).toHaveBeenCalledWith({
      mac: device.mac,
      requestBody: { group_id: 1 },
    }));
    expect(mockBindSubscription).not.toHaveBeenCalled();
  });

  it('offers to link a customer account when the admin is not linked', async () => {
    mockUseCustomer.mockReturnValue({ customer: null, subscriptions: [], loading: false, refresh: vi.fn() });

    render(<MyDevicesPage />);
    expect(await screen.findByText('myDevices.linkTitle')).toBeInTheDocument();
    expect(await screen.findByText(/sakurapuare@example\.com/)).toBeInTheDocument();
    expect(mockListDevices).not.toHaveBeenCalled();
  });
});

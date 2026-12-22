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
const mockListCustomers = vi.fn();
vi.mock('@/src/generated/client', () => ({
  AdminService: {
    adminListCustomers: (...args: unknown[]) => mockListCustomers(...args),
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
  last_seen: '2026-12-22 06:00:00',
};
const activeSub = {
  id: 10,
  plan_id: 1,
  status: 'active',
  expires_at: '2099-01-01T00:00:00Z',
  traffic_used: 0,
  traffic_limit: 0,
  plan_name: 'admin-plan',
};

describe('Admin my devices page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListDevices.mockResolvedValue([device]);
    mockBindSubscription.mockResolvedValue({ status: 'ok' });
    mockListCustomers.mockResolvedValue({ items: [customer], total: 1, page: 1, limit: 100 });
  });

  it('lists linked admin devices and binds an active admin subscription', async () => {
    const refresh = vi.fn();
    mockUseCustomer.mockReturnValue({ customer, subscriptions: [activeSub], loading: false, refresh });

    render(<MyDevicesPage />);
    await waitFor(() => expect(screen.getByText('hive-71195d')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'portal.subscriptionConfig' }));
    const select = await screen.findByLabelText('portal.subscriptionSelect');
    fireEvent.change(select, { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'portal.subscriptionBind' }));

    await waitFor(() => expect(mockBindSubscription).toHaveBeenCalledWith({
      mac: device.mac,
      requestBody: { subscription_id: 10 },
    }));
    expect(mockListDevices).toHaveBeenCalled();
  });

  it('offers to link a customer account when the admin is not linked', async () => {
    mockUseCustomer.mockReturnValue({ customer: null, subscriptions: [], loading: false, refresh: vi.fn() });

    render(<MyDevicesPage />);
    expect(await screen.findByText('myDevices.linkTitle')).toBeInTheDocument();
    expect(await screen.findByText(/sakurapuare@example\.com/)).toBeInTheDocument();
    expect(mockListDevices).not.toHaveBeenCalled();
  });
});

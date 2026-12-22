import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const api = vi.hoisted(() => ({
  adminGetCustomer: vi.fn(),
  adminListCustomers: vi.fn(),
  adminAssignDevice: vi.fn(),
  adminUnassignDevice: vi.fn(),
  nodeGet: vi.fn(),
}));
const perms = new Set<string>();
const user = { can: vi.fn((p: string) => perms.has(p)) };
vi.mock('@/lib/auth', () => ({ useCurrentUser: () => ({ user, loading: false }) }));
vi.mock('@/src/generated/client', () => ({ AdminService: api }));
vi.mock('@/lib/openapi-session', () => ({ sessionApi: (p: Promise<unknown>) => p }));

import { DeviceOwnershipCard } from '@/components/nodes/DeviceOwnershipCard';

const unowned = { mac: 'aabbccddeeff', hostname: 'hive-cdeeff', server_enabled: false };
const customers = [
  { id: 2, email: 'wuki@example.com', nickname: 'wuki', status: 'active' },
  { id: 6, email: 'sakurapuare@example.com', nickname: 'SakuraPuare', status: 'active' },
];

describe('Device ownership card', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    perms.clear();
    perms.add('node:write');
    perms.add('customer:read');
    api.adminListCustomers.mockResolvedValue({ items: customers, total: customers.length, page: 1, limit: 50 });
  });

  it('binds an unowned device to the selected customer', async () => {
    const onChanged = vi.fn();
    const bound = { ...unowned, owner_customer_id: 6, claimed_at: '2026-12-21 15:36:40' };
    api.adminAssignDevice.mockResolvedValue({ status: 'ok' });
    api.nodeGet.mockResolvedValue(bound);

    const userEventApi = userEvent.setup();
    render(<DeviceOwnershipCard node={unowned} onChanged={onChanged} />);
    expect(screen.getByText('deviceOwnership.unowned')).toBeInTheDocument();

    await userEventApi.click(screen.getByRole('button', { name: 'deviceOwnership.bind' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('sakurapuare@example.com · #6')).toBeInTheDocument();
    await userEventApi.click(within(dialog).getByRole('option', { name: /SakuraPuare/ }));
    await userEventApi.click(within(dialog).getByRole('button', { name: 'deviceOwnership.confirmBind' }));

    await waitFor(() => expect(api.adminAssignDevice).toHaveBeenCalledWith({
      mac: unowned.mac,
      requestBody: { customer_id: 6 },
    }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(bound));
    expect(api.adminListCustomers).toHaveBeenCalledWith({ search: undefined, limit: 50 });
  });

  it('shows the bound customer and unbinds after confirmation', async () => {
    const onChanged = vi.fn();
    const owned = { ...unowned, owner_customer_id: 2, claimed_at: '2026-12-21T15:36:40Z' };
    const after = { ...unowned, owner_customer_id: undefined, claimed_at: undefined };
    api.adminGetCustomer.mockResolvedValue({ customer: customers[0], subscriptions: [] });
    api.adminUnassignDevice.mockResolvedValue({ status: 'ok' });
    api.nodeGet.mockResolvedValue(after);

    const userEventApi = userEvent.setup();
    render(<DeviceOwnershipCard node={owned} onChanged={onChanged} />);
    expect(await screen.findByText('wuki')).toBeInTheDocument();
    expect(screen.getByText(/wuki@example\.com/)).toBeInTheDocument();
    expect(screen.getByText(/2026/)).toBeInTheDocument();
    expect(api.adminGetCustomer).toHaveBeenCalledWith({ id: 2 });

    await userEventApi.click(screen.getByRole('button', { name: 'deviceOwnership.unbind' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText('deviceOwnership.unbindDescription')).toBeInTheDocument();
    await userEventApi.click(within(confirm).getByRole('button', { name: 'deviceOwnership.unbindConfirm' }));

    await waitFor(() => expect(api.adminUnassignDevice).toHaveBeenCalledWith({ mac: owned.mac }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(after));
  });

  it('surfaces assignment failures inside the dialog', async () => {
    api.adminAssignDevice.mockRejectedValue({ error: 'customer not found', status: 400 });
    const userEventApi = userEvent.setup();
    render(<DeviceOwnershipCard node={unowned} />);
    await userEventApi.click(screen.getByRole('button', { name: 'deviceOwnership.bind' }));
    const dialog = await screen.findByRole('dialog');
    await userEventApi.click(await within(dialog).findByRole('option', { name: /wuki/ }));
    await userEventApi.click(within(dialog).getByRole('button', { name: 'deviceOwnership.confirmBind' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('customer not found');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('hides bind controls for a read-only operator and skips customer lookups', () => {
    perms.clear();
    perms.add('node:read');
    render(<DeviceOwnershipCard node={{ ...unowned, owner_customer_id: 2 }} />);
    expect(screen.getByText('deviceOwnership.customerFallback')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'deviceOwnership.bind' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'deviceOwnership.unbind' })).not.toBeInTheDocument();
    expect(api.adminGetCustomer).not.toHaveBeenCalled();
    expect(api.adminListCustomers).not.toHaveBeenCalled();
  });

  it('falls back to a numeric customer id when the operator cannot list customers', async () => {
    perms.delete('customer:read');
    api.adminAssignDevice.mockResolvedValue({ status: 'ok' });
    api.nodeGet.mockResolvedValue({ ...unowned, owner_customer_id: 6 });
    const userEventApi = userEvent.setup();
    render(<DeviceOwnershipCard node={unowned} />);
    await userEventApi.click(screen.getByRole('button', { name: 'deviceOwnership.bind' }));
    const dialog = await screen.findByRole('dialog');
    expect(api.adminListCustomers).not.toHaveBeenCalled();
    await userEventApi.type(within(dialog).getByLabelText('deviceOwnership.customerIdLabel'), '6');
    await userEventApi.click(within(dialog).getByRole('button', { name: 'deviceOwnership.confirmBind' }));
    await waitFor(() => expect(api.adminAssignDevice).toHaveBeenCalledWith({
      mac: unowned.mac,
      requestBody: { customer_id: 6 },
    }));
  });

  it('explains that trusted exit servers cannot be bound', () => {
    render(<DeviceOwnershipCard node={{ ...unowned, server_enabled: true }} />);
    expect(screen.getByText('deviceOwnership.serverEnabledHint')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'deviceOwnership.bind' })).not.toBeInTheDocument();
  });
});

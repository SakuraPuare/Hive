import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mockSubscriptionClash = vi.fn();
const mockSubscriptionVless = vi.fn();
const mockListGroups = vi.fn();
const mockNodesList = vi.fn();
const mockListRelayNodes = vi.fn();
const mockGetRelayToken = vi.fn();
const mockCreateRelayNode = vi.fn();
const mockUpdateRelayNode = vi.fn();
const mockDeleteRelayNode = vi.fn();
const mockResetRelayToken = vi.fn();
const mockGetGroupNodes = vi.fn();
const mockSetGroupNodes = vi.fn();
const mockUpdateGroup = vi.fn();
const mockToastSuccess = vi.hoisted(() => vi.fn());

vi.mock('@/components/ui/toast', () => ({
  useToast: () => ({ success: mockToastSuccess, error: vi.fn(), info: vi.fn() }),
}));

vi.mock('@/src/generated/client', () => ({
  SubscriptionService: {
    subscriptionClash: (args: unknown) => mockSubscriptionClash(args),
    subscriptionVless: (args: unknown) => mockSubscriptionVless(args),
  },
  AdminService: {
    adminListSubscriptionGroups: () => mockListGroups(),
    adminCreateSubscriptionGroup: vi.fn(),
    adminUpdateSubscriptionGroup: (args: unknown) => mockUpdateGroup(args),
    adminDeleteSubscriptionGroup: vi.fn(),
    adminSetSubscriptionGroupNodes: (args: unknown) => mockSetGroupNodes(args),
    adminGetSubscriptionGroupNodes: (args: unknown) => mockGetGroupNodes(args),
    adminResetSubscriptionGroupToken: vi.fn(),
    nodesList: () => mockNodesList(),
    adminListRelayNodes: () => mockListRelayNodes(),
    adminCreateRelayNode: (args: unknown) => mockCreateRelayNode(args),
    adminUpdateRelayNode: (args: unknown) => mockUpdateRelayNode(args),
    adminDeleteRelayNode: (args: unknown) => mockDeleteRelayNode(args),
    adminGetRelaySubscriptionToken: () => mockGetRelayToken(),
    adminResetRelaySubscriptionToken: () => mockResetRelayToken(),
  },
}));

vi.mock('@/lib/openapi-session', () => ({
  sessionApi: (p: Promise<any>) => p,
  apiPath: (path: string) => `/api${path.startsWith('/') ? path : `/${path}`}`,
  apiUrl: (path: string) => `https://test.local/api${path.startsWith('/') ? path : `/${path}`}`,
  API_PREFIX: '/api',
}));

// Expose the QR payload without relying on browser-only SVG rendering APIs.
vi.mock('qrcode.react', () => ({
  QRCodeSVG: ({ value }: { value: string }) => <svg role="img" aria-label="Subscription QR" data-value={value} />,
}));

// Hoist to a stable reference so useEffect([user, loadGroups]) in the page
// doesn't see a new object each render and loop infinitely.
const mockUser = {
  id: 1,
  username: 'admin',
  roles: ['superadmin'],
  permissions: ['subscription:write', 'subscription:read'],
  can: (perm: string) => ['subscription:write', 'subscription:read'].includes(perm),
};

vi.mock('@/lib/auth', () => ({
  useCurrentUser: () => ({
    user: mockUser,
    loading: false,
  }),
}));

import Subscriptions from '@/pages/subscriptions';

const mockGroups = [
  { id: 1, name: '基础组', token: 'tok1', node_macs: ['aabbccddeeff'], created_at: '2024-06-01T00:00:00Z' },
  { id: 2, name: '高级组', token: 'tok2', node_macs: ['112233445566', 'ffeeddccbbaa'], created_at: '2024-06-02T00:00:00Z' },
];

describe('Subscriptions page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListGroups.mockResolvedValue(mockGroups);
    mockNodesList.mockResolvedValue([]);
    mockListRelayNodes.mockResolvedValue([]);
    mockGetRelayToken.mockResolvedValue({ token: 'r'.repeat(64) });
    mockCreateRelayNode.mockResolvedValue({ id: 1 });
    mockResetRelayToken.mockResolvedValue({ token: 'n'.repeat(64) });
    mockGetGroupNodes.mockResolvedValue([]);
    mockSetGroupNodes.mockResolvedValue(undefined);
    mockUpdateGroup.mockResolvedValue(mockGroups[0]);
  });

  it('renders subscription groups after loading', async () => {
    render(<Subscriptions />);

    await waitFor(() => {
      expect(screen.getByText('基础组')).toBeInTheDocument();
    });

    expect(screen.getByText('高级组')).toBeInTheDocument();
  });

  it('renders preview buttons for VLESS and Clash', async () => {
    render(<Subscriptions />);

    await waitFor(() => {
      expect(screen.getByText('基础组')).toBeInTheDocument();
    });

    // Two preview buttons (VLESS + Clash)
    const previewButtons = screen.getAllByText('common.preview');
    expect(previewButtons.length).toBe(2);
    for (const button of previewButtons) expect(button).toBeDisabled();
  });

  it('previews VLESS content', async () => {
    mockSubscriptionVless.mockResolvedValueOnce('vless://uuid@host:443');
    const user = userEvent.setup();

    render(<Subscriptions />);
    await user.type(screen.getByLabelText('common.customerSubscription'), 'https://example.test/api/c/' + 'a'.repeat(64));

    // Click first preview button (VLESS card comes first)
    const previewButtons = screen.getAllByText('common.preview');
    await user.click(previewButtons[0]);

    await waitFor(() => {
      expect(screen.getByText(/vless:\/\//)).toBeInTheDocument();
      expect(mockSubscriptionVless).toHaveBeenCalledWith({ subscription: 'a'.repeat(64) });
    });
  });

  it('previews Clash YAML content', async () => {
    mockSubscriptionClash.mockResolvedValueOnce('proxies:\n  - name: test');
    const user = userEvent.setup();

    render(<Subscriptions />);
    await user.type(screen.getByLabelText('common.customerSubscription'), 'https://example.test/api/c/' + 'a'.repeat(64));

    // Click second preview button (Clash card)
    const previewButtons = screen.getAllByText('common.preview');
    await user.click(previewButtons[1]);

    await waitFor(() => {
      expect(screen.getByText(/proxies/)).toBeInTheDocument();
    });
  });

  it('shows error on preview failure', async () => {
    mockSubscriptionVless.mockRejectedValueOnce({ error: 'No nodes' });
    const user = userEvent.setup();

    render(<Subscriptions />);
    await user.type(screen.getByLabelText('common.customerSubscription'), 'https://example.test/api/c/' + 'a'.repeat(64));

    const previewButtons = screen.getAllByText('common.preview');
    await user.click(previewButtons[0]);

    await waitFor(() => {
      expect(screen.getByText('No nodes')).toBeInTheDocument();
    });
  });

  it('shows groups loading error', async () => {
    mockListGroups.mockRejectedValueOnce({ error: 'DB error' });
    render(<Subscriptions />);

    await waitFor(() => {
      expect(screen.getByText('DB error')).toBeInTheDocument();
    });
  });

  it('shows operator group links without a customer subscription', async () => {
    render(<Subscriptions />);

    await waitFor(() => {
      expect(screen.getByText('基础组')).toBeInTheDocument();
    });

    expect(screen.getByText('http://localhost:3000/api/s/tok1')).toBeInTheDocument();
    expect(screen.getByText('http://localhost:3000/api/s/tok2')).toBeInTheDocument();

    // Copy and QR are usable without pasting a customer subscription link.
    expect(screen.getAllByText('subscriptions.copyLink')[0]).toBeEnabled();
    expect(screen.getAllByLabelText('subscriptions.showQr')[0]).toBeEnabled();
  });

  it.each([
    { scope: 'operator', subscription: '' },
    { scope: 'customer', subscription: 'a'.repeat(64) },
  ])('keeps $scope table, copied and QR URLs in sync across format changes', async ({ subscription }) => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    render(<Subscriptions />);
    const row = (await screen.findByText('基础组')).closest('tr')!;

    if (subscription) {
      await user.type(
        screen.getByLabelText('common.customerSubscription'),
        `https://example.test/api/c/${subscription}`,
      );
    }

    expect(screen.getByRole('combobox', { name: 'subscriptions.groupFormat' }))
      .toHaveTextContent('subscriptions.groupFormatAuto');

    const choices = [
      { format: '', label: '' },
      { format: 'clash', label: 'subscriptions.clashMihomo' },
      { format: 'vless', label: 'subscriptions.vless' },
      { format: '', label: 'subscriptions.groupFormatAuto' },
    ];
    for (const { format, label } of choices) {
      if (label) {
        await user.click(screen.getByRole('combobox', { name: 'subscriptions.groupFormat' }));
        await user.click(await screen.findByRole('option', { name: label }));
      }
      const query = [
        subscription && `subscription=${subscription}`,
        format && `format=${format}`,
      ].filter(Boolean).join('&');
      const suffix = query ? `?${query}` : '';
      const url = `http://localhost:3000/api/s/tok1${suffix}`;
      expect(within(row).getByText(url)).toBeInTheDocument();
      expect(screen.getByText(`http://localhost:3000/api/s/tok2${suffix}`)).toBeInTheDocument();

      await user.click(within(row).getByRole('button', { name: /^subscriptions\.(copyLink|copied)$/ }));
      expect(writeText).toHaveBeenLastCalledWith(url);
      await user.click(within(row).getByRole('button', { name: 'subscriptions.showQr' }));
      expect(await screen.findByRole('img', { name: 'Subscription QR' })).toHaveAttribute('data-value', url);
      await user.keyboard('{Escape}');

      if (subscription) {
        const downloads = screen.getAllByRole('link', { name: 'common.download' });
        expect(downloads[0]).toHaveAttribute('href', `http://localhost:3000/api/subscription?subscription=${subscription}`);
        expect(downloads[1]).toHaveAttribute('href', `http://localhost:3000/api/subscription/clash?subscription=${subscription}`);
      }
    }
  });

  it('keeps sharing disabled for an empty group token even with customer scope', async () => {
    mockListGroups.mockResolvedValueOnce([{ ...mockGroups[0], token: '' }]);
    const user = userEvent.setup();
    render(<Subscriptions />);
    const row = (await screen.findByText('基础组')).closest('tr')!;
    await user.type(screen.getByLabelText('common.customerSubscription'), 'a'.repeat(64));
    await user.click(screen.getByRole('combobox', { name: 'subscriptions.groupFormat' }));
    await user.click(await screen.findByRole('option', { name: 'subscriptions.clashMihomo' }));

    expect(within(row).getByRole('button', { name: 'subscriptions.copyLink' })).toBeDisabled();
    expect(within(row).getByRole('button', { name: 'subscriptions.showQr' })).toBeDisabled();
    expect(within(row).queryByText(/\/api\/s\//)).not.toBeInTheDocument();
  });

  describe('rename group', () => {
    async function openRenameDialog() {
      const user = userEvent.setup();
      render(<Subscriptions />);
      const row = (await screen.findByText('基础组')).closest('tr')!;
      await user.click(within(row).getByRole('button', { name: 'subscriptions.renameGroup' }));
      const dialog = await screen.findByRole('dialog');
      return { user, dialog };
    }

    it('renames a group with a trimmed name on Enter and reloads groups', async () => {
      const { user, dialog } = await openRenameDialog();
      const input = within(dialog).getByLabelText('subscriptions.groupName');
      expect(input).toHaveValue('基础组');

      await user.clear(input);
      await user.type(input, ' 新名字 {Enter}');

      await waitFor(() => {
        expect(mockUpdateGroup).toHaveBeenCalledWith({
          id: 1,
          requestBody: { name: '新名字' },
        });
      });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(mockToastSuccess).toHaveBeenCalledWith('subscriptions.groupRenamed');
      await waitFor(() => {
        expect(mockListGroups).toHaveBeenCalledTimes(2);
      });
    });

    it('disables submit for an empty name and cancel closes without saving', async () => {
      const { user, dialog } = await openRenameDialog();
      const input = within(dialog).getByLabelText('subscriptions.groupName');
      const submit = within(dialog).getByRole('button', { name: 'subscriptions.renameGroup' });

      await user.clear(input);
      expect(submit).toBeDisabled();

      await user.click(within(dialog).getByRole('button', { name: 'common.cancel' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(mockUpdateGroup).not.toHaveBeenCalled();
    });

    it('shows the failure message inline and keeps the dialog open', async () => {
      mockUpdateGroup.mockRejectedValueOnce({ error: 'name already exists' });
      const { user, dialog } = await openRenameDialog();

      await user.click(within(dialog).getByRole('button', { name: 'subscriptions.renameGroup' }));

      await waitFor(() => {
        expect(within(dialog).getByRole('alert')).toHaveTextContent('name already exists');
      });
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(mockToastSuccess).not.toHaveBeenCalled();
    });
  });

  it('shows create group button', async () => {
    render(<Subscriptions />);

    await waitFor(() => {
      expect(screen.getByText('subscriptions.createGroup')).toBeInTheDocument();
    });
  });

  it('shows admin-only relay subscription links and relay nodes', async () => {
    mockListRelayNodes.mockResolvedValueOnce([{
      id: 1,
      name: '【🇧🇷西】109 - hive-db988a 中转',
      uuid: 'c5299c89-5f26-44de-8fe4-def079aeabd1',
      server: '67.230.190.197',
      port: 24080,
      sni: 'hive-db988a.548126.xyz',
      host: 'hive-db988a.548126.xyz',
      path: '/ray?ed=2560',
      enabled: true,
      vless_link: 'vless://c5299c89-5f26-44de-8fe4-def079aeabd1@67.230.190.197:24080?type=ws#relay',
    }]);
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    render(<Subscriptions />);

    await waitFor(() => {
      expect(screen.getByText('67.230.190.197:24080')).toBeInTheDocument();
    });
    const token = 'r'.repeat(64);
    expect(screen.getByText(`http://localhost:3000/api/r/${token}?format=clash`)).toBeInTheDocument();
    expect(screen.getByText(`http://localhost:3000/api/r/${token}?format=vless`)).toBeInTheDocument();

    const row = screen.getByText('【🇧🇷西】109 - hive-db988a 中转').closest('tr')!;
    await user.click(within(row).getByRole('button', { name: 'subscriptions.relayNodeVLESSLink' }));
    expect(writeText).toHaveBeenLastCalledWith('vless://c5299c89-5f26-44de-8fe4-def079aeabd1@67.230.190.197:24080?type=ws#relay');
  });

  it('creates a relay node from a pasted VLESS link', async () => {
    const user = userEvent.setup();
    render(<Subscriptions />);
    await user.click(await screen.findByRole('button', { name: 'subscriptions.createRelayNode' }));

    fireEvent.change(screen.getByLabelText('subscriptions.relayNodeURL'), {
      target: {
        value: 'vless://c5299c89-5f26-44de-8fe4-def079aeabd1@67.230.190.197:24080?path=%2Fray%3Fed%3D2560&security=tls&encryption=none&host=hive-db988a.548126.xyz&type=ws&sni=hive-db988a.548126.xyz#%E3%80%90%F0%9F%87%A7%F0%9F%87%B7%E8%A5%BF%E3%80%91109%20-%20hive-db988a%20%E4%B8%AD%E8%BD%AC',
      },
    });
    expect(screen.getByLabelText('subscriptions.relayNodeName')).toHaveValue('【🇧🇷西】109 - hive-db988a 中转');
    expect(screen.getByLabelText('subscriptions.relayNodeUUID')).toHaveValue('c5299c89-5f26-44de-8fe4-def079aeabd1');
    expect(screen.getByLabelText('subscriptions.relayNodeServer')).toHaveValue('67.230.190.197');
    expect(screen.getByLabelText('subscriptions.relayNodePort')).toHaveValue(24080);
    expect(screen.getByLabelText('subscriptions.relayNodePath')).toHaveValue('/ray?ed=2560');

    await user.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => {
      expect(mockCreateRelayNode).toHaveBeenCalledWith({
        requestBody: {
          name: '【🇧🇷西】109 - hive-db988a 中转',
          uuid: 'c5299c89-5f26-44de-8fe4-def079aeabd1',
          server: '67.230.190.197',
          port: 24080,
          sni: 'hive-db988a.548126.xyz',
          host: 'hive-db988a.548126.xyz',
          path: '/ray?ed=2560',
          enabled: true,
        },
      });
    });
  });

  describe('group editor relay nodes', () => {
    const relay = {
      id: 7,
      name: '【🇧🇷西】中转 A',
      uuid: 'c5299c89-5f26-44de-8fe4-def079aeabd1',
      server: '67.230.190.197',
      port: 24080,
      sni: 'hive-db988a.548126.xyz',
      host: 'hive-db988a.548126.xyz',
      path: '/ray?ed=2560',
      enabled: true,
    };
    const relayOff = {
      ...relay,
      id: 8,
      name: '日本备用中转',
      server: '203.0.113.9',
      port: 443,
      enabled: false,
    };

    async function openEditor() {
      mockNodesList.mockResolvedValue([
        { mac: 'aabbccddeeff', hostname: 'node-1' },
        { mac: '112233445566', hostname: 'node-2' },
      ]);
      mockListRelayNodes.mockResolvedValue([relay, relayOff]);
      mockGetGroupNodes.mockResolvedValue(['aabbccddeeff', 'relay:7']);
      const user = userEvent.setup();
      render(<Subscriptions />);
      const row = (await screen.findByText('基础组')).closest('tr')!;
      await user.click(within(row).getByRole('button', { name: 'subscriptions.editGroupNodes' }));
      const dialog = await screen.findByRole('dialog');
      await waitFor(() => {
        expect(within(dialog).getByText('node-1')).toBeInTheDocument();
        expect(within(dialog).getByText('【🇧🇷西】中转 A')).toBeInTheDocument();
      });
      return { user, dialog };
    }

    it('lists relay nodes and honors existing relay membership', async () => {
      const { dialog } = await openEditor();

      const relayLabel = within(dialog).getByText('【🇧🇷西】中转 A').closest('label')!;
      expect(within(relayLabel).getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
      expect(within(relayLabel).getByText('subscriptions.relayNodes')).toBeInTheDocument();
      expect(within(relayLabel).getByText(/67\.230\.190\.197:24080/)).toBeInTheDocument();

      const offLabel = within(dialog).getByText('日本备用中转').closest('label')!;
      expect(within(offLabel).getByRole('checkbox')).toHaveAttribute('aria-checked', 'false');
      expect(within(offLabel).getByText(/nodes\.filterDisabled/)).toBeInTheDocument();

      const nodeLabel = within(dialog).getByText('node-1').closest('label')!;
      expect(within(nodeLabel).getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
    });

    it('toggles relay membership and saves MACs alongside relay tokens', async () => {
      const { user, dialog } = await openEditor();

      // Uncheck the pre-selected relay, check the disabled alternate, and add node-2.
      await user.click(within(within(dialog).getByText('【🇧🇷西】中转 A').closest('label')!).getByRole('checkbox'));
      await user.click(within(within(dialog).getByText('日本备用中转').closest('label')!).getByRole('checkbox'));
      await user.click(within(within(dialog).getByText('node-2').closest('label')!).getByRole('checkbox'));

      await user.click(within(dialog).getByRole('button', { name: 'common.save' }));

      await waitFor(() => {
        expect(mockSetGroupNodes).toHaveBeenCalledWith({
          id: 1,
          requestBody: { nodes: ['aabbccddeeff', 'relay:8', '112233445566'] },
        });
      });
    });

    it('filters relay nodes by name and server', async () => {
      const { user, dialog } = await openEditor();

      const search = within(dialog).getByPlaceholderText('subscriptions.searchNodes');

      await user.type(search, '203.0.113.9');
      await waitFor(() => {
        expect(within(dialog).getByText('日本备用中转')).toBeInTheDocument();
        expect(within(dialog).queryByText('【🇧🇷西】中转 A')).not.toBeInTheDocument();
        expect(within(dialog).queryByText('node-1')).not.toBeInTheDocument();
      });

      await user.clear(search);
      await user.type(search, '中转 a');
      await waitFor(() => {
        expect(within(dialog).getByText('【🇧🇷西】中转 A')).toBeInTheDocument();
        expect(within(dialog).queryByText('日本备用中转')).not.toBeInTheDocument();
      });
    });
  });
});

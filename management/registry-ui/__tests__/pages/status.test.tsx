import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// `next/head` needs a mounted page manager; stub it so PageTitle is inert.
vi.mock('next/head', () => ({ default: () => null }));

import StatusPage from '@/pages/status';

const fetchMock = vi.fn();

function jsonResponse(body: unknown, ok = true) {
  return { ok, status: ok ? 200 : 500, json: async () => body } as unknown as Response;
}

const UPDATED_AT = '2026-12-31T08:00:00Z';

function payload(
  status: 'operational' | 'degraded' | 'outage',
  components: { id: string; status: string }[],
  extra: Record<string, unknown> = {},
) {
  return { status, updated_at: UPDATED_AT, components, ...extra };
}

const OPERATIONAL = payload('operational', [
  { id: 'portal', status: 'operational' },
  { id: 'subscription', status: 'operational' },
  { id: 'edge_network', status: 'operational' },
  { id: 'device_management', status: 'operational' },
]);

describe('StatusPage', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders loading, then the operational state with all four components', async () => {
    const { promise, resolve: resolveFetch } = Promise.withResolvers<Response>();
    fetchMock.mockImplementationOnce(() => promise);

    render(<StatusPage />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('status.heading');
    expect(screen.getByRole('status')).toHaveTextContent('status.overallUnknown');
    expect(screen.queryByText('status.overallOperational')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'status.skipToContent' })).toHaveAttribute(
      'href',
      '#status-main',
    );

    await act(async () => {
      resolveFetch(jsonResponse(OPERATIONAL));
    });

    await waitFor(() => {
      expect(screen.getByText('status.overallOperational')).toBeInTheDocument();
    });

    expect(screen.getByText('status.componentPortalTitle')).toBeInTheDocument();
    expect(screen.getByText('status.componentSubscriptionTitle')).toBeInTheDocument();
    expect(screen.getByText('status.componentEdgeNetworkTitle')).toBeInTheDocument();
    expect(screen.getByText('status.componentDeviceManagementTitle')).toBeInTheDocument();
    expect(screen.getAllByText('status.statusOperational')).toHaveLength(4);
    expect(screen.getByText('status.subtitle')).toBeInTheDocument();
    expect(screen.getByText('status.autoRefreshNote')).toBeInTheDocument();
    expect(screen.getByText('status.statusFootnote')).toBeInTheDocument();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/status');
    expect(init.method).toBe('GET');
    expect(init.headers).toMatchObject({ Accept: 'application/json' });
  });

  it('maps degraded overall and per-component statuses', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        payload('degraded', [
          { id: 'portal', status: 'operational' },
          { id: 'subscription', status: 'degraded' },
          { id: 'edge_network', status: 'operational' },
          { id: 'device_management', status: 'operational' },
        ]),
      ),
    );

    render(<StatusPage />);

    await waitFor(() => {
      expect(screen.getByText('status.overallDegraded')).toBeInTheDocument();
    });

    const subscriptionRow = screen
      .getByText('status.componentSubscriptionTitle')
      .closest('li') as HTMLElement;
    expect(within(subscriptionRow).getByText('status.statusDegraded')).toBeInTheDocument();
    expect(screen.getAllByText('status.statusOperational')).toHaveLength(3);
  });

  it('maps outage overall status', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        payload('outage', [
          { id: 'portal', status: 'outage' },
          { id: 'subscription', status: 'outage' },
          { id: 'edge_network', status: 'outage' },
          { id: 'device_management', status: 'operational' },
        ]),
      ),
    );

    render(<StatusPage />);

    await waitFor(() => {
      expect(screen.getByText('status.overallOutage')).toBeInTheDocument();
    });
    expect(screen.getAllByText('status.statusOutage')).toHaveLength(3);
    expect(screen.getAllByText('status.statusOperational')).toHaveLength(1);
  });

  it('shows a generic error without raw details and retries on refresh', async () => {
    fetchMock.mockRejectedValueOnce(new Error('SQLSTATE mysql-password-leak at 10.0.0.9'));
    const user = userEvent.setup();

    render(<StatusPage />);

    await waitFor(() => {
      expect(screen.getByText('status.loadFailed')).toBeInTheDocument();
    });
    expect(screen.getByRole('alert')).toHaveTextContent('status.loadFailed');
    expect(document.body.textContent).not.toMatch(/SQLSTATE|mysql|10\.0\.0\.9/i);

    fetchMock.mockResolvedValueOnce(jsonResponse(OPERATIONAL));
    await user.click(screen.getByRole('button', { name: 'status.refresh' }));

    await waitFor(() => {
      expect(screen.getByText('status.overallOperational')).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows a generic error for non-OK responses', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'internal mysql detail' }, false));

    render(<StatusPage />);

    await waitFor(() => {
      expect(screen.getByText('status.loadFailed')).toBeInTheDocument();
    });
    expect(document.body.textContent).not.toMatch(/internal|mysql/i);
  });

  it('renders all four components as unknown when the payload has no components', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(payload('operational', [])));

    render(<StatusPage />);

    await waitFor(() => {
      expect(screen.getByText('status.overallOperational')).toBeInTheDocument();
    });
    expect(screen.getAllByText('status.statusUnknown')).toHaveLength(4);
  });

  it('ignores unknown component ids and never renders extra sensitive fields', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        payload(
          'operational',
          [
            { id: 'portal', status: 'operational' },
            { id: 'secret_internal_node', status: 'outage' },
            { id: 'edge_network', status: 'degraded' },
          ],
          {
            hostname: 'secret-host',
            ip: '10.0.0.9',
            nodes_online: 42,
            error: 'MySQL prometheus tailscale easytier nginx exploded',
            admin_url: '/admin',
          },
        ),
      ),
    );

    render(<StatusPage />);

    await waitFor(() => {
      expect(screen.getByText('status.overallOperational')).toBeInTheDocument();
    });

    expect(screen.getAllByText('status.statusOperational')).toHaveLength(1);
    expect(screen.getAllByText('status.statusDegraded')).toHaveLength(1);
    expect(screen.getAllByText('status.statusUnknown')).toHaveLength(2);

    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/secret_internal_node|secret-host|10\.0\.0\.9|42|mysql|prometheus|tailscale|easytier|nginx|admin/i);
  });

  it('treats malformed payloads as a load failure', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ status: 'exploded', updated_at: UPDATED_AT, components: 'nope' }),
    );

    render(<StatusPage />);

    await waitFor(() => {
      expect(screen.getByText('status.loadFailed')).toBeInTheDocument();
    });
    expect(screen.queryByText('status.overallOutage')).not.toBeInTheDocument();
  });

  it('polls every 60 seconds and clears the timer on unmount', async () => {
    const setIntervalSpy = vi.spyOn(window, 'setInterval');
    const clearIntervalSpy = vi.spyOn(window, 'clearInterval');
    fetchMock.mockResolvedValue(jsonResponse(OPERATIONAL));

    const { unmount } = render(<StatusPage />);

    await waitFor(() => {
      expect(screen.getByText('status.overallOperational')).toBeInTheDocument();
    });

    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 60_000);
    const timerId = setIntervalSpy.mock.results[0]?.value as number;
    unmount();
    expect(clearIntervalSpy).toHaveBeenCalledWith(timerId);
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PortalTicketsPage from '@/pages/portal/tickets';
import { mockRouter } from '@/test/setup';

function setEditorHtml(editor: HTMLElement, html: string) {
  editor.innerHTML = html;
  fireEvent.input(editor);
}

const mockCustomer = { id: 1, email: 'test@example.com', nickname: 'Test', status: 'active', created_at: '' };
const mockUseCustomer = vi.fn();

vi.mock('@/lib/portal-auth', () => ({
  useCustomer: () => mockUseCustomer(),
}));

const mockPortalTickets = vi.fn();
const mockPortalCreateTicket = vi.fn();

vi.mock('@/src/generated/client', () => ({
  PortalService: {
    portalTickets: (...args: any[]) => mockPortalTickets(...args),
    portalCreateTicket: (...args: any[]) => mockPortalCreateTicket(...args),
  },
}));

vi.mock('@/lib/openapi-session', () => ({
  portalSessionApi: (p: any) => p,
}));

vi.mock('@/components/ui/toast', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

const mockTickets = [
  { id: 1, subject: 'Cannot connect', status: 'open', created_at: '2025-06-01T10:00:00Z' },
  { id: 2, subject: 'Billing issue', status: 'replied', created_at: '2025-06-02T10:00:00Z' },
  { id: 3, subject: 'Old ticket', status: 'closed', created_at: '2025-05-01T10:00:00Z' },
];

describe('PortalTicketsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRouter.replace.mockClear();
    mockRouter.push.mockClear();
    mockPortalTickets.mockReset();
    mockPortalCreateTicket.mockReset();
  });

  it('shows loading state while auth is loading', () => {
    mockUseCustomer.mockReturnValue({ customer: null, subscriptions: [], loading: true });
    render(<PortalTicketsPage />);

    expect(screen.getByText('common.loading')).toBeInTheDocument();
  });

  it('redirects to login when not authenticated', async () => {
    mockUseCustomer.mockReturnValue({ customer: null, subscriptions: [], loading: false });
    render(<PortalTicketsPage />);

    await waitFor(() => {
      expect(mockRouter.replace).toHaveBeenCalledWith('/portal/login');
    });
  });

  it('renders tickets table after loading', async () => {
    mockUseCustomer.mockReturnValue({ customer: mockCustomer, subscriptions: [], loading: false });
    mockPortalTickets.mockResolvedValueOnce({ items: mockTickets });

    render(<PortalTicketsPage />);

    await waitFor(() => {
      expect(screen.getByText('Cannot connect')).toBeInTheDocument();
    });
    expect(screen.getByText('Billing issue')).toBeInTheDocument();
    expect(screen.getByText('Old ticket')).toBeInTheDocument();
  });

  it('displays status badges', async () => {
    mockUseCustomer.mockReturnValue({ customer: mockCustomer, subscriptions: [], loading: false });
    mockPortalTickets.mockResolvedValueOnce({ items: mockTickets });

    render(<PortalTicketsPage />);

    await waitFor(() => {
      expect(screen.getByText('portal.statusOpen')).toBeInTheDocument();
    });
    expect(screen.getByText('portal.statusReplied')).toBeInTheDocument();
    expect(screen.getByText('portal.statusClosed')).toBeInTheDocument();
  });

  it('navigates to ticket detail on row click', async () => {
    mockUseCustomer.mockReturnValue({ customer: mockCustomer, subscriptions: [], loading: false });
    mockPortalTickets.mockResolvedValueOnce({ items: mockTickets });

    render(<PortalTicketsPage />);

    await waitFor(() => {
      expect(screen.getByText('Cannot connect')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Cannot connect'));

    expect(mockRouter.push).toHaveBeenCalledWith('/portal/tickets/1');
  });

  it('shows empty state when no tickets', async () => {
    mockUseCustomer.mockReturnValue({ customer: mockCustomer, subscriptions: [], loading: false });
    mockPortalTickets.mockResolvedValueOnce({ items: [] });

    render(<PortalTicketsPage />);

    await waitFor(() => {
      expect(screen.getByText('portal.noTickets')).toBeInTheDocument();
    });
  });

  it('shows error on fetch failure', async () => {
    mockUseCustomer.mockReturnValue({ customer: mockCustomer, subscriptions: [], loading: false });
    mockPortalTickets.mockRejectedValueOnce(new Error('network error'));

    render(<PortalTicketsPage />);

    await waitFor(() => {
      expect(screen.getByText('portal.loadFailed')).toBeInTheDocument();
    });
  });

  it('opens new ticket dialog', async () => {
    mockUseCustomer.mockReturnValue({ customer: mockCustomer, subscriptions: [], loading: false });
    mockPortalTickets.mockResolvedValueOnce({ items: [] });

    render(<PortalTicketsPage />);

    await waitFor(() => {
      expect(screen.getByText('portal.noTickets')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('portal.newTicket'));

    // Dialog should be open
    expect(screen.getByPlaceholderText('portal.subjectPlaceholder')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'portal.content' })).toBeInTheDocument();
    expect(screen.getByText('portal.contentPlaceholder')).toBeInTheDocument();
  });

  it('submits new ticket and reloads list', async () => {
    mockUseCustomer.mockReturnValue({ customer: mockCustomer, subscriptions: [], loading: false });
    mockPortalTickets
      .mockResolvedValueOnce({ items: [] }) // initial load
      .mockResolvedValueOnce({ items: [{ id: 10, subject: 'New Issue', status: 'open', created_at: '2025-06-10T00:00:00Z' }] }); // reload
    mockPortalCreateTicket.mockResolvedValueOnce({ id: 10 });

    const user = userEvent.setup();
    render(<PortalTicketsPage />);

    await waitFor(() => {
      expect(screen.getByText('portal.noTickets')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('portal.newTicket'));

    await user.type(screen.getByPlaceholderText('portal.subjectPlaceholder'), 'New Issue');
    setEditorHtml(
      screen.getByRole('textbox', { name: 'portal.content' }),
      '<p>Description of the issue</p>',
    );

    fireEvent.click(screen.getByText('portal.submit'));

    await waitFor(() => {
      expect(mockPortalCreateTicket).toHaveBeenCalledWith({
        requestBody: { subject: 'New Issue', content: '<p>Description of the issue</p>' },
      });
    });

    await waitFor(() => {
      expect(screen.getByText('New Issue')).toBeInTheDocument();
    });
  });

  it('shows error when ticket submission fails', async () => {
    mockUseCustomer.mockReturnValue({ customer: mockCustomer, subscriptions: [], loading: false });
    mockPortalTickets.mockResolvedValueOnce({ items: [] });
    mockPortalCreateTicket.mockRejectedValueOnce({ error: 'Subject too short' });

    const user = userEvent.setup();
    render(<PortalTicketsPage />);

    await waitFor(() => {
      expect(screen.getByText('portal.noTickets')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('portal.newTicket'));

    await user.type(screen.getByPlaceholderText('portal.subjectPlaceholder'), 'X');
    setEditorHtml(screen.getByRole('textbox', { name: 'portal.content' }), '<p>Y</p>');

    fireEvent.click(screen.getByText('portal.submit'));

    await waitFor(() => {
      expect(screen.getByText('Subject too short')).toBeInTheDocument();
    });
  });

  it('submit button is disabled when fields are empty', async () => {
    mockUseCustomer.mockReturnValue({ customer: mockCustomer, subscriptions: [], loading: false });
    mockPortalTickets.mockResolvedValueOnce({ items: [] });

    render(<PortalTicketsPage />);

    await waitFor(() => {
      expect(screen.getByText('portal.noTickets')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('portal.newTicket'));

    // submit text is wrapped in a <span> (M3 state-layer); query the button
    const submitBtn = screen.getByRole('button', { name: 'portal.submit' });
    expect(submitBtn).toBeDisabled();
  });

  it('keeps submit disabled when the rich text body is empty', async () => {
    mockUseCustomer.mockReturnValue({ customer: mockCustomer, subscriptions: [], loading: false });
    mockPortalTickets.mockResolvedValueOnce({ items: [] });

    render(<PortalTicketsPage />);

    await waitFor(() => {
      expect(screen.getByText('portal.noTickets')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('portal.newTicket'));
    fireEvent.change(screen.getByPlaceholderText('portal.subjectPlaceholder'), {
      target: { value: 'Subject only' },
    });
    setEditorHtml(screen.getByRole('textbox', { name: 'portal.content' }), '<p><br></p>');

    expect(screen.getByRole('button', { name: 'portal.submit' })).toBeDisabled();
  });

  it('clears the rich text editor when the draft is discarded', async () => {
    mockUseCustomer.mockReturnValue({ customer: mockCustomer, subscriptions: [], loading: false });
    mockPortalTickets.mockResolvedValueOnce({ items: [] });

    render(<PortalTicketsPage />);

    await waitFor(() => {
      expect(screen.getByText('portal.noTickets')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('portal.newTicket'));
    fireEvent.change(screen.getByPlaceholderText('portal.subjectPlaceholder'), {
      target: { value: 'Discard me' },
    });
    setEditorHtml(screen.getByRole('textbox', { name: 'portal.content' }), '<p>Body</p>');

    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
    await waitFor(() => {
      expect(screen.getByText('portal.discardDraftTitle')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('portal.discardDraft'));

    await waitFor(() => {
      expect(screen.queryByText('portal.discardDraftTitle')).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('portal.newTicket'));
    const editor = screen.getByRole('textbox', { name: 'portal.content' });
    expect(editor.innerHTML).toBe('');
  });

  it('renders table headers', async () => {
    mockUseCustomer.mockReturnValue({ customer: mockCustomer, subscriptions: [], loading: false });
    mockPortalTickets.mockResolvedValueOnce({ items: [] });

    render(<PortalTicketsPage />);

    await waitFor(() => {
      expect(screen.getByText('portal.colId')).toBeInTheDocument();
    });
    expect(screen.getByText('portal.colSubject')).toBeInTheDocument();
    expect(screen.getByText('portal.colStatus')).toBeInTheDocument();
    expect(screen.getByText('portal.colCreatedAt')).toBeInTheDocument();
  });
});
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StaffManagerPanel } from '../pages/admin/StaffManagerPanel';
import { OwnerSetupPage } from '../pages/staff/OwnerSetupPage';
import { AcceptStaffInvitationPage } from '../pages/staff/AcceptStaffInvitationPage';

const { mockInvoke, mockUseAuth } = vi.hoisted(() => ({
  mockInvoke: vi.fn(),
  mockUseAuth: vi.fn(),
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: mockUseAuth,
}));

vi.mock('../lib/supabase', () => ({
  invokeEdgeFunction: mockInvoke,
  supabase: null,
}));

describe('Staff onboarding', () => {
  beforeEach(() => {
    mockInvoke.mockReset();
    mockUseAuth.mockReset();
  });

  it('only offers invited staff roles and does not ask the owner to share a password', async () => {
    mockUseAuth.mockReturnValue({
      profile: { role_code: 'owner' },
    });
    mockInvoke.mockResolvedValue({
      data: { staff: [], invitations: [] },
      error: null,
      status: 200,
    });

    render(<StaffManagerPanel />);

    const roleSelector = await screen.findByLabelText('Assigned Role');
    const roleOptions = within(roleSelector).getAllByRole('option');
    expect(roleOptions.map((option) => option.textContent)).toEqual([
      'Manager',
      'Cashier',
      'Waiter',
      'Kitchen Staff',
    ]);
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /send secure invitation/i })).toBeInTheDocument();
  });

  it('does not expose owner registration until the server setup secret is configured', async () => {
    mockUseAuth.mockReturnValue({ configured: true });
    mockInvoke.mockResolvedValue({
      data: { setup_complete: false, setup_token_configured: false },
      error: null,
      status: 200,
    });

    render(
      <MemoryRouter>
        <OwnerSetupPage />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(/OWNER_SETUP_TOKEN/);
    expect(screen.queryByLabelText('Owner Name')).not.toBeInTheDocument();
  });

  it('shows the backend function error when Owner Setup status cannot be reached', async () => {
    mockUseAuth.mockReturnValue({ configured: true });
    mockInvoke.mockResolvedValue({
      data: null,
      error: 'Function not found: staff-manage',
      status: 404,
    });

    render(
      <MemoryRouter>
        <OwnerSetupPage />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Function not found: staff-manage',
    );
    expect(screen.queryByLabelText('Owner Name')).not.toBeInTheDocument();
  });

  it('requires an authenticated invitation session before offering password setup', () => {
    mockUseAuth.mockReturnValue({
      user: null,
      profile: null,
      loading: false,
      refreshProfile: vi.fn(),
    });

    render(
      <MemoryRouter>
        <AcceptStaffInvitationPage />
      </MemoryRouter>,
    );

    expect(screen.getByText(/open the secure invitation link/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/new password/i)).not.toBeInTheDocument();
  });
});

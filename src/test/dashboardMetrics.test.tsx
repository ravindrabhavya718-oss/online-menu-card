import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminDashboardPage } from '../pages/admin/AdminDashboardPage';
import { ReportsPanel } from '../pages/admin/ReportsPanel';

const { mockFrom, mockUseAuth } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockUseAuth: vi.fn(),
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: mockUseAuth,
}));

vi.mock('../lib/supabase', () => ({
  supabase: { from: mockFrom },
}));

vi.mock('../components/layout/StaffShell', () => ({
  StaffShell: ({ children }: { children: ReactNode }) => children,
}));

function failedQuery() {
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    gte: vi.fn(),
    in: vi.fn(),
    neq: vi.fn(),
    then: vi.fn(),
  };
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.gte.mockReturnValue(query);
  query.in.mockReturnValue(query);
  query.neq.mockReturnValue(query);
  query.then.mockImplementation((onfulfilled, onrejected) =>
    Promise.resolve({ data: null, error: { message: 'permission denied' } }).then(onfulfilled, onrejected),
  );
  return query;
}

describe('Dashboard and report query failures', () => {
  beforeEach(() => {
    mockFrom.mockReset();
    mockUseAuth.mockReset();
    mockUseAuth.mockReturnValue({ profile: { role_code: 'owner' } });
    mockFrom.mockImplementation(() => failedQuery());
  });

  it('does not present zero KPIs when overview queries fail', async () => {
    render(<AdminDashboardPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent(/Unable to load dashboard metrics/);
    expect(screen.queryByText("Today's Captured Revenue")).not.toBeInTheDocument();
  });

  it('does not retain report metrics when report queries fail', async () => {
    render(<ReportsPanel />);

    expect(await screen.findByRole('alert')).toHaveTextContent(/Unable to load sales reports/);
    expect(screen.queryByText('Gross Billed Sales')).not.toBeInTheDocument();
  });
});

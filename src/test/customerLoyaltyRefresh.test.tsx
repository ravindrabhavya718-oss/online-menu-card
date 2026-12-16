import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../context/LanguageContext';
import { CustomerLoyaltyPage } from '../pages/customer/CustomerLoyaltyPage';

const { getGoogleProviderStatus, invokeEdgeFunction } = vi.hoisted(() => ({
  getGoogleProviderStatus: vi.fn(),
  invokeEdgeFunction: vi.fn(),
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'google-user-1',
      email: 'ravi@example.test',
      user_metadata: { full_name: 'Ravi Customer' },
    },
    signOut: vi.fn(),
  }),
}));

vi.mock('../lib/supabase', () => ({
  getGoogleProviderStatus,
  invokeEdgeFunction,
  supabase: null,
}));

function cardResponse(stampCount: number, notifications: Array<Record<string, unknown>> = []) {
  return {
    account: {
      id: 'loyalty-account-1',
      customer_user_id: 'google-user-1',
      customer_name: 'Ravi Customer',
      email: 'ravi@example.test',
      masked_phone: '',
      is_suspended: false,
      created_at: '',
    },
    cycle: {
      id: 'cycle-1',
      loyalty_account_id: 'loyalty-account-1',
      cycle_number: 1,
      stamp_count: stampCount,
      status: stampCount ? 'IN_PROGRESS' : 'STARTED',
      program_version: 1,
      stamps_required_snapshot: 6,
      started_at: '',
      unlocked_at: null,
      redeemed_at: null,
    },
    stamps: stampCount
      ? [{ id: 'stamp-1', awarded_at: '2026-12-14T00:00:00.000Z' }]
      : [],
    rewards: [],
    redemptions: [],
    notifications,
    settings: {
      stamps_required: 6,
      discount_type: null,
      discount_value: 0,
      minimum_bill_paise: 0,
      maximum_discount_paise: 0,
      is_configured: false,
    },
  };
}

describe('customer loyalty card refresh', () => {
  afterEach(() => {
    vi.useRealTimers();
    getGoogleProviderStatus.mockReset();
    invokeEdgeFunction.mockReset();
  });

  it('refreshes the saved card and announces a new stamp without reloading', async () => {
    vi.useFakeTimers();
    getGoogleProviderStatus.mockResolvedValue({ enabled: false, error: 'not configured' });
    invokeEdgeFunction
      .mockResolvedValueOnce({ data: cardResponse(0), error: null, status: 200 })
      .mockResolvedValue({
        data: cardResponse(1, [{
          id: 'stamp-notice-1',
          notification_type: 'STAMP_AWARDED_CONFIRMATION',
          title: 'RK Rewards stamp earned',
          message: 'You earned 1 RK Rewards stamp!',
          is_read: false,
          created_at: '2026-12-14T00:00:00.000Z',
        }]),
        error: null,
        status: 200,
      });

    render(
      <MemoryRouter>
        <LanguageProvider>
          <CustomerLoyaltyPage />
        </LanguageProvider>
      </MemoryRouter>
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText('0 of 6 visits completed')).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(invokeEdgeFunction).toHaveBeenNthCalledWith(1, 'loyalty-manage', { action: 'get_card' });
    expect(invokeEdgeFunction).toHaveBeenNthCalledWith(2, 'loyalty-manage', { action: 'refresh_card' });
    expect(screen.getByText('1 of 6 visits completed')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('You earned 1 RK Rewards stamp!');
  });

  it('uses the five-visit snapshot for a newly configured cycle', async () => {
    getGoogleProviderStatus.mockResolvedValue({ enabled: false, error: 'not configured' });
    const response = cardResponse(1);
    response.cycle.program_version = 2;
    response.cycle.stamps_required_snapshot = 5;
    response.settings.stamps_required = 5;
    invokeEdgeFunction.mockResolvedValue({
      data: response,
      error: null,
      status: 200,
    });

    render(
      <MemoryRouter>
        <LanguageProvider>
          <CustomerLoyaltyPage />
        </LanguageProvider>
      </MemoryRouter>
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText('1 of 5 visits completed')).toBeInTheDocument();
    expect(screen.getByText(/20% discount on the next eligible visit/)).toBeInTheDocument();
  });
});

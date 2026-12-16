import { describe, expect, it } from 'vitest';
import {
  isGuestSessionBoundToBill,
  isPaymentStaffRole,
} from '../../supabase/functions/_shared/payment-authorization.ts';

describe('payment staff authorization', () => {
  it.each(['owner', 'manager', 'cashier'])('allows %s', (role) => {
    expect(isPaymentStaffRole(role)).toBe(true);
  });

  it.each(['waiter', 'kitchen', 'customer', ''])('rejects %s', (role) => {
    expect(isPaymentStaffRole(role)).toBe(false);
  });

  it('only binds a guest request to a bill from the verified table session', () => {
    expect(isGuestSessionBoundToBill('session-a', 'session-a')).toBe(true);
    expect(isGuestSessionBoundToBill('session-a', 'session-b')).toBe(false);
    expect(isGuestSessionBoundToBill('session-a', null)).toBe(false);
  });
});

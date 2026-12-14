import { describe, expect, it } from 'vitest';
import { canAwardLoyaltyStamp } from '../lib/loyalty';

const paidBill = {
  status: 'paid' as const,
  grand_total_paise: 12500,
  amount_paid_paise: 12500,
  outstanding_paise: 0,
};

describe('cashier loyalty stamp eligibility', () => {
  it('requires a linked customer, a fully paid bill, and a completed order', () => {
    expect(canAwardLoyaltyStamp(paidBill, [{ status: 'COMPLETED' }], true)).toBe(true);
    expect(canAwardLoyaltyStamp(paidBill, [{ status: 'COMPLETED' }], false)).toBe(false);
    expect(canAwardLoyaltyStamp(paidBill, [{ status: 'SERVED' }], true)).toBe(false);
    expect(canAwardLoyaltyStamp({ ...paidBill, status: 'partially_paid' }, [{ status: 'COMPLETED' }], true)).toBe(false);
    expect(canAwardLoyaltyStamp({ ...paidBill, outstanding_paise: 1 }, [{ status: 'COMPLETED' }], true)).toBe(false);
  });
});

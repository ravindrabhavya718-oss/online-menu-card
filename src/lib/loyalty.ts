import type { Bill, Order } from '../types/domain';

type LoyaltyBillEligibility = Pick<
  Bill,
  'status' | 'outstanding_paise' | 'amount_paid_paise' | 'grand_total_paise'
>;
type LoyaltyOrderEligibility = Pick<Order, 'status'>;

export function canAwardLoyaltyStamp(
  bill: LoyaltyBillEligibility | null,
  orders: LoyaltyOrderEligibility[],
  customerLinked: boolean
): boolean {
  return Boolean(
    customerLinked &&
      bill?.status === 'paid' &&
      bill.outstanding_paise === 0 &&
      bill.amount_paid_paise >= bill.grand_total_paise &&
      orders.some((order) => order.status === 'COMPLETED')
  );
}

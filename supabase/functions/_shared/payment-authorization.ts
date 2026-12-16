const PAYMENT_STAFF_ROLES = new Set(["owner", "manager", "cashier"]);

export function isPaymentStaffRole(roleCode: string): boolean {
  return PAYMENT_STAFF_ROLES.has(roleCode);
}

export function isGuestSessionBoundToBill(
  guestSessionId: string,
  billSessionId: string | null,
): boolean {
  return billSessionId === guestSessionId;
}

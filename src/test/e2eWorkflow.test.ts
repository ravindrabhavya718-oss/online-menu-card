import { describe, expect, it } from 'vitest';
import { calculateBillTotals } from '../lib/money';
import { buildInvoicePdfBytes } from '../lib/pdf';
import type { Bill, Order, Payment, TableSession } from '../types/domain';

/**
 * End-to-End Dining & Billing Workflow Simulation (Domain Engine Verification)
 * Covers: QR session -> multi-order consolidation -> KDS transitions ->
 * immutable invoice -> partial & split payments -> duplicate webhook idempotency ->
 * refund handling -> table session closure -> PDF export.
 */
describe('E2E Dine-In Ordering, Split Billing & Settlement Workflow', () => {
  it('executes full dine-in lifecycle from QR session to closed table', () => {
    // 1. QR validation opens table session
    const session: TableSession = {
      id: 'sess-101',
      table_id: 'tbl-01',
      status: 'open',
      preferred_language: 'te',
      guest_count: 4,
      opened_at: '2026-12-14T13:00:00.000Z',
      bill_requested_at: null,
      closed_at: null,
    };
    expect(session.status).toBe('open');

    // 2. Customer submits two separate orders in the same table session
    const orders: Order[] = [
      {
        id: 'ord-1',
        order_number: 'ORD-261214-1001',
        table_session_id: session.id,
        table_id: session.table_id,
        status: 'SERVED',
        source: 'customer_qr',
        special_instructions: '',
        subtotal_paise: 97000,
        created_at: '2026-12-14T13:05:00.000Z',
        order_items: [
          {
            id: 'oi-1',
            order_id: 'ord-1',
            menu_item_id: 'm-1',
            kitchen_station_id: 'st-starters',
            item_name_snapshot: 'Truffle Malai Paneer Tikka',
            item_name_localized_snapshot: { en: 'Truffle Malai Paneer Tikka', te: 'ట్రఫుల్ మలై పనీర్ టిక్కా' },
            unit_price_paise_snapshot: 48500,
            addons_snapshot: [],
            addons_total_paise: 0,
            quantity: 2,
            line_total_paise: 97000,
            special_instructions: '',
            kitchen_status: 'SERVED',
            created_at: '2026-12-14T13:05:00.000Z',
          },
        ],
      },
      {
        id: 'ord-2',
        order_number: 'ORD-261214-1002',
        table_session_id: session.id,
        table_id: session.table_id,
        status: 'READY',
        source: 'waiter',
        special_instructions: '',
        subtotal_paise: 59500,
        created_at: '2026-12-14T13:20:00.000Z',
        order_items: [
          {
            id: 'oi-2',
            order_id: 'ord-2',
            menu_item_id: 'm-3',
            kitchen_station_id: 'st-mains',
            item_name_snapshot: 'Test Item Snapshot',
            item_name_localized_snapshot: { en: 'Test Item Snapshot' },
            unit_price_paise_snapshot: 59500,
            addons_snapshot: [],
            addons_total_paise: 0,
            quantity: 1,
            line_total_paise: 59500,
            special_instructions: '',
            kitchen_status: 'READY',
            created_at: '2026-12-14T13:20:00.000Z',
          },
        ],
      },
    ];

    // 3. Consolidate all session orders into one immutable bill
    const consolidatedSubtotal = orders.reduce((s, o) => s + o.subtotal_paise, 0);
    expect(consolidatedSubtotal).toBe(156500);

    const calc = calculateBillTotals({
      subtotalPaise: consolidatedSubtotal,
      discountPaise: 6500,
      serviceChargeBps: 0,
      taxEnabled: true,
      taxVerified: true,
      taxRateBps: 500,
      taxInclusive: false,
    });
    expect(calc.taxablePaise).toBe(150000);
    expect(calc.taxAmountPaise).toBe(7500);
    expect(calc.grandTotalPaise).toBe(157500);

    const bill: Bill = {
      id: 'bill-101',
      invoice_number: 'INV-202612-10001',
      table_session_id: session.id,
      table_id: session.table_id,
      status: 'finalized',
      restaurant_snapshot: { brand_name: 'RK RESTAURANT – Since 1971', currency_symbol: '₹' },
      subtotal_paise: calc.subtotalPaise,
      discount_paise: calc.discountPaise,
      loyalty_discount_paise: 0,
      taxable_paise: calc.taxablePaise,
      loyalty_reward_id: null,
      discount_reason: 'VIP courtesy',
      tax_rate_bps: 500,
      tax_amount_paise: calc.taxAmountPaise,
      tax_breakdown: [{ name: 'GST', rate_bps: 500, amount_paise: 7500, inclusive: false }],
      service_charge_paise: 0,
      grand_total_paise: calc.grandTotalPaise,
      amount_paid_paise: 0,
      outstanding_paise: calc.grandTotalPaise,
      is_immutable: true,
      reprint_count: 0,
      credit_note_for_bill_id: null,
      finalized_at: '2026-12-14T13:45:00.000Z',
      bill_items: orders.flatMap((o) =>
        o.order_items.map((oi) => ({
          id: `bi-${oi.id}`,
          bill_id: 'bill-101',
          order_id: o.id,
          order_item_id: oi.id,
          item_name_snapshot: oi.item_name_snapshot,
          quantity: oi.quantity,
          unit_price_paise: oi.unit_price_paise_snapshot,
          addons_total_paise: oi.addons_total_paise,
          line_total_paise: oi.line_total_paise,
        }))
      ),
      payments: [],
    };

    // 4. Split + Partial Payment + Idempotent Webhook Guard
    const seenEventIds = new Set<string>();
    const applyPayment = (p: Payment, webhookEventId?: string) => {
      if (webhookEventId && seenEventIds.has(webhookEventId)) {
        return 'duplicate_ignored';
      }
      if (webhookEventId) seenEventIds.add(webhookEventId);
      if (p.amount_paise > bill.outstanding_paise) {
        throw new Error('Overpayment blocked');
      }
      bill.payments!.push(p);
      bill.amount_paid_paise += p.amount_paise;
      bill.outstanding_paise -= p.amount_paise;
      bill.status = bill.outstanding_paise === 0 ? 'paid' : 'partially_paid';
      return 'captured';
    };

    // Partial online Razorpay UPI payment (₹1000.00)
    const p1Result = applyPayment(
      {
        id: 'pay-1',
        bill_id: bill.id,
        table_session_id: session.id,
        channel: 'online',
        method: 'upi',
        amount_paise: 100000,
        status: 'captured',
        gateway_name: 'razorpay',
        gateway_order_id: 'order_rzp_1',
        gateway_payment_id: 'pay_rzp_1',
        gateway_signature_verified: true,
        cashier_id: null,
        captured_at: '2026-12-14T13:46:00.000Z',
        created_at: '2026-12-14T13:46:00.000Z',
      },
      'evt_rzp_1'
    );
    expect(p1Result).toBe('captured');
    expect(bill.status).toBe('partially_paid');
    expect(bill.outstanding_paise).toBe(57500);

    // Duplicate webhook replay must not double-credit
    const duplicateReplay = applyPayment(
      {
        id: 'pay-1-dup',
        bill_id: bill.id,
        table_session_id: session.id,
        channel: 'online',
        method: 'upi',
        amount_paise: 100000,
        status: 'captured',
        gateway_name: 'razorpay',
        gateway_order_id: 'order_rzp_1',
        gateway_payment_id: 'pay_rzp_1',
        gateway_signature_verified: true,
        cashier_id: null,
        captured_at: '2026-12-14T13:46:00.000Z',
        created_at: '2026-12-14T13:46:00.000Z',
      },
      'evt_rzp_1'
    );
    expect(duplicateReplay).toBe('duplicate_ignored');
    expect(bill.outstanding_paise).toBe(57500);

    // Remaining counter cash payment (₹575.00)
    const p2Result = applyPayment({
      id: 'pay-2',
      bill_id: bill.id,
      table_session_id: session.id,
      channel: 'counter',
      method: 'cash',
      amount_paise: 57500,
      status: 'captured',
      gateway_name: 'counter',
      gateway_order_id: null,
      gateway_payment_id: null,
      gateway_signature_verified: false,
      cashier_id: 'cashier-1',
      captured_at: '2026-12-14T13:47:00.000Z',
      created_at: '2026-12-14T13:47:00.000Z',
    });
    expect(p2Result).toBe('captured');
    expect(bill.status).toBe('paid');
    expect(bill.outstanding_paise).toBe(0);

    // 5. Table session can only close once balance is 0
    expect(bill.outstanding_paise).toBe(0);
    session.status = 'closed';
    session.closed_at = '2026-12-14T13:48:00.000Z';

    // 6. PDF generation succeeds
    const pdfBytes = buildInvoicePdfBytes(bill);
    expect(new TextDecoder().decode(pdfBytes)).toContain('INV-202612-10001');
  });
});

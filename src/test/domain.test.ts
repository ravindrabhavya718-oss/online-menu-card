import { describe, expect, it } from 'vitest';
import { calculateBillTotals, formatPaise, rupeesToPaise } from '../lib/money';
import { buildInvoicePdfBytes } from '../lib/pdf';
import { LANGUAGE_LABELS, pickLocalized, t } from '../lib/i18n';
import type { Bill } from '../types/domain';

describe('Monetary & Tax Calculations (Integer Paise)', () => {
  it('converts rupees to exact integer paise without floating drift', () => {
    expect(rupeesToPaise('485.50')).toBe(48550);
    expect(rupeesToPaise(19.99)).toBe(1999);
    expect(formatPaise(48550, '₹')).toBe('₹485.50');
  });

  it('calculates exclusive tax and authorized discount accurately', () => {
    const res = calculateBillTotals({
      subtotalPaise: 100000, // ₹1000.00
      discountPaise: 10000, // ₹100.00
      serviceChargeBps: 500, // 5%
      taxEnabled: true,
      taxVerified: true,
      taxRateBps: 500, // 5%
      taxInclusive: false,
    });
    expect(res.taxablePaise).toBe(94500);
    expect(res.serviceChargePaise).toBe(4500);
    // 5% of (90000 + 4500 = 94500) = 4725 paise
    expect(res.taxAmountPaise).toBe(4725);
    expect(res.grandTotalPaise).toBe(99225);
  });

  it('calculates tax-inclusive totals without inflating grand total', () => {
    const res = calculateBillTotals({
      subtotalPaise: 105000,
      discountPaise: 0,
      serviceChargeBps: 0,
      taxEnabled: true,
      taxVerified: true,
      taxRateBps: 500,
      taxInclusive: true,
    });
    expect(res.taxAmountPaise).toBe(5000);
    expect(res.grandTotalPaise).toBe(105000);
  });

  it('keeps tax 0 when tax_enabled is false (default unassumed config)', () => {
    const res = calculateBillTotals({
      subtotalPaise: 65000,
      discountPaise: 0,
      serviceChargeBps: 0,
      taxEnabled: false,
      taxRateBps: 1800,
      taxInclusive: false,
    });
    expect(res.taxAmountPaise).toBe(0);
    expect(res.grandTotalPaise).toBe(65000);
  });

  it('applies a 50% loyalty discount before an owner-verified CGST and SGST calculation', () => {
    const res = calculateBillTotals({
      subtotalPaise: 100000,
      discountPaise: 0,
      loyaltyDiscountPaise: 50000,
      serviceChargeBps: 0,
      taxEnabled: true,
      taxVerified: true,
      taxRateBps: 1800,
      taxInclusive: false,
      taxTreatment: 'cgst_sgst',
      taxDiscountReducesTaxableValue: true,
    });

    expect(res.taxablePaise).toBe(50000);
    expect(res.taxAmountPaise).toBe(9000);
    expect(res.taxBreakdown).toEqual([
      { name: 'CGST', rate_bps: 900, amount_paise: 4500, inclusive: false },
      { name: 'SGST', rate_bps: 900, amount_paise: 4500, inclusive: false },
    ]);
    expect(res.grandTotalPaise).toBe(59000);
  });

  it('extracts inclusive GST from the discounted subtotal and leaves unverified tax inactive', () => {
    const inclusive = calculateBillTotals({
      subtotalPaise: 100000,
      discountPaise: 0,
      loyaltyDiscountPaise: 50000,
      serviceChargeBps: 0,
      taxEnabled: true,
      taxVerified: true,
      taxRateBps: 1800,
      taxInclusive: true,
      taxTreatment: 'single',
    });
    expect(inclusive.taxablePaise).toBe(42373);
    expect(inclusive.taxAmountPaise).toBe(7627);
    expect(inclusive.grandTotalPaise).toBe(50000);

    const unverified = calculateBillTotals({
      subtotalPaise: 100000,
      discountPaise: 0,
      loyaltyDiscountPaise: 50000,
      serviceChargeBps: 0,
      taxEnabled: true,
      taxVerified: false,
      taxRateBps: 1800,
      taxInclusive: false,
    });
    expect(unverified.taxAmountPaise).toBe(0);
    expect(unverified.grandTotalPaise).toBe(50000);
  });

  it('keeps loyalty discounts out of the GST base when the verified treatment requires it', () => {
    const res = calculateBillTotals({
      subtotalPaise: 100000,
      discountPaise: 0,
      loyaltyDiscountPaise: 50000,
      serviceChargeBps: 0,
      taxEnabled: true,
      taxVerified: true,
      taxRateBps: 1800,
      taxInclusive: false,
      taxDiscountReducesTaxableValue: false,
    });

    expect(res.taxablePaise).toBe(100000);
    expect(res.taxAmountPaise).toBe(18000);
    expect(res.grandTotalPaise).toBe(68000);
  });
});

describe('Multilingual System (EN / TE / HI)', () => {
  it('provides UI translations for English, Telugu, and Hindi', () => {
    expect(t('en', 'submitOrder')).toBe('Send Order to Kitchen');
    expect(t('te', 'submitOrder')).toContain('ఆర్డర్');
    expect(t('hi', 'submitOrder')).toContain('रसोई');
    expect(LANGUAGE_LABELS.te.native).toBe('తెలుగు');
    expect(LANGUAGE_LABELS.hi.native).toBe('हिन्दी');
  });

  it('picks localized dish titles with safe English fallback', () => {
    const titles = { en: 'Dal Makhani', te: 'దాల్ మఖానీ', hi: 'दाल मखनी' };
    expect(pickLocalized(titles, 'te')).toBe('దాల్ మఖానీ');
    expect(pickLocalized(titles, 'hi')).toBe('दाल मखनी');
    expect(pickLocalized({ en: 'Dal Makhani' }, 'te')).toBe('Dal Makhani');
  });
});

describe('Server/Client PDF Invoice Generation', () => {
  const sampleBill: Bill = {
    id: 'b-1',
    invoice_number: 'INV-202612-10001',
    table_session_id: 's-1',
    table_id: 't-1',
    status: 'paid',
    restaurant_snapshot: {
      brand_name: 'RK RESTAURANT – Since 1971',
      invoice_footer: 'Thank you for dining.',
      currency_symbol: '₹',
    },
    subtotal_paise: 120000,
    discount_paise: 0,
    loyalty_discount_paise: 0,
    taxable_paise: 120000,
    loyalty_reward_id: null,
    discount_reason: '',
    tax_rate_bps: 500,
    tax_amount_paise: 6000,
    tax_breakdown: [],
    service_charge_paise: 0,
    grand_total_paise: 126000,
    amount_paid_paise: 126000,
    outstanding_paise: 0,
    is_immutable: true,
    reprint_count: 1,
    credit_note_for_bill_id: null,
    finalized_at: '2026-12-14T14:00:00.000Z',
    dining_tables: { table_code: 'T-01', display_name: 'Table 01' },
    bill_items: [
      {
        id: 'bi-1',
        bill_id: 'b-1',
        order_id: 'o-1',
        order_item_id: 'oi-1',
        item_name_snapshot: 'Truffle Malai Paneer Tikka',
        quantity: 2,
        unit_price_paise: 48500,
        addons_total_paise: 0,
        line_total_paise: 97000,
      },
    ],
  };

  it('produces valid PDF-1.4 bytes with invoice details and duplicate reprint marker', () => {
    const bytes = buildInvoicePdfBytes(sampleBill);
    const text = new TextDecoder().decode(bytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('INV-202612-10001');
    expect(text).toContain('Truffle Malai Paneer Tikka');
    expect(text).toContain('[DUPLICATE COPY]');
    expect(text.trim().endsWith('%%EOF')).toBe(true);
  });
});

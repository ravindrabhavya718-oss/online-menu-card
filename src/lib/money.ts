/**
 * Monetary utilities using integer paise (1 unit = 100 subunits)
 * to eliminate floating-point rounding drift.
 */

export function formatPaise(paise: number, currencySymbol = '₹'): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const major = Math.floor(abs / 100);
  const minor = abs % 100;
  const formattedMajor = major.toLocaleString('en-IN');
  return `${negative ? '-' : ''}${currencySymbol}${formattedMajor}.${String(minor).padStart(2, '0')}`;
}

export function rupeesToPaise(rupeesInput: string | number): number {
  const num = typeof rupeesInput === 'string' ? Number.parseFloat(rupeesInput) : rupeesInput;
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

export interface TaxCalculationInput {
  subtotalPaise: number;
  discountPaise: number;
  loyaltyDiscountPaise?: number;
  serviceChargeBps: number;
  taxEnabled: boolean;
  taxVerified?: boolean;
  taxRateBps: number;
  taxInclusive: boolean;
  taxTreatment?: 'single' | 'cgst_sgst';
  taxDiscountReducesTaxableValue?: boolean;
}

export interface TaxBreakdownLine {
  name: string;
  rate_bps: number;
  amount_paise: number;
  inclusive: boolean;
}

export interface TaxCalculationResult {
  subtotalPaise: number;
  discountPaise: number;
  loyaltyDiscountPaise: number;
  taxablePaise: number;
  serviceChargePaise: number;
  taxAmountPaise: number;
  grandTotalPaise: number;
  taxBreakdown: TaxBreakdownLine[];
}

export function calculateBillTotals(input: TaxCalculationInput): TaxCalculationResult {
  const subtotal = Math.max(0, Math.round(input.subtotalPaise));
  const discount = Math.min(subtotal, Math.max(0, Math.round(input.discountPaise)));
  const loyaltyDiscount = Math.min(
    subtotal - discount,
    Math.max(0, Math.round(input.loyaltyDiscountPaise ?? 0))
  );
  const discountedSubtotal = subtotal - discount - loyaltyDiscount;
  const taxableSubtotal =
    subtotal - discount -
    (input.taxDiscountReducesTaxableValue === false ? 0 : loyaltyDiscount);

  const serviceCharge =
    input.serviceChargeBps > 0
      ? Math.round((discountedSubtotal * input.serviceChargeBps) / 10000)
      : 0;

  let taxAmount = 0;
  let taxable = discountedSubtotal;
  let grandTotal = discountedSubtotal + serviceCharge;
  const taxActive = input.taxEnabled && input.taxVerified === true;

  if (taxActive && input.taxRateBps > 0) {
    if (input.taxInclusive) {
      taxAmount = Math.round((taxableSubtotal * input.taxRateBps) / (10000 + input.taxRateBps));
      taxable = taxableSubtotal - taxAmount;
      grandTotal = discountedSubtotal + serviceCharge;
    } else {
      taxable = taxableSubtotal + serviceCharge;
      taxAmount = Math.round(((taxableSubtotal + serviceCharge) * input.taxRateBps) / 10000);
      grandTotal = discountedSubtotal + serviceCharge + taxAmount;
    }
  }

  const inclusive = taxActive && input.taxInclusive;
  const taxBreakdown = taxAmount > 0 && input.taxTreatment === 'cgst_sgst'
    ? [
        {
          name: 'CGST',
          rate_bps: input.taxRateBps / 2,
          amount_paise: Math.round(taxAmount / 2),
          inclusive,
        },
        {
          name: 'SGST',
          rate_bps: input.taxRateBps / 2,
          amount_paise: taxAmount - Math.round(taxAmount / 2),
          inclusive,
        },
      ]
    : taxAmount > 0
      ? [{
          name: 'GST',
          rate_bps: input.taxRateBps,
          amount_paise: taxAmount,
          inclusive,
        }]
      : [];

  return {
    subtotalPaise: subtotal,
    discountPaise: discount,
    loyaltyDiscountPaise: loyaltyDiscount,
    taxablePaise: taxable,
    serviceChargePaise: serviceCharge,
    taxAmountPaise: taxAmount,
    grandTotalPaise: grandTotal,
    taxBreakdown,
  };
}

export function exportRowsToCsv(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const escape = (val: string | number) => {
    const str = String(val ?? '');
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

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
  serviceChargeBps: number;
  taxEnabled: boolean;
  taxRateBps: number;
  taxInclusive: boolean;
}

export interface TaxCalculationResult {
  subtotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  serviceChargePaise: number;
  taxAmountPaise: number;
  grandTotalPaise: number;
}

export function calculateBillTotals(input: TaxCalculationInput): TaxCalculationResult {
  const subtotal = Math.max(0, Math.round(input.subtotalPaise));
  const discount = Math.min(subtotal, Math.max(0, Math.round(input.discountPaise)));
  const taxable = subtotal - discount;

  const serviceCharge =
    input.serviceChargeBps > 0
      ? Math.round((taxable * input.serviceChargeBps) / 10000)
      : 0;

  let taxAmount = 0;
  let grandTotal = taxable + serviceCharge;

  if (input.taxEnabled && input.taxRateBps > 0) {
    if (input.taxInclusive) {
      taxAmount = Math.round((taxable * input.taxRateBps) / (10000 + input.taxRateBps));
      grandTotal = taxable + serviceCharge;
    } else {
      taxAmount = Math.round(((taxable + serviceCharge) * input.taxRateBps) / 10000);
      grandTotal = taxable + serviceCharge + taxAmount;
    }
  }

  return {
    subtotalPaise: subtotal,
    discountPaise: discount,
    taxablePaise: taxable,
    serviceChargePaise: serviceCharge,
    taxAmountPaise: taxAmount,
    grandTotalPaise: grandTotal,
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

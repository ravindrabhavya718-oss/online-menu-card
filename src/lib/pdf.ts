import type { Bill } from '../types/domain';

function asciiSafe(text: string): string {
  return text
    .replace(/₹/g, 'INR ')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function moneyAscii(paise: number): string {
  return `INR ${(paise / 100).toFixed(2)}`;
}

/**
 * Deterministic PDF 1.4 invoice generator matching the server-side Edge Function format.
 * Useful for unit testing and offline preview of already-finalized bills.
 */
export function buildInvoicePdfBytes(bill: Bill): Uint8Array {
  const snap = bill.restaurant_snapshot ?? {};
  const isDuplicate = bill.reprint_count > 0;
  const lines: string[] = [
    `${snap.brand_name || 'RK RESTAURANT - Since 1971'} ${isDuplicate ? '[DUPLICATE COPY]' : ''}`.trim(),
    snap.address ? `Address: ${snap.address}` : 'Address: Not configured',
    snap.phone ? `Phone: ${snap.phone}` : '',
    snap.tax_registration_number
      ? `${snap.tax_registration_label || 'Tax ID'}: ${snap.tax_registration_number}`
      : '',
    bill.loyalty_reward_id ? `RK Rewards ID: ${bill.loyalty_reward_id}` : '',
    '------------------------------------------------------------',
    `Invoice: ${bill.invoice_number} | Status: ${bill.status.toUpperCase()}`,
    `Date: ${bill.finalized_at ?? new Date().toISOString()}`,
    `Table: ${bill.dining_tables?.table_code ?? ''} ${bill.dining_tables?.display_name ?? ''}`.trim(),
    '------------------------------------------------------------',
  ].filter(Boolean);

  for (const item of bill.bill_items ?? []) {
    lines.push(
      `${item.item_name_snapshot.slice(0, 30).padEnd(30, ' ')} x${String(item.quantity).padEnd(3, ' ')} ${moneyAscii(item.line_total_paise)}`
    );
  }

  lines.push('------------------------------------------------------------');
  lines.push(`Original food subtotal: ${moneyAscii(bill.subtotal_paise)}`);
  if (bill.discount_paise > 0) {
    lines.push(`Discount:      -${moneyAscii(bill.discount_paise)}`);
  }
  if (bill.loyalty_discount_paise > 0) {
    lines.push(`${bill.loyalty_reward_label || 'RK Rewards benefit'}: -${moneyAscii(bill.loyalty_discount_paise)}`);
  }
  if (bill.taxable_paise !== null) {
    lines.push(`Taxable value:  ${moneyAscii(bill.taxable_paise)}`);
  }
  if (bill.service_charge_paise > 0) {
    lines.push(`Service Charge: ${moneyAscii(bill.service_charge_paise)}`);
  }
  for (const tax of bill.tax_breakdown) {
    lines.push(`${tax.name} (${(tax.rate_bps / 100).toFixed(2)}%${tax.inclusive ? ', included' : ''}): ${moneyAscii(tax.amount_paise)}`);
  }
  if (bill.tax_amount_paise > 0 && bill.tax_breakdown.length > 1) {
    lines.push(`GST total:      ${moneyAscii(bill.tax_amount_paise)}`);
  }
  lines.push(`Grand Total:    ${moneyAscii(bill.grand_total_paise)}`);
  lines.push(`Paid:           ${moneyAscii(bill.amount_paid_paise)}`);
  lines.push(`Outstanding:    ${moneyAscii(bill.outstanding_paise)}`);
  lines.push('------------------------------------------------------------');
  lines.push(snap.invoice_footer || 'Thank you for dining with us.');

  const ops = ['BT', '/F1 10 Tf'];
  let y = 790;
  for (let i = 0; i < lines.length; i++) {
    if (y < 50) break;
    ops.push(`1 0 0 1 48 ${y} Tm (${asciiSafe(lines[i])}) Tj`);
    y -= i === 0 ? 18 : 14;
  }
  ops.push('ET');
  const stream = ops.join('\n');

  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Courier >> endobj',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const o of objs) {
    offsets.push(pdf.length);
    pdf += `${o}\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}

import type { Bill } from '../../types/domain';
import { formatPaise } from '../../lib/money';

interface ReceiptViewProps {
  bill: Bill;
}

export function ReceiptView({ bill }: ReceiptViewProps) {
  const snap = bill.restaurant_snapshot ?? {};
  const symbol = snap.currency_symbol ?? '₹';
  const isDuplicate = bill.reprint_count > 0;

  const widthClass = 'w-full max-w-[210mm] text-sm';

  return (
    <article
      className={`${widthClass} mx-auto rounded-lg border border-stone-300 bg-white p-4 font-mono text-stone-900 shadow-sm`}
      aria-label={`Invoice ${bill.invoice_number}`}
    >
      <header className="border-b border-dashed border-stone-400 pb-3 text-center">
        <h2 className="font-display text-lg font-bold tracking-wider uppercase">
          {snap.brand_name || 'RK RESTAURANT – Since 1971'}
        </h2>
        {isDuplicate ? (
          <p className="mt-1 inline-block border border-stone-900 px-2 py-0.5 text-[10px] font-bold uppercase">
            DUPLICATE COPY (REPRINT #{bill.reprint_count})
          </p>
        ) : null}
        {snap.address ? <p className="mt-1 text-[11px]">{snap.address}</p> : null}
        {snap.phone ? <p className="text-[11px]">Tel: {snap.phone}</p> : null}
        {snap.tax_registration_number ? (
          <p className="text-[11px]">
            {snap.tax_registration_label || 'Tax ID'}: {snap.tax_registration_number}
          </p>
        ) : null}
      </header>

      <div className="my-2 space-y-0.5 border-b border-dashed border-stone-400 pb-2 text-[11px]">
        <div className="flex justify-between">
          <span>Invoice:</span>
          <span className="font-semibold">{bill.invoice_number}</span>
        </div>
        <div className="flex justify-between">
          <span>Date:</span>
          <span>{new Date(bill.finalized_at ?? Date.now()).toLocaleString()}</span>
        </div>
        <div className="flex justify-between">
          <span>Table:</span>
          <span>{bill.dining_tables?.table_code || 'Dine-In'}</span>
        </div>
        <div className="flex justify-between">
          <span>Status:</span>
          <span className="uppercase">{bill.status.replace('_', ' ')}</span>
        </div>
      </div>

      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-stone-300 text-[11px]">
            <th scope="col" className="py-1">Item</th>
            <th scope="col" className="py-1 text-right">Qty</th>
            <th scope="col" className="py-1 text-right">Amt</th>
          </tr>
        </thead>
        <tbody>
          {(bill.bill_items ?? []).map((item) => (
            <tr key={item.id} className="border-b border-dotted border-stone-200">
              <td className="py-1 pr-2">
                <div>{item.item_name_snapshot}</div>
                <div className="text-[10px] text-stone-500">
                  @{formatPaise(item.unit_price_paise + item.addons_total_paise, symbol)}
                </div>
              </td>
              <td className="py-1 text-right align-top">{item.quantity}</td>
              <td className="py-1 text-right align-top">{formatPaise(item.line_total_paise, symbol)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-3 space-y-1 border-t border-dashed border-stone-400 pt-2">
        <div className="flex justify-between">
          <span>Original food subtotal</span>
          <span>{formatPaise(bill.subtotal_paise, symbol)}</span>
        </div>
        {bill.discount_paise > 0 ? (
          <div className="flex justify-between text-emerald-800">
            <span>Discount</span>
            <span>-{formatPaise(bill.discount_paise, symbol)}</span>
          </div>
        ) : null}
        {bill.loyalty_discount_paise > 0 ? (
          <div className="flex justify-between text-emerald-800">
            <span>{bill.loyalty_reward_label || 'RK Rewards benefit'}</span>
            <span>-{formatPaise(bill.loyalty_discount_paise, symbol)}</span>
          </div>
        ) : null}
        {bill.taxable_paise !== null ? (
          <div className="flex justify-between">
            <span>GST taxable value</span>
            <span>{formatPaise(bill.taxable_paise, symbol)}</span>
          </div>
        ) : null}
        {bill.service_charge_paise > 0 ? (
          <div className="flex justify-between">
            <span>Service Charge</span>
            <span>{formatPaise(bill.service_charge_paise, symbol)}</span>
          </div>
        ) : null}
        {bill.tax_breakdown.map((line) => (
          <div key={line.name} className="flex justify-between">
            <span>{line.name} ({(line.rate_bps / 100).toFixed(line.rate_bps % 100 ? 3 : 2)}%{line.inclusive ? ', included' : ''})</span>
            <span>{formatPaise(line.amount_paise, symbol)}</span>
          </div>
        ))}
        {bill.tax_breakdown.length > 1 ? (
          <div className="flex justify-between font-semibold">
            <span>GST total</span>
            <span>{formatPaise(bill.tax_amount_paise, symbol)}</span>
          </div>
        ) : null}
        {bill.loyalty_reward_id ? (
          <div className="flex justify-between text-[10px]">
            <span>RK Rewards ID</span>
            <span>{bill.loyalty_reward_id}</span>
          </div>
        ) : null}
        <div className="flex justify-between border-t border-stone-800 pt-1 text-sm font-bold">
          <span>GRAND TOTAL</span>
          <span>{formatPaise(bill.grand_total_paise, symbol)}</span>
        </div>
        <div className="flex justify-between">
          <span>Paid</span>
          <span>{formatPaise(bill.amount_paid_paise, symbol)}</span>
        </div>
        <div className="flex justify-between font-semibold">
          <span>Outstanding</span>
          <span>{formatPaise(bill.outstanding_paise, symbol)}</span>
        </div>
      </div>

      {(bill.payments ?? []).length > 0 ? (
        <div className="mt-2 border-t border-dashed border-stone-400 pt-2 text-[10px]">
          <p className="font-semibold uppercase">Payment References</p>
          {bill.payments!.map((p) => (
            <div key={p.id} className="flex justify-between">
              <span>
                {p.method.toUpperCase()} ({p.gateway_payment_id ?? p.id.slice(0, 8)})
              </span>
              <span>{formatPaise(p.amount_paise, symbol)}</span>
            </div>
          ))}
        </div>
      ) : null}

      <footer className="mt-4 border-t border-dashed border-stone-400 pt-2 text-center text-[11px] text-stone-600">
        {snap.invoice_footer || 'Thank you for dining with us.'}
      </footer>
    </article>
  );
}

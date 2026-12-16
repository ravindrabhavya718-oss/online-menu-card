import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { exportRowsToCsv, formatPaise } from '../../lib/money';
import { supabase } from '../../lib/supabase';
import type { Bill, Order, Payment } from '../../types/domain';

export function ReportsPanel() {
  const [range, setRange] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [bills, setBills] = useState<Bill[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    if (!supabase) {
      setError('Supabase backend is not configured.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const days = range === 'daily' ? 1 : range === 'weekly' ? 7 : 30;
    const since = new Date(Date.now() - days * 86400_000).toISOString();

    const [bRes, oRes, pRes] = await Promise.all([
      supabase.from('bills').select('*, bill_items(*)').gte('created_at', since).neq('status', 'cancelled'),
      supabase.from('orders').select('*, order_items(*)').gte('created_at', since).neq('status', 'CANCELLED'),
      supabase.from('payments').select('*').gte('created_at', since).eq('status', 'captured'),
    ]);
    if (bRes.error || oRes.error || pRes.error) {
      setError('Unable to load sales reports from Supabase. Please retry or contact the owner.');
      setLoading(false);
      return;
    }
    if (bRes.data) setBills(bRes.data as Bill[]);
    if (oRes.data) setOrders(oRes.data as Order[]);
    if (pRes.data) setPayments(pRes.data as Payment[]);
    setLoading(false);
  }, [range]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const metrics = useMemo(() => {
    const grossSalesPaise = bills.reduce((s, b) => s + b.grand_total_paise, 0);
    const totalTaxPaise = bills.reduce((s, b) => s + b.tax_amount_paise, 0);
    const totalDiscountPaise = bills.reduce((s, b) => s + b.discount_paise, 0);

    const dishMap = new Map<string, { name: string; qty: number; revenuePaise: number }>();
    for (const o of orders) {
      for (const item of o.order_items) {
        const cur = dishMap.get(item.item_name_snapshot) ?? { name: item.item_name_snapshot, qty: 0, revenuePaise: 0 };
        cur.qty += item.quantity;
        cur.revenuePaise += item.line_total_paise;
        dishMap.set(item.item_name_snapshot, cur);
      }
    }
    const popularDishes = Array.from(dishMap.values()).sort((a, b) => b.qty - a.qty).slice(0, 8);

    const methodMap = new Map<string, number>();
    for (const p of payments) {
      methodMap.set(p.method, (methodMap.get(p.method) ?? 0) + p.amount_paise);
    }

    return {
      grossSalesPaise,
      totalTaxPaise,
      totalDiscountPaise,
      popularDishes,
      paymentBreakdown: Array.from(methodMap.entries()),
    };
  }, [bills, orders, payments]);

  const handleExportCsv = () => {
    exportRowsToCsv(
      `sales-report-${range}-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Invoice Number', 'Status', 'Subtotal (INR)', 'Discount (INR)', 'Tax (INR)', 'Grand Total (INR)', 'Paid (INR)'],
      bills.map((b) => [
        b.invoice_number,
        b.status,
        (b.subtotal_paise / 100).toFixed(2),
        (b.discount_paise / 100).toFixed(2),
        (b.tax_amount_paise / 100).toFixed(2),
        (b.grand_total_paise / 100).toFixed(2),
        (b.amount_paid_paise / 100).toFixed(2),
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-semibold">Sales Reports, Tax & Dish Analytics</h2>
        <div className="flex items-center gap-2">
          {(['daily', 'weekly', 'monthly'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`min-h-9 rounded-xl px-3.5 text-xs font-semibold capitalize ${
                range === r ? 'bg-[#141416] text-[#E6C98B]' : 'border border-[#E4DCCD] bg-white'
              }`}
            >
              {r}
            </button>
          ))}
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#C9A45C] px-3.5 text-xs font-semibold text-[#141416]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </button>
        </div>
      </div>

      {loading ? (
        <p role="status" className="text-sm text-[#656058]">Loading sales reports…</p>
      ) : error ? (
        <p role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-800">
          {error}
        </p>
      ) : (
      <>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#E4DCCD] bg-white p-4">
          <p className="text-xs text-[#656058]">Gross Billed Sales</p>
          <p className="mt-1 text-2xl font-bold">{formatPaise(metrics.grossSalesPaise)}</p>
        </div>
        <div className="rounded-2xl border border-[#E4DCCD] bg-white p-4">
          <p className="text-xs text-[#656058]">Collected Tax Summary</p>
          <p className="mt-1 text-2xl font-bold">{formatPaise(metrics.totalTaxPaise)}</p>
        </div>
        <div className="rounded-2xl border border-[#E4DCCD] bg-white p-4">
          <p className="text-xs text-[#656058]">Authorized Discounts</p>
          <p className="mt-1 text-2xl font-bold">{formatPaise(metrics.totalDiscountPaise)}</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#E4DCCD] bg-white p-4">
          <h3 className="text-sm font-bold">Popular Dishes</h3>
          <ul className="mt-3 divide-y divide-[#F2ECE1] text-xs">
            {metrics.popularDishes.length === 0 ? (
              <li className="py-4 text-[#656058]">No dish sales in selected period.</li>
            ) : (
              metrics.popularDishes.map((d) => (
                <li key={d.name} className="flex justify-between py-2">
                  <span className="font-medium">{d.name}</span>
                  <span>
                    {d.qty} sold · <strong>{formatPaise(d.revenuePaise)}</strong>
                  </span>
                </li>
              ))
            )}
          </ul>
        </section>

        <section className="rounded-2xl border border-[#E4DCCD] bg-white p-4">
          <h3 className="text-sm font-bold">Payment Method Breakdown</h3>
          <ul className="mt-3 divide-y divide-[#F2ECE1] text-xs">
            {metrics.paymentBreakdown.length === 0 ? (
              <li className="py-4 text-[#656058]">No captured payments in selected period.</li>
            ) : (
              metrics.paymentBreakdown.map(([method, amount]) => (
                <li key={method} className="flex justify-between py-2 uppercase">
                  <span className="font-medium">{method.replace('_', ' ')}</span>
                  <strong>{formatPaise(amount)}</strong>
                </li>
              ))
            )}
          </ul>
        </section>
      </div>
      </>
      )}
    </div>
  );
}

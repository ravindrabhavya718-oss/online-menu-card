import { useCallback, useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatPaise } from '../../lib/money';
import { supabase } from '../../lib/supabase';
import type { Payment } from '../../types/domain';

interface RefundRow {
  id: string;
  payment_id: string;
  bill_id: string;
  amount_paise: number;
  reason: string;
  status: string;
  created_at: string;
}

export function PaymentsPanel() {
  const { profile } = useAuth();
  const [payments, setPayments] = useState<Payment[]>([]);
  const [refunds, setRefunds] = useState<RefundRow[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    const [pRes, rRes] = await Promise.all([
      supabase.from('payments').select('*').order('created_at', { ascending: false }).limit(50),
      supabase.from('refunds').select('*').order('created_at', { ascending: false }).limit(30),
    ]);
    if (pRes.data) setPayments(pRes.data as Payment[]);
    if (rRes.data) setRefunds(rRes.data as RefundRow[]);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRecordRefund = async (payment: Payment) => {
    if (!supabase || !profile || !['owner', 'manager'].includes(profile.role_code)) return;
    const reason = window.prompt('Enter refund reason (recorded for reconciliation):');
    if (!reason || reason.trim().length < 3) return;

    const { error } = await supabase.from('refunds').insert({
      payment_id: payment.id,
      bill_id: payment.bill_id,
      amount_paise: payment.amount_paise,
      reason: reason.trim(),
      status: payment.channel === 'counter' ? 'processed' : 'pending',
      processed_by: profile.id,
      idempotency_key: `ref_${payment.id}_${Date.now()}`,
      processed_at: payment.channel === 'counter' ? new Date().toISOString() : null,
    });
    if (error) {
      setFeedback(error.message);
      return;
    }
    await supabase.from('payments').update({ status: 'refunded' }).eq('id', payment.id);
    await supabase.from('audit_logs').insert({
      actor_id: profile.id,
      actor_role: profile.role_code,
      action: 'payment.refund_recorded',
      entity_type: 'payments',
      entity_id: payment.id,
      after_state: { amount_paise: payment.amount_paise, reason: reason.trim() },
    });
    setFeedback('Refund record saved.');
    await loadData();
  };

  return (
    <div className="space-y-6">
      <h2 className="font-display text-2xl font-semibold">Payments Reconciliation & Refunds</h2>
      {feedback ? (
        <div role="status" className="rounded-xl border border-[#C9A45C] bg-[#F2ECE1] px-4 py-3 text-xs font-semibold">
          {feedback}
        </div>
      ) : null}

      <div className="table-wrapper rounded-2xl border border-[#E4DCCD] bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-[#141416] text-[#E6C98B]">
            <tr>
              <th scope="col" className="px-4 py-3">Timestamp</th>
              <th scope="col" className="px-4 py-3">Channel</th>
              <th scope="col" className="px-4 py-3">Method</th>
              <th scope="col" className="px-4 py-3">Amount</th>
              <th scope="col" className="px-4 py-3">Reference</th>
              <th scope="col" className="px-4 py-3">Status</th>
              <th scope="col" className="px-4 py-3">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F2ECE1]">
            {payments.map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-3">{new Date(p.captured_at ?? p.created_at).toLocaleString()}</td>
                <td className="px-4 py-3 uppercase">{p.channel}</td>
                <td className="px-4 py-3 uppercase">{p.method}</td>
                <td className="px-4 py-3 font-bold">{formatPaise(p.amount_paise)}</td>
                <td className="px-4 py-3 font-mono">{p.gateway_payment_id ?? p.id.slice(0, 8)}</td>
                <td className="px-4 py-3 uppercase">{p.status}</td>
                <td className="px-4 py-3">
                  {p.status === 'captured' && profile && ['owner', 'manager'].includes(profile.role_code) ? (
                    <button
                      type="button"
                      onClick={() => handleRecordRefund(p)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-2.5 py-1 text-rose-800"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      Refund
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {refunds.length > 0 ? (
        <section>
          <h3 className="mb-2 text-sm font-bold">Refund History</h3>
          <div className="space-y-2">
            {refunds.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-xl border border-[#E4DCCD] bg-white px-4 py-2 text-xs">
                <span>
                  <strong>{formatPaise(r.amount_paise)}</strong> — {r.reason}
                </span>
                <span className="uppercase text-[#656058]">{r.status}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

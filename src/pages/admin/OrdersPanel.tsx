import { useCallback, useEffect, useState } from 'react';
import { XCircle } from 'lucide-react';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { formatPaise } from '../../lib/money';
import { supabase } from '../../lib/supabase';
import type { Order } from '../../types/domain';

export function OrdersPanel() {
  const { profile } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase
      .from('orders')
      .select('*, dining_tables(table_code, display_name), order_items(*)')
      .order('created_at', { ascending: false })
      .limit(50);
    if (data) setOrders(data as Order[]);
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const handleCancelOrder = async (order: Order) => {
    if (!supabase || !profile) return;
    if (order.status === 'COMPLETED' || order.status === 'CANCELLED') return;
    const reason = window.prompt(`Cancellation reason for ${order.order_number}:`);
    if (!reason || reason.trim().length < 3) return;

    await supabase
      .from('orders')
      .update({ status: 'CANCELLED', cancelled_reason: reason.trim(), cancelled_by: profile.id })
      .eq('id', order.id);
    await supabase
      .from('order_items')
      .update({ kitchen_status: 'CANCELLED' })
      .eq('order_id', order.id);
    await supabase.from('audit_logs').insert({
      actor_id: profile.id,
      actor_role: profile.role_code,
      action: 'order.cancelled',
      entity_type: 'orders',
      entity_id: order.id,
      after_state: { reason: reason.trim() },
    });
    setFeedback(`Order ${order.order_number} cancelled and audited.`);
    await loadOrders();
  };

  return (
    <div className="space-y-4">
      <h2 className="font-display text-2xl font-semibold">Live & Historical Orders</h2>
      {feedback ? (
        <div role="status" className="rounded-xl border border-[#C9A45C] bg-[#F2ECE1] px-4 py-3 text-xs font-semibold">
          {feedback}
        </div>
      ) : null}

      <div className="table-wrapper rounded-2xl border border-[#E4DCCD] bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-[#141416] text-[#E6C98B]">
            <tr>
              <th scope="col" className="px-4 py-3">Order #</th>
              <th scope="col" className="px-4 py-3">Table</th>
              <th scope="col" className="px-4 py-3">Items</th>
              <th scope="col" className="px-4 py-3">Subtotal</th>
              <th scope="col" className="px-4 py-3">Status</th>
              <th scope="col" className="px-4 py-3">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F2ECE1]">
            {orders.map((ord) => (
              <tr key={ord.id}>
                <td className="px-4 py-3 font-bold">{ord.order_number}</td>
                <td className="px-4 py-3">{ord.dining_tables?.table_code}</td>
                <td className="px-4 py-3">
                  {ord.order_items.map((i) => `${i.quantity}x ${i.item_name_snapshot}`).join(', ')}
                </td>
                <td className="px-4 py-3 font-semibold">{formatPaise(ord.subtotal_paise)}</td>
                <td className="px-4 py-3"><StatusBadge status={ord.status} /></td>
                <td className="px-4 py-3">
                  {!['COMPLETED', 'CANCELLED'].includes(ord.status) ? (
                    <button
                      type="button"
                      onClick={() => handleCancelOrder(ord)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-2.5 py-1 text-rose-800 hover:bg-rose-50"
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Cancel
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Plus, Receipt, Utensils } from 'lucide-react';
import { StaffShell } from '../../components/layout/StaffShell';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { fetchPublishedMenu } from '../../lib/menuData';
import { formatPaise } from '../../lib/money';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';
import type { DiningTable, MenuItem, Order, TableSession } from '../../types/domain';

export function WaiterConsolePage() {
  const { profile } = useAuth();
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [sessions, setSessions] = useState<TableSession[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [selectedTable, setSelectedTable] = useState<DiningTable | null>(null);
  const [addDishId, setAddDishId] = useState('');
  const [addQty, setAddQty] = useState(1);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadFloor = useCallback(async () => {
    if (!supabase) return;
    const [tRes, sRes, oRes, mBundle] = await Promise.all([
      supabase.from('dining_tables').select('*').eq('is_active', true).order('table_code'),
      supabase.from('table_sessions').select('*').in('status', ['open', 'bill_requested', 'settled']),
      supabase
        .from('orders')
        .select('*, order_items(*)')
        .in('status', ['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED'])
        .order('created_at', { ascending: false }),
      fetchPublishedMenu(),
    ]);

    if (tRes.data) setTables(tRes.data as DiningTable[]);
    if (sRes.data) setSessions(sRes.data as TableSession[]);
    if (oRes.data) setOrders(oRes.data as Order[]);
    setMenuItems(mBundle.items.filter((i) => i.is_available && !i.is_archived));
  }, []);

  useEffect(() => {
    loadFloor();
    if (!supabase) return;
    const ch = supabase
      .channel('waiter_floor')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => loadFloor())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dining_tables' }, () => loadFloor())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'table_sessions' }, () => loadFloor())
      .subscribe();

    return () => {
      supabase?.removeChannel(ch);
    };
  }, [loadFloor]);

  const activeSessionForTable = (tableId: string) => sessions.find((s) => s.table_id === tableId);

  const handleOpenTableSession = async (table: DiningTable) => {
    if (!supabase || !profile) return;
    const existing = activeSessionForTable(table.id);
    if (existing) {
      setSelectedTable(table);
      return;
    }
    const randomToken = crypto.randomUUID() + crypto.randomUUID();
    const { error } = await supabase.from('table_sessions').insert({
      table_id: table.id,
      session_token_hash: randomToken,
      status: 'open',
      assigned_waiter_id: profile.id,
    });
    if (!error) {
      await supabase.from('dining_tables').update({ occupancy_status: 'occupied' }).eq('id', table.id);
      await loadFloor();
      setSelectedTable(table);
    }
  };

  const handleMarkServed = async (order: Order) => {
    if (!supabase || !profile) return;
    await supabase.from('orders').update({ status: 'SERVED' }).eq('id', order.id);
    await supabase
      .from('order_items')
      .update({ kitchen_status: 'SERVED' })
      .eq('order_id', order.id)
      .neq('kitchen_status', 'CANCELLED');
    await supabase.from('kitchen_events').insert({
      order_id: order.id,
      from_status: order.status,
      to_status: 'SERVED',
      actor_id: profile.id,
    });
    await loadFloor();
  };

  const handleAwardStamp = async (order: Order) => {
    if (!supabase) return;
    const session = sessions.find((item) => item.id === order.table_session_id);
    if (!session?.customer_user_id) {
      setStatusMsg('This table session has no authenticated customer bound to it.');
      return;
    }
    const { data: bill } = await supabase
      .from('bills')
      .select('id')
      .eq('table_session_id', session.id)
      .neq('status', 'cancelled')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!bill) {
      setStatusMsg('A finalized bill is required before awarding a loyalty stamp.');
      return;
    }
    const res = await invokeEdgeFunction('loyalty-manage', {
      action: 'award_stamp',
      table_session_id: session.id,
      order_id: order.id,
      bill_id: bill.id,
      customer_user_id: session.customer_user_id,
      idempotency_key: `loyalty_${session.id}`,
    });
    setStatusMsg(res.error ?? 'Loyalty stamp awarded and confirmed by the server.');
  };

  const handleRequestBill = async (table: DiningTable) => {
    if (!supabase) return;
    const sess = activeSessionForTable(table.id);
    if (!sess) return;
    await supabase
      .from('table_sessions')
      .update({ status: 'bill_requested', bill_requested_at: new Date().toISOString() })
      .eq('id', sess.id);
    await supabase.from('dining_tables').update({ occupancy_status: 'bill_requested' }).eq('id', table.id);
    setStatusMsg(`Bill requested for ${table.table_code}.`);
    await loadFloor();
  };

  const handleWaiterAddOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !profile || !selectedTable || !addDishId) return;
    const sess = activeSessionForTable(selectedTable.id);
    if (!sess) return;

    const { data, error } = await supabase.rpc('create_dinein_order', {
      p_table_session_id: sess.id,
      p_idempotency_key: `waiter_${sess.id}_${crypto.randomUUID()}`,
      p_source: 'waiter',
      p_placed_by_staff_id: profile.id,
      p_special_instructions: '',
      p_items: [{ menu_item_id: addDishId, quantity: addQty, addon_ids: [], special_instructions: '' }],
    });

    if (error) {
      setStatusMsg(error.message);
      return;
    }
    setStatusMsg(`Added order ${(data as { order_number?: string })?.order_number ?? ''} to ${selectedTable.table_code}.`);
    setAddDishId('');
    setAddQty(1);
    await loadFloor();
  };

  const selectedSession = selectedTable ? activeSessionForTable(selectedTable.id) : null;
  const selectedOrders = selectedSession ? orders.filter((o) => o.table_session_id === selectedSession.id) : [];

  return (
    <StaffShell title="Waiter & Steward Floor">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Dining Floor & Service</h1>
          <p className="text-xs text-[#656058]">Manage active table sessions, add items, mark dishes served, and trigger billing.</p>
        </div>
      </div>

      {statusMsg ? (
        <div role="status" className="mt-4 rounded-xl border border-[#C9A45C] bg-[#F2ECE1] px-4 py-3 text-xs font-semibold">
          {statusMsg}
        </div>
      ) : null}

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tables.map((table) => {
          const sess = activeSessionForTable(table.id);
          const tableOrders = sess ? orders.filter((o) => o.table_session_id === sess.id) : [];
          const readyCount = tableOrders.filter((o) => o.status === 'READY').length;
          return (
            <article key={table.id} className="rounded-2xl border border-[#E4DCCD] bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="font-bold text-[#141416]">{table.display_name}</h2>
                  <p className="text-xs text-[#656058]">
                    {table.table_code} · {table.section} · {table.capacity} seats
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                    table.occupancy_status === 'available'
                      ? 'bg-emerald-100 text-emerald-900'
                      : table.occupancy_status === 'bill_requested'
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-sky-100 text-sky-900'
                  }`}
                >
                  {table.occupancy_status.replace('_', ' ')}
                </span>
              </div>

              {readyCount > 0 ? (
                <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900">
                  {readyCount} order(s) READY to serve!
                </p>
              ) : null}

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenTableSession(table)}
                  className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#141416] px-3 text-xs font-semibold text-[#E6C98B]"
                >
                  <Utensils className="h-3.5 w-3.5" aria-hidden="true" />
                  {sess ? `Manage (${tableOrders.length} orders)` : 'Seat Guests'}
                </button>
                {sess && sess.status === 'open' ? (
                  <button
                    type="button"
                    onClick={() => handleRequestBill(table)}
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-[#C9A45C] px-3 text-xs font-semibold text-[#9E7B38]"
                  >
                    <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                    Bill
                  </button>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>

      <ModalDialog
        open={Boolean(selectedTable)}
        onClose={() => setSelectedTable(null)}
        title={selectedTable ? `${selectedTable.table_code} · ${selectedTable.display_name}` : ''}
      >
        {selectedTable && selectedSession ? (
          <div className="space-y-5">
            <form onSubmit={handleWaiterAddOrder} className="space-y-3 rounded-xl border border-[#E4DCCD] bg-white p-4">
              <h2 className="text-sm font-bold">Add Dish to Table Session</h2>
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="Select dish"
                  required
                  value={addDishId}
                  onChange={(e) => setAddDishId(e.target.value)}
                  className="min-h-11 flex-1 rounded-xl border border-[#E4DCCD] px-3 text-sm"
                >
                  <option value="">Choose a dish...</option>
                  {menuItems.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.titles.en} ({formatPaise(m.price_paise)})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={20}
                  aria-label="Quantity"
                  value={addQty}
                  onChange={(e) => setAddQty(Math.max(1, Number(e.target.value)))}
                  className="min-h-11 w-20 rounded-xl border border-[#E4DCCD] px-3 text-sm"
                />
                <button
                  type="submit"
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-[#141416] px-4 text-xs font-semibold text-[#E6C98B]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Send
                </button>
              </div>
            </form>

            <div className="space-y-3">
              <h2 className="text-sm font-bold">Active Table Orders</h2>
              {selectedOrders.length === 0 ? (
                <p className="text-xs text-[#656058]">No orders placed in this session yet.</p>
              ) : (
                selectedOrders.map((ord) => (
                  <div key={ord.id} className="rounded-xl border border-[#E4DCCD] bg-white p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold">{ord.order_number}</span>
                      <StatusBadge status={ord.status} />
                    </div>
                    <ul className="mt-2 space-y-1 text-xs">
                      {ord.order_items.map((item) => (
                        <li key={item.id} className="flex justify-between">
                          <span>
                            {item.quantity} × {item.item_name_snapshot}
                          </span>
                          <span>{formatPaise(item.line_total_paise)}</span>
                        </li>
                      ))}
                    </ul>
                    {ord.status === 'READY' ? (
                      <button
                        type="button"
                        onClick={() => handleMarkServed(ord)}
                        className="mt-3 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-700 text-xs font-semibold text-white"
                      >
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        Mark Order Served
                      </button>
                    ) : null}
                    {['SERVED', 'COMPLETED'].includes(ord.status) ? (
                      <button
                        type="button"
                        onClick={() => handleAwardStamp(ord)}
                        className="mt-2 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-[#C9A45C] text-xs font-semibold text-[#9E7B38]"
                      >
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        Award Loyalty Stamp
                      </button>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </div>
        ) : null}
      </ModalDialog>
    </StaffShell>
  );
}

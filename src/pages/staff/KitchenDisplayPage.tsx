import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Check, Clock, Flame, Volume2, VolumeX } from 'lucide-react';
import { StaffShell } from '../../components/layout/StaffShell';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import type { KitchenItemStatus, KitchenStation, Order, OrderStatus } from '../../types/domain';

function playKitchenChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.42);
  } catch {
    // Ignore autoplay restriction before user interaction
  }
}

export function KitchenDisplayPage() {
  const { profile } = useAuth();
  const [stations, setStations] = useState<KitchenStation[]>([]);
  const [selectedStation, setSelectedStation] = useState<string>('all');
  const [orders, setOrders] = useState<Order[]>([]);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const prevNewCountRef = useRef<number>(0);

  const loadKdsData = useCallback(async () => {
    if (!supabase) return;
    const [stationRes, ordRes] = await Promise.all([
      supabase.from('kitchen_stations').select('*').eq('is_active', true).order('sort_order'),
      supabase
        .from('orders')
        .select('*, dining_tables(table_code, display_name), order_items(*)')
        .in('status', ['NEW', 'ACCEPTED', 'PREPARING', 'READY'])
        .order('created_at', { ascending: true }),
    ]);

    if (stationRes.data) setStations(stationRes.data as KitchenStation[]);
    if (ordRes.data) {
      const nextOrders = ordRes.data as Order[];
      const newCount = nextOrders.filter((o) => o.status === 'NEW').length;
      if (newCount > prevNewCountRef.current && soundEnabled) {
        playKitchenChime();
      }
      prevNewCountRef.current = newCount;
      setOrders(nextOrders);
    }
  }, [soundEnabled]);

  useEffect(() => {
    if (profile?.assigned_station_id) {
      setSelectedStation(profile.assigned_station_id);
    }
  }, [profile]);

  useEffect(() => {
    loadKdsData();
    const timer = window.setInterval(() => setNowMs(Date.now()), 15000);
    if (!supabase) return () => window.clearInterval(timer);

    const ch = supabase
      .channel('kds_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => loadKdsData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items' }, () => loadKdsData())
      .subscribe();

    return () => {
      window.clearInterval(timer);
      supabase?.removeChannel(ch);
    };
  }, [loadKdsData]);

  const updateOrderStatus = async (order: Order, nextStatus: OrderStatus) => {
    if (!supabase || !profile) return;
    await supabase.from('orders').update({ status: nextStatus }).eq('id', order.id);
    await supabase
      .from('order_items')
      .update({ kitchen_status: nextStatus as KitchenItemStatus })
      .eq('order_id', order.id)
      .neq('kitchen_status', 'CANCELLED');

    await supabase.from('kitchen_events').insert({
      order_id: order.id,
      from_status: order.status,
      to_status: nextStatus,
      actor_id: profile.id,
      notes: `KDS transition by ${profile.full_name}`,
    });
    await loadKdsData();
  };

  const updateItemStatus = async (order: Order, itemId: string, currentStatus: KitchenItemStatus, nextStatus: KitchenItemStatus) => {
    if (!supabase || !profile) return;
    await supabase.from('order_items').update({ kitchen_status: nextStatus }).eq('id', itemId);
    await supabase.from('kitchen_events').insert({
      order_id: order.id,
      order_item_id: itemId,
      from_status: currentStatus,
      to_status: nextStatus,
      actor_id: profile.id,
    });
    await loadKdsData();
  };

  const visibleOrders = useMemo(() => {
    if (selectedStation === 'all') return orders;
    return orders
      .map((o) => ({
        ...o,
        order_items: o.order_items.filter((i) => i.kitchen_station_id === selectedStation),
      }))
      .filter((o) => o.order_items.length > 0);
  }, [orders, selectedStation]);

  return (
    <StaffShell title="Kitchen Display System">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold">Live Kitchen Queue</h1>
          <p className="text-xs text-[#656058]">
            Station routing & real-time order firing · Financial settings restricted
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            aria-pressed={soundEnabled}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#E4DCCD] bg-white px-3.5 text-xs font-semibold"
          >
            {soundEnabled ? <Volume2 className="h-4 w-4 text-[#9E7B38]" aria-hidden="true" /> : <VolumeX className="h-4 w-4 text-stone-400" aria-hidden="true" />}
            {soundEnabled ? 'Sound Alerts On' : 'Alerts Muted'}
          </button>

          <select
            aria-label="Filter by kitchen station"
            value={selectedStation}
            onChange={(e) => setSelectedStation(e.target.value)}
            className="min-h-10 rounded-xl border border-[#E4DCCD] bg-white px-3 text-xs font-semibold"
          >
            <option value="all">All Kitchen Stations</option>
            {stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {visibleOrders.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-[#E4DCCD] bg-white p-12 text-center text-sm text-[#656058]">
          No active tickets in the kitchen queue.
        </div>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleOrders.map((order) => {
            const ageMins = Math.max(0, Math.floor((nowMs - new Date(order.created_at).getTime()) / 60000));
            const isNew = order.status === 'NEW';
            return (
              <article
                key={order.id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-sm ${
                  isNew ? 'border-amber-500 ring-2 ring-amber-400/40' : 'border-[#E4DCCD]'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2 border-b border-[#F2ECE1] pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        {isNew ? <Bell className="h-4 w-4 animate-bounce text-amber-600" aria-hidden="true" /> : null}
                        <h2 className="text-base font-bold">{order.order_number}</h2>
                      </div>
                      <p className="text-xs font-semibold text-[#9E7B38]">
                        {order.dining_tables?.table_code} · {order.dining_tables?.display_name}
                      </p>
                    </div>
                    <div className="text-right">
                      <StatusBadge status={order.status} />
                      <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#656058]">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {ageMins}m ago
                      </p>
                    </div>
                  </div>

                  {order.special_instructions ? (
                    <p className="mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-950">
                      Ticket Note: {order.special_instructions}
                    </p>
                  ) : null}

                  <ul className="mt-3 space-y-2.5">
                    {order.order_items.map((item) => (
                      <li key={item.id} className="rounded-xl border border-[#F2ECE1] bg-[#FAF7F2] p-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-bold">
                              {item.quantity} × {item.item_name_snapshot}
                            </p>
                            {item.addons_snapshot?.length > 0 ? (
                              <p className="text-xs text-[#656058]">
                                + {item.addons_snapshot.map((a) => a.name).join(', ')}
                              </p>
                            ) : null}
                            {item.special_instructions ? (
                              <p className="text-xs font-medium text-amber-800">
                                Note: {item.special_instructions}
                              </p>
                            ) : null}
                          </div>
                          <StatusBadge status={item.kitchen_status} />
                        </div>

                        <div className="mt-2 flex gap-1.5">
                          {item.kitchen_status === 'NEW' ? (
                            <button
                              type="button"
                              onClick={() => updateItemStatus(order, item.id, item.kitchen_status, 'PREPARING')}
                              className="rounded-lg bg-orange-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              Start Dish
                            </button>
                          ) : null}
                          {item.kitchen_status === 'PREPARING' || item.kitchen_status === 'ACCEPTED' ? (
                            <button
                              type="button"
                              onClick={() => updateItemStatus(order, item.id, item.kitchen_status, 'READY')}
                              className="rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              Mark Ready
                            </button>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-4 flex flex-wrap gap-2 border-t border-[#F2ECE1] pt-3">
                  {order.status === 'NEW' ? (
                    <button
                      type="button"
                      onClick={() => updateOrderStatus(order, 'ACCEPTED')}
                      className="inline-flex min-h-10 flex-1 items-center justify-center gap-1 rounded-xl bg-sky-700 px-3 text-xs font-semibold text-white"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      Accept
                    </button>
                  ) : null}
                  {['NEW', 'ACCEPTED'].includes(order.status) ? (
                    <button
                      type="button"
                      onClick={() => updateOrderStatus(order, 'PREPARING')}
                      className="inline-flex min-h-10 flex-1 items-center justify-center gap-1 rounded-xl bg-orange-600 px-3 text-xs font-semibold text-white"
                    >
                      <Flame className="h-4 w-4" aria-hidden="true" />
                      Fire Order
                    </button>
                  ) : null}
                  {['ACCEPTED', 'PREPARING'].includes(order.status) ? (
                    <button
                      type="button"
                      onClick={() => updateOrderStatus(order, 'READY')}
                      className="inline-flex min-h-10 flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      All Ready
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </StaffShell>
  );
}

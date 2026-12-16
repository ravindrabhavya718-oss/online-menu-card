import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  ChefHat,
  CreditCard,
  Gift,
  LayoutDashboard,
  QrCode,
  Receipt,
  Settings,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { StaffShell } from '../../components/layout/StaffShell';
import { useAuth } from '../../context/AuthContext';
import { formatPaise } from '../../lib/money';
import { supabase } from '../../lib/supabase';
import { MenuManagerPanel } from './MenuManagerPanel';
import { OrdersPanel } from './OrdersPanel';
import { PaymentsPanel } from './PaymentsPanel';
import { ReportsPanel } from './ReportsPanel';
import { SettingsPanel } from './SettingsPanel';
import { StaffManagerPanel } from './StaffManagerPanel';
import { TableQrPanel } from './TableQrPanel';
import { LoyaltyManagerPanel } from './LoyaltyManagerPanel';

type AdminTab =
  | 'overview'
  | 'menu'
  | 'tables'
  | 'orders'
  | 'payments'
  | 'staff'
  | 'reports'
  | 'loyalty'
  | 'settings';

const TABS: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'menu', label: 'Menu & Languages', icon: UtensilsCrossed },
  { id: 'tables', label: 'Tables & QR', icon: QrCode },
  { id: 'orders', label: 'Orders', icon: ChefHat },
  { id: 'payments', label: 'Payments & Refunds', icon: CreditCard },
  { id: 'staff', label: 'Staff & Roles', icon: Users },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'loyalty', label: 'Loyalty', icon: Gift },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function AdminDashboardPage() {
  const { profile } = useAuth();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [kpis, setKpis] = useState({
    todayRevenuePaise: 0,
    ordersReceived: 0,
    completedOrders: 0,
    pendingOrders: 0,
    activeTables: 0,
    capturedPaymentsCount: 0,
  });
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    if (!supabase) {
      setOverviewError('Supabase backend is not configured.');
      setOverviewLoading(false);
      return;
    }
    setOverviewLoading(true);
    setOverviewError(null);
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const iso = todayStart.toISOString();

    const [ordRes, payRes, sessRes] = await Promise.all([
      supabase.from('orders').select('status').gte('created_at', iso),
      supabase.from('payments').select('amount_paise').eq('status', 'captured').gte('created_at', iso),
      supabase.from('table_sessions').select('id').in('status', ['open', 'bill_requested', 'settled']),
    ]);

    if (ordRes.error || payRes.error || sessRes.error) {
      setOverviewError('Unable to load dashboard metrics from Supabase. Please retry or contact the owner.');
      setOverviewLoading(false);
      return;
    }

    const orders = ordRes.data ?? [];
    const payments = payRes.data ?? [];
    setKpis({
      todayRevenuePaise: payments.reduce((s, p) => s + Number(p.amount_paise ?? 0), 0),
      ordersReceived: orders.length,
      completedOrders: orders.filter((o) => o.status === 'COMPLETED' || o.status === 'SERVED').length,
      pendingOrders: orders.filter((o) => ['NEW', 'ACCEPTED', 'PREPARING', 'READY'].includes(o.status)).length,
      activeTables: (sessRes.data ?? []).length,
      capturedPaymentsCount: payments.length,
    });
    setOverviewLoading(false);
  }, []);
  const visibleTabs = profile?.role_code === 'owner'
    ? TABS
    : TABS.filter((item) => item.id !== 'staff');

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  return (
    <StaffShell title="Owner & Manager Suite">
      <div className="no-print mb-6 flex gap-2 overflow-x-auto pb-2" role="tablist" aria-label="Admin sections">
        {visibleTabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition ${
                active
                  ? 'bg-[#141416] text-[#E6C98B]'
                  : 'border border-[#E4DCCD] bg-white text-[#141416] hover:border-[#C9A45C]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'overview' ? (
        <section aria-label="Overview Metrics" className="space-y-6">
          {overviewLoading ? (
            <p role="status" className="text-sm text-[#656058]">Loading dashboard metrics…</p>
          ) : overviewError ? (
            <p role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-800">
              {overviewError}
            </p>
          ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <article className="rounded-2xl border border-[#E4DCCD] bg-white p-5">
              <p className="text-xs font-medium text-[#656058]">Today&apos;s Captured Revenue</p>
              <p className="mt-2 font-display text-3xl font-bold text-[#141416]">
                {formatPaise(kpis.todayRevenuePaise)}
              </p>
            </article>
            <article className="rounded-2xl border border-[#E4DCCD] bg-white p-5">
              <p className="text-xs font-medium text-[#656058]">Orders Received Today</p>
              <p className="mt-2 font-display text-3xl font-bold text-[#141416]">{kpis.ordersReceived}</p>
            </article>
            <article className="rounded-2xl border border-[#E4DCCD] bg-white p-5">
              <p className="text-xs font-medium text-[#656058]">Pending Kitchen / Service Orders</p>
              <p className="mt-2 font-display text-3xl font-bold text-amber-700">{kpis.pendingOrders}</p>
            </article>
            <article className="rounded-2xl border border-[#E4DCCD] bg-white p-5">
              <p className="text-xs font-medium text-[#656058]">Completed / Served Today</p>
              <p className="mt-2 font-display text-3xl font-bold text-emerald-800">{kpis.completedOrders}</p>
            </article>
            <article className="rounded-2xl border border-[#E4DCCD] bg-white p-5">
              <p className="text-xs font-medium text-[#656058]">Active Seated Tables</p>
              <p className="mt-2 font-display text-3xl font-bold text-[#141416]">{kpis.activeTables}</p>
            </article>
            <article className="rounded-2xl border border-[#E4DCCD] bg-white p-5">
              <p className="text-xs font-medium text-[#656058]">Settled Transactions Today</p>
              <p className="mt-2 font-display text-3xl font-bold text-[#141416]">{kpis.capturedPaymentsCount}</p>
            </article>
          </div>
          )}

          <div className="rounded-2xl border border-[#C9A45C]/40 bg-[#141416] p-6 text-[#FAF7F2]">
            <h2 className="font-display flex items-center gap-2 text-2xl font-semibold text-[#E6C98B]">
              <Receipt className="h-5 w-5" aria-hidden="true" />
              Operational Readiness Checklist
            </h2>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-[#D7D0C4]">
              <li>Customize restaurant name, address, phone, and accountant-verified tax rules in Settings.</li>
              <li>Generate, preview, and download unique QR codes for each active table under Tables &amp; QR.</li>
              <li>Configure Razorpay secrets in Supabase Edge Function Secrets before enabling live online payments.</li>
            </ul>
          </div>
        </section>
      ) : null}

      {tab === 'menu' ? <MenuManagerPanel /> : null}
      {tab === 'tables' ? <TableQrPanel /> : null}
      {tab === 'orders' ? <OrdersPanel /> : null}
      {tab === 'payments' ? <PaymentsPanel /> : null}
      {tab === 'staff' ? <StaffManagerPanel /> : null}
      {tab === 'reports' ? <ReportsPanel /> : null}
      {tab === 'loyalty' ? <LoyaltyManagerPanel /> : null}
      {tab === 'settings' ? <SettingsPanel /> : null}
    </StaffShell>
  );
}

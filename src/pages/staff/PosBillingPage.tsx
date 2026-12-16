import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  FileDown,
  Gift,
  Lock,
  Receipt,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { StaffShell } from '../../components/layout/StaffShell';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { canAwardLoyaltyStamp } from '../../lib/loyalty';
import { calculateBillTotals, formatPaise, rupeesToPaise } from '../../lib/money';
import { buildInvoicePdfBytes } from '../../lib/pdf';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';
import { DEFAULT_PLACEHOLDER_SETTINGS } from '../../lib/menuData';
import type {
  Bill,
  DiningTable,
  Order,
  PaymentMethod,
  RestaurantSettings,
  TableSession,
} from '../../types/domain';

interface SessionRow extends TableSession {
  dining_tables?: DiningTable | null;
}

export function PosBillingPage() {
  const { profile } = useAuth();
  const [settings, setSettings] = useState<RestaurantSettings>(DEFAULT_PLACEHOLDER_SETTINGS);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [sessionOrders, setSessionOrders] = useState<Order[]>([]);
  const [activeBill, setActiveBill] = useState<Bill | null>(null);
  const [recentBills, setRecentBills] = useState<Bill[]>([]);

  const [discountRupees, setDiscountRupees] = useState('0');
  const [discountReason, setDiscountReason] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [payAmountRupees, setPayAmountRupees] = useState('');
  const [payReference, setPayReference] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loyaltyRewardId, setLoyaltyRewardId] = useState('');
  const [loyaltyCustomerId, setLoyaltyCustomerId] = useState('');
  const [loyaltyCustomerName, setLoyaltyCustomerName] = useState('');
  const [loyaltyCustomerEmail, setLoyaltyCustomerEmail] = useState('');
  const [loyaltyStampAwarded, setLoyaltyStampAwarded] = useState(false);
  const [stampConfirmationOpen, setStampConfirmationOpen] = useState(false);
  const [loyaltyRewardMinimumBill, setLoyaltyRewardMinimumBill] = useState(0);
  const [loyaltyEligibleSubtotal, setLoyaltyEligibleSubtotal] = useState(0);
  const [loyaltyRewardLabel, setLoyaltyRewardLabel] = useState('');
  const [loyaltyRewardDiscountPreview, setLoyaltyRewardDiscountPreview] = useState(0);

  const loadPosOverview = useCallback(async () => {
    if (!supabase) return;
    const [setRes, sessRes, billRes] = await Promise.all([
      supabase.from('restaurant_settings').select('*').limit(1).maybeSingle(),
      supabase
        .from('table_sessions')
        .select('*, dining_tables(*)')
        .in('status', ['open', 'bill_requested', 'settled'])
        .order('opened_at', { ascending: false }),
      supabase
        .from('bills')
        .select('*, dining_tables(table_code, display_name), bill_items(*), payments(*)')
        .order('created_at', { ascending: false })
        .limit(15),
    ]);

    if (setRes.data) {
      const s = setRes.data as RestaurantSettings;
      setSettings(s);
    }
    if (sessRes.data) {
      setSessions(sessRes.data as SessionRow[]);
    }
    if (billRes.data) {
      setRecentBills(billRes.data as Bill[]);
    }
  }, []);

  const loadSelectedSession = useCallback(async (sessionId: string) => {
    if (!supabase || !sessionId) {
      setSessionOrders([]);
      setActiveBill(null);
      setLoyaltyCustomerId('');
      setLoyaltyCustomerName('');
      setLoyaltyCustomerEmail('');
      setLoyaltyRewardId('');
      setLoyaltyStampAwarded(false);
      setLoyaltyRewardMinimumBill(0);
      setLoyaltyEligibleSubtotal(0);
      setLoyaltyRewardLabel('');
      setLoyaltyRewardDiscountPreview(0);
      return;
    }
    const [ordRes, billRes] = await Promise.all([
      supabase
        .from('orders')
        .select('*, order_items(*)')
        .eq('table_session_id', sessionId)
        .order('created_at', { ascending: true }),
      supabase
        .from('bills')
        .select('*, dining_tables(table_code, display_name), bill_items(*), payments(*)')
        .eq('table_session_id', sessionId)
        .neq('status', 'cancelled')
        .maybeSingle(),
    ]);

    setSessionOrders((ordRes.data as Order[]) ?? []);
    const b = (billRes.data as Bill | null) ?? null;
    setActiveBill(b);
    const loyaltyRes = await invokeEdgeFunction<{
      customer_user_id: string | null;
      customer_name: string | null;
      customer_email: string | null;
      reward_id: string | null;
      applied_reward_id: string | null;
      applied_reward_label: string | null;
      applied_discount_paise: number;
      reward_minimum_bill_paise: number;
      reward_label: string | null;
      reward_discount_paise_preview: number;
      eligible_subtotal_paise: number;
      stamp_awarded: boolean;
    }>('loyalty-manage', {
      action: 'get_session_loyalty',
      table_session_id: sessionId,
    });
    if (loyaltyRes.error) setFeedback(loyaltyRes.error);
    const customerId = loyaltyRes.data?.customer_user_id ?? null;
    setLoyaltyCustomerId(customerId ?? '');
    setLoyaltyCustomerName(loyaltyRes.data?.customer_name ?? '');
    setLoyaltyCustomerEmail(loyaltyRes.data?.customer_email ?? '');
    setLoyaltyRewardId(loyaltyRes.data?.applied_reward_id ?? loyaltyRes.data?.reward_id ?? '');
    setLoyaltyStampAwarded(loyaltyRes.data?.stamp_awarded ?? false);
    setLoyaltyRewardMinimumBill(loyaltyRes.data?.reward_minimum_bill_paise ?? 0);
    setLoyaltyEligibleSubtotal(loyaltyRes.data?.eligible_subtotal_paise ?? 0);
    setLoyaltyRewardLabel(
      b?.loyalty_reward_id
        ? b.loyalty_reward_label ?? 'RK Rewards benefit'
        : loyaltyRes.data?.reward_label ?? ''
    );
    setLoyaltyRewardDiscountPreview(
      b?.loyalty_reward_id
        ? b.loyalty_discount_paise
        : loyaltyRes.data?.reward_discount_paise_preview ?? 0
    );
    if (b && b.outstanding_paise > 0) {
      setPayAmountRupees((b.outstanding_paise / 100).toFixed(2));
    } else {
      setPayAmountRupees('');
    }
  }, []);

  useEffect(() => {
    loadPosOverview();
    if (!supabase) return;
    const ch = supabase
      .channel('pos_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        loadPosOverview();
        if (selectedSessionId) loadSelectedSession(selectedSessionId);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bills' }, () => {
        loadPosOverview();
        if (selectedSessionId) loadSelectedSession(selectedSessionId);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, () => {
        loadPosOverview();
        if (selectedSessionId) loadSelectedSession(selectedSessionId);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'table_sessions' }, () => {
        loadPosOverview();
        if (selectedSessionId) loadSelectedSession(selectedSessionId);
      })
      .subscribe();

    return () => {
      supabase?.removeChannel(ch);
    };
  }, [loadPosOverview, loadSelectedSession, selectedSessionId]);

  useEffect(() => {
    if (selectedSessionId) loadSelectedSession(selectedSessionId);
  }, [selectedSessionId, loadSelectedSession]);

  const previewTotals = useMemo(() => {
    const subtotalPaise = sessionOrders
      .filter((o) => o.status !== 'CANCELLED')
      .reduce(
        (sum, o) =>
          sum +
          o.order_items
            .filter((i) => i.kitchen_status !== 'CANCELLED')
            .reduce((s, i) => s + i.line_total_paise, 0),
        0
      );
    const loyaltyDiscountPaise =
      loyaltyRewardId && loyaltyEligibleSubtotal >= loyaltyRewardMinimumBill
        ? loyaltyRewardDiscountPreview
        : 0;

    return calculateBillTotals({
      subtotalPaise,
      discountPaise: rupeesToPaise(discountRupees),
      loyaltyDiscountPaise,
      serviceChargeBps: settings.service_charge_bps,
      taxEnabled: settings.tax_enabled,
      taxVerified: settings.tax_verified,
      taxRateBps: settings.tax_rate_bps,
      taxInclusive: settings.tax_inclusive,
      taxTreatment: settings.tax_treatment,
      taxDiscountReducesTaxableValue: settings.tax_discount_reduces_taxable_value,
    });
  }, [sessionOrders, discountRupees, loyaltyRewardId, loyaltyRewardMinimumBill, loyaltyEligibleSubtotal, loyaltyRewardDiscountPreview, settings]);

  const handleFinalizeBill = async () => {
    if (!supabase || !profile || !selectedSessionId) return;
    if (previewTotals.loyaltyDiscountPaise > 0 && rupeesToPaise(discountRupees) > 0) {
      setFeedback('The RK Rewards benefit cannot be combined with another discount. Clear the authorized discount before finalizing this invoice.');
      return;
    }
    if (settings.tax_enabled && (!settings.tax_verified || !settings.tax_verification_reference.trim())) {
      setFeedback('Tax calculation is enabled but not tax-professionally verified. Ask the owner to verify the tax configuration or disable tax before finalizing.');
      return;
    }
    setBusy(true);
    setFeedback(null);
    const { data, error } = await supabase.rpc('consolidate_and_finalize_bill', {
      p_table_session_id: selectedSessionId,
      p_discount_paise: rupeesToPaise(discountRupees),
      p_discount_reason: discountReason.trim(),
      p_actor_id: profile.id,
      p_idempotency_key: `bill_${selectedSessionId}`,
      p_loyalty_reward_id:
        loyaltyRewardId && previewTotals.loyaltyDiscountPaise > 0 ? loyaltyRewardId : null,
    });
    setBusy(false);

    if (error) {
      setFeedback(error.message);
      return;
    }
    const res = data as {
      invoice_number?: string;
      loyalty_discount_paise?: number;
      loyalty_reward_label?: string;
    };
    const loyaltyDiscountPaise = res.loyalty_discount_paise ?? 0;
    const loyaltyMessage = loyaltyDiscountPaise > 0
      ? ` ${res.loyalty_reward_label ?? loyaltyRewardLabel} of ${formatPaise(loyaltyDiscountPaise, settings.currency_symbol)} is on the invoice and will be redeemed when fully paid.`
      : loyaltyRewardId
        ? ' No eligible subtotal was confirmed for this bill, so the reward remains available for a future eligible visit.'
        : '';
    setFeedback(`Finalized immutable invoice ${res.invoice_number ?? ''}.${loyaltyMessage}`);
    await loadPosOverview();
    await loadSelectedSession(selectedSessionId);
  };

  const handleAwardCashierStamp = async () => {
    if (!activeBill || !loyaltyCustomerId) {
      setFeedback('No Google account is linked to this table session. Ask the customer to sign in through Join RK Rewards on the table menu.');
      return;
    }
    if (!canAwardLoyaltyStamp(activeBill, sessionOrders, true)) {
      setFeedback('A fully paid bill and a completed order are required before awarding a stamp.');
      return;
    }
    const eligibleOrder = sessionOrders.find((order) => order.status === 'COMPLETED');
    if (!eligibleOrder) return;
    setBusy(true);
    const res = await invokeEdgeFunction<{ result?: { already_processed?: boolean } }>('loyalty-manage', {
      action: 'award_stamp',
      table_session_id: selectedSessionId,
      order_id: eligibleOrder.id,
      bill_id: activeBill.id,
      customer_user_id: loyaltyCustomerId,
    });
    setBusy(false);
    setStampConfirmationOpen(false);
    if (res.error || !res.data?.result) {
      setFeedback(res.error ?? 'The loyalty service did not confirm the stamp award.');
      return;
    }
    setLoyaltyStampAwarded(true);
    setFeedback(
      res.data.result.already_processed
        ? 'This table session has already earned its RK Rewards stamp.'
        : 'You earned 1 RK Rewards stamp!'
    );
    await loadSelectedSession(selectedSessionId);
  };

  const handleCounterPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !profile || !activeBill) return;
    const amountPaise = rupeesToPaise(payAmountRupees);
    if (amountPaise <= 0) {
      setFeedback('Enter a valid payment amount.');
      return;
    }

    setBusy(true);
    setFeedback(null);
    const { error } = await supabase.rpc('record_payment_settlement', {
      p_bill_id: activeBill.id,
      p_channel: 'counter',
      p_method: payMethod,
      p_amount_paise: amountPaise,
      p_gateway_name: payMethod === 'pos_card' ? 'pos_terminal' : 'counter',
      p_gateway_order_id: null,
      p_gateway_payment_id: payReference.trim() || null,
      p_signature_verified: false,
      p_cashier_id: profile.id,
      p_idempotency_key: `ctr_${activeBill.id}_${crypto.randomUUID()}`,
      p_metadata: { recorded_by: profile.full_name },
    });
    setBusy(false);

    if (error) {
      setFeedback(error.message);
      return;
    }

    setPayReference('');
    setFeedback('Counter payment recorded accurately.');
    await loadPosOverview();
    await loadSelectedSession(selectedSessionId);
  };

  const handleCloseTableSession = async () => {
    if (!supabase || !profile || !selectedSessionId || !activeBill) return;
    if (activeBill.outstanding_paise > 0) {
      setFeedback('Table session cannot close while an outstanding balance remains.');
      return;
    }
    const sess = sessions.find((s) => s.id === selectedSessionId);
    if (!sess) return;

    setBusy(true);
    await supabase
      .from('table_sessions')
      .update({ status: 'closed', closed_at: new Date().toISOString(), closed_by: profile.id })
      .eq('id', sess.id);
    await supabase.from('dining_tables').update({ occupancy_status: 'available' }).eq('id', sess.table_id);
    await supabase.from('audit_logs').insert({
      actor_id: profile.id,
      actor_role: profile.role_code,
      action: 'table_session.closed',
      entity_type: 'table_sessions',
      entity_id: sess.id,
    });
    setBusy(false);
    setSelectedSessionId('');
    setActiveBill(null);
    setFeedback('Table session settled and closed.');
    await loadPosOverview();
  };


  const handleDownloadPdf = async (bill: Bill) => {
    const res = await invokeEdgeFunction<Blob>('generate-invoice-pdf', { bill_id: bill.id });
    if (res.data instanceof Blob) {
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${bill.invoice_number}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    const bytes = buildInvoicePdfBytes(bill);
    const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${bill.invoice_number}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleIssueCreditNote = async (bill: Bill) => {
    if (!supabase || !profile || !['owner', 'manager'].includes(profile.role_code)) return;
    const reason = window.prompt(`Enter authorized cancellation/credit note reason for ${bill.invoice_number}:`);
    if (!reason || reason.trim().length < 3) return;
    await supabase
      .from('bills')
      .update({
        status: 'credit_note_issued',
        cancelled_at: new Date().toISOString(),
        cancelled_by: profile.id,
        cancellation_reason: reason.trim(),
      })
      .eq('id', bill.id);
    await supabase.from('audit_logs').insert({
      actor_id: profile.id,
      actor_role: profile.role_code,
      action: 'bill.credit_note_issued',
      entity_type: 'bills',
      entity_id: bill.id,
      after_state: { reason: reason.trim() },
    });
    setFeedback(`Credit note / cancellation recorded for ${bill.invoice_number}.`);
    await loadPosOverview();
    if (selectedSessionId) await loadSelectedSession(selectedSessionId);
  };

  const dailySummary = useMemo(() => {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const todaysBills = recentBills.filter(
      (b) => b.finalized_at?.startsWith(todayPrefix) && b.status !== 'cancelled' && b.status !== 'credit_note_issued'
    );
    return {
      count: todaysBills.length,
      billedPaise: todaysBills.reduce((s, b) => s + b.grand_total_paise, 0),
      collectedPaise: todaysBills.reduce((s, b) => s + b.amount_paid_paise, 0),
    };
  }, [recentBills]);
  const billFullyPaid = Boolean(
    activeBill?.status === 'paid' &&
      activeBill.outstanding_paise === 0 &&
      activeBill.amount_paid_paise >= activeBill.grand_total_paise
  );
  const stampEligible = canAwardLoyaltyStamp(activeBill, sessionOrders, Boolean(loyaltyCustomerId));

  return (
    <StaffShell title="Cashier & POS Billing">
      <div className="no-print space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-semibold">POS Terminal & Settlement</h1>
            <p className="text-xs text-[#656058]">
              Consolidate table orders, generate immutable digital invoices, and accept split/partial payments.
            </p>
          </div>
          <div className="flex gap-3 text-xs">
            <div className="rounded-xl border border-[#E4DCCD] bg-white px-4 py-2">
              <span className="text-[#656058]">Today Invoices:</span>{' '}
              <strong>{dailySummary.count}</strong>
            </div>
            <div className="rounded-xl border border-[#E4DCCD] bg-white px-4 py-2">
              <span className="text-[#656058]">Collected:</span>{' '}
              <strong>{formatPaise(dailySummary.collectedPaise, settings.currency_symbol)}</strong>
            </div>
            <button
              type="button"
              onClick={loadPosOverview}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#E4DCCD] bg-white px-3 font-semibold"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </button>
          </div>
        </div>

        {feedback ? (
          <div role="status" className="rounded-xl border border-[#C9A45C] bg-[#F2ECE1] px-4 py-3 text-xs font-semibold">
            {feedback}
          </div>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          {/* Active Sessions Sidebar */}
          <aside className="space-y-3 rounded-2xl border border-[#E4DCCD] bg-white p-4">
            <h2 className="text-sm font-bold tracking-wide uppercase">Active Table Sessions</h2>
            {sessions.length === 0 ? (
              <p className="text-xs text-[#656058]">No open table sessions right now.</p>
            ) : (
              <ul className="space-y-2">
                {sessions.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedSessionId(s.id)}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        selectedSessionId === s.id
                          ? 'border-[#141416] bg-[#141416] text-[#FAF7F2]'
                          : 'border-[#E4DCCD] bg-[#FAF7F2] hover:border-[#C9A45C]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold">
                          {s.dining_tables?.table_code} · {s.dining_tables?.display_name}
                        </span>
                        <span className="rounded-full bg-[#C9A45C]/20 px-2 py-0.5 text-[10px] font-semibold uppercase text-[#E6C98B]">
                          {s.status.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] opacity-80">
                        Opened {new Date(s.opened_at).toLocaleTimeString()}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>

          {/* Main POS Workspace */}
          <section className="space-y-6 rounded-2xl border border-[#E4DCCD] bg-white p-5">
            {!selectedSessionId ? (
              <p className="py-12 text-center text-sm text-[#656058]">
                Select an active table session from the left to preview or finalize billing.
              </p>
            ) : (
              <>
                <div>
                  <h2 className="font-display text-2xl font-semibold">
                    Consolidated Orders ({sessionOrders.length})
                  </h2>
                  <div className="mt-3 space-y-2">
                    {sessionOrders.map((ord) => (
                      <div key={ord.id} className="rounded-xl border border-[#F2ECE1] bg-[#FAF7F2] p-3 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-bold">{ord.order_number}</span>
                          <StatusBadge status={ord.status} />
                        </div>
                        <ul className="mt-2 space-y-1">
                          {ord.order_items.map((item) => (
                            <li key={item.id} className="flex justify-between">
                              <span>
                                {item.quantity} × {item.item_name_snapshot}
                              </span>
                              <span className="font-semibold">
                                {formatPaise(item.line_total_paise, settings.currency_symbol)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>

                {!activeBill ? (
                  <div className="space-y-4 rounded-2xl border border-[#C9A45C]/40 bg-[#FAF7F2] p-4">
                    <h3 className="text-sm font-bold">Bill Preview & Tax Summary</h3>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="pos-discount" className="mb-1 block text-xs font-medium">
                          Authorized Discount ({settings.currency_symbol})
                        </label>
                        <input
                          id="pos-discount"
                          type="number"
                          min="0"
                          step="0.01"
                          value={discountRupees}
                          onChange={(e) => setDiscountRupees(e.target.value)}
                          disabled={Boolean(loyaltyRewardId && previewTotals.loyaltyDiscountPaise > 0)}
                          className="min-h-10 w-full rounded-xl border border-[#E4DCCD] bg-white px-3 text-sm"
                        />
                      </div>
                      <div>
                        <label htmlFor="pos-discount-reason" className="mb-1 block text-xs font-medium">
                          Discount Reason (Required if &gt; 0)
                        </label>
                        <input
                          id="pos-discount-reason"
                          type="text"
                          value={discountReason}
                          onChange={(e) => setDiscountReason(e.target.value)}
                          disabled={Boolean(loyaltyRewardId && previewTotals.loyaltyDiscountPaise > 0)}
                          className="min-h-10 w-full rounded-xl border border-[#E4DCCD] bg-white px-3 text-sm"
                        />
                      </div>
                    </div>

                    {loyaltyRewardId && previewTotals.loyaltyDiscountPaise > 0 ? (
                      <p className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
                        The linked customer's unlocked {loyaltyRewardLabel || 'RK Rewards benefit'} will apply to this eligible bill. It is redeemed only after the invoice is fully paid.
                      </p>
                    ) : loyaltyRewardId ? (
                      <p className="rounded-xl border border-[#E4DCCD] bg-[#FAF7F2] p-3 text-xs text-[#656058]">
                        {loyaltyRewardLabel || 'An RK Rewards benefit'} is available for the next eligible visit once its eligible subtotal reaches{' '}
                        {formatPaise(loyaltyRewardMinimumBill, settings.currency_symbol)}.
                      </p>
                    ) : null}
                    {settings.tax_enabled && (!settings.tax_verified || !settings.tax_verification_reference.trim()) ? (
                      <p role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-semibold text-rose-900">
                        Tax is enabled but its rate and treatment have not been verified. New invoices are blocked until the owner updates settings with the tax professional's verified configuration.
                      </p>
                    ) : null}

                    <dl className="space-y-1 border-t border-[#E4DCCD] pt-3 text-sm">
                      <div className="flex justify-between">
                        <dt>Original food subtotal</dt>
                        <dd>{formatPaise(previewTotals.subtotalPaise, settings.currency_symbol)}</dd>
                      </div>
                      {previewTotals.discountPaise > 0 ? (
                        <div className="flex justify-between text-emerald-800">
                          <dt>Other authorized discount</dt>
                          <dd>-{formatPaise(previewTotals.discountPaise, settings.currency_symbol)}</dd>
                        </div>
                      ) : null}
                      {previewTotals.loyaltyDiscountPaise > 0 ? (
                        <div className="flex justify-between text-emerald-800">
                          <dt>{loyaltyRewardLabel || 'RK Rewards benefit'}</dt>
                          <dd>-{formatPaise(previewTotals.loyaltyDiscountPaise, settings.currency_symbol)}</dd>
                        </div>
                      ) : null}
                      <div className="flex justify-between">
                        <dt>GST taxable value</dt>
                        <dd>{formatPaise(previewTotals.taxablePaise, settings.currency_symbol)}</dd>
                      </div>
                      {previewTotals.serviceChargePaise > 0 ? (
                        <div className="flex justify-between">
                          <dt>Service charge</dt>
                          <dd>{formatPaise(previewTotals.serviceChargePaise, settings.currency_symbol)}</dd>
                        </div>
                      ) : null}
                      {previewTotals.taxBreakdown.map((line) => (
                        <div key={line.name} className="flex justify-between">
                          <dt>
                            {line.name} ({(line.rate_bps / 100).toFixed(line.rate_bps % 100 ? 3 : 2)}%{line.inclusive ? ', included' : ''})
                          </dt>
                          <dd>{formatPaise(line.amount_paise, settings.currency_symbol)}</dd>
                        </div>
                      ))}
                      <div className="flex justify-between">
                        <dt>
                          {settings.tax_name} total ({settings.tax_enabled && settings.tax_verified ? `${(settings.tax_rate_bps / 100).toFixed(2)}%${settings.tax_inclusive ? ', included' : ''}` : 'not activated'})
                        </dt>
                        <dd>{formatPaise(previewTotals.taxAmountPaise, settings.currency_symbol)}</dd>
                      </div>
                      <div className="flex justify-between border-t border-[#E4DCCD] pt-2 text-base font-bold">
                        <dt>Estimated Payable</dt>
                        <dd>{formatPaise(previewTotals.grandTotalPaise, settings.currency_symbol)}</dd>
                      </div>
                    </dl>

                    <button
                      type="button"
                      disabled={busy || previewTotals.subtotalPaise === 0}
                      onClick={handleFinalizeBill}
                      className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#141416] text-sm font-semibold text-[#E6C98B] disabled:opacity-50"
                    >
                      <Lock className="h-4 w-4" aria-hidden="true" />
                      Generate Final Immutable Invoice
                    </button>
                  </div>
                ) : (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#C9A45C]/40 bg-[#F2ECE1] p-4">
                      <div>
                        <p className="text-xs font-semibold text-[#9E7B38]">
                          IMMUTABLE INVOICE · {activeBill.invoice_number}
                        </p>
                        <p className="text-lg font-bold">
                          Total: {formatPaise(activeBill.grand_total_paise, settings.currency_symbol)} · Due:{' '}
                          {formatPaise(activeBill.outstanding_paise, settings.currency_symbol)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {stampEligible && !loyaltyStampAwarded ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setStampConfirmationOpen(true)}
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-emerald-700 px-4 text-xs font-semibold text-emerald-800 disabled:opacity-50"
                          >
                            <Gift className="h-4 w-4" aria-hidden="true" />
                            Award Loyalty Stamp
                          </button>
                        ) : null}
                        {loyaltyStampAwarded ? (
                          <span className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-100 px-4 text-xs font-semibold text-emerald-900">
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            Loyalty Stamp Awarded
                          </span>
                        ) : null}
                        {activeBill.loyalty_reward_id ? (
                          <span className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-100 px-4 text-xs font-semibold text-emerald-900">
                            <Gift className="h-4 w-4" aria-hidden="true" />
                            {activeBill.loyalty_reward_label || 'RK Rewards benefit applied'}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => handleDownloadPdf(activeBill)}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#141416] bg-white px-4 text-xs font-semibold"
                        >
                          <FileDown className="h-4 w-4" aria-hidden="true" />
                          PDF
                        </button>
                        {profile && ['owner', 'manager'].includes(profile.role_code) ? (
                          <button
                            type="button"
                            onClick={() => handleIssueCreditNote(activeBill)}
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 text-xs font-semibold text-rose-800"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            Credit Note
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {billFullyPaid && !loyaltyCustomerId ? (
                      <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm leading-relaxed text-amber-950">
                        No Google account is linked to this table. Ask the customer to open the table menu, choose
                        {' '}Join RK Rewards, and sign in with Google. A stamp cannot be awarded to an unidentified or
                        {' '}unlinked customer.
                      </p>
                    ) : null}
                    {billFullyPaid && loyaltyCustomerId && !loyaltyStampAwarded ? (
                      <p className="rounded-xl border border-[#E4DCCD] bg-[#FAF7F2] p-3 text-xs text-[#656058]">
                        Google account linked to this table: <strong>{loyaltyCustomerName || 'Verified customer'}</strong>
                        {loyaltyCustomerEmail ? ` · ${loyaltyCustomerEmail}` : ''}
                      </p>
                    ) : null}
                    {billFullyPaid && loyaltyCustomerId && !loyaltyStampAwarded && !stampEligible ? (
                      <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
                        A completed dining order is required before this linked customer can earn a stamp.
                      </p>
                    ) : null}

                    {activeBill.outstanding_paise > 0 ? (
                      <form onSubmit={handleCounterPayment} className="space-y-3 rounded-2xl border border-[#E4DCCD] p-4">
                        <h3 className="flex items-center gap-2 text-sm font-bold">
                          <CreditCard className="h-4 w-4 text-[#9E7B38]" aria-hidden="true" />
                          Record Counter / Split Payment
                        </h3>
                        <div className="grid gap-3 sm:grid-cols-3">
                          <div>
                            <label htmlFor="pay-method" className="mb-1 block text-xs font-medium">
                              Method
                            </label>
                            <select
                              id="pay-method"
                              value={payMethod}
                              onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                              className="min-h-11 w-full rounded-xl border border-[#E4DCCD] px-3 text-sm"
                            >
                              <option value="cash">Cash at Counter</option>
                              <option value="counter_upi">Counter UPI</option>
                              <option value="pos_card">POS Card Terminal</option>
                            </select>
                          </div>
                          <div>
                            <label htmlFor="pay-amt" className="mb-1 block text-xs font-medium">
                              Amount ({settings.currency_symbol}) — Supports Partial
                            </label>
                            <input
                              id="pay-amt"
                              type="number"
                              step="0.01"
                              min="0.01"
                              required
                              value={payAmountRupees}
                              onChange={(e) => setPayAmountRupees(e.target.value)}
                              className="min-h-11 w-full rounded-xl border border-[#E4DCCD] px-3 text-sm"
                            />
                          </div>
                          <div>
                            <label htmlFor="pay-ref" className="mb-1 block text-xs font-medium">
                              POS / UPI Reference
                            </label>
                            <input
                              id="pay-ref"
                              type="text"
                              value={payReference}
                              onChange={(e) => setPayReference(e.target.value)}
                              placeholder="Optional terminal ref"
                              className="min-h-11 w-full rounded-xl border border-[#E4DCCD] px-3 text-sm"
                            />
                          </div>
                        </div>
                        <button
                          type="submit"
                          disabled={busy}
                          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-700 px-5 text-xs font-semibold text-white"
                        >
                          <Receipt className="h-4 w-4" aria-hidden="true" />
                          Capture Payment
                        </button>
                      </form>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4">
                        <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
                          <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                          Invoice Paid in Full — Ready to Close Table Session
                        </div>
                        <button
                          type="button"
                          onClick={handleCloseTableSession}
                          disabled={busy}
                          className="min-h-10 rounded-xl bg-[#141416] px-5 text-xs font-semibold text-[#E6C98B]"
                        >
                          Close Table Session
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </div>

      <ModalDialog
        open={stampConfirmationOpen}
        onClose={() => setStampConfirmationOpen(false)}
        title="Confirm RK Rewards stamp"
        lightDismiss={false}
      >
        <p className="text-sm leading-relaxed text-[#656058]">
          Confirm one stamp for {loyaltyCustomerName || 'the Google account linked to this table'}
          {loyaltyCustomerEmail ? ` (${loyaltyCustomerEmail})` : ''}. This bill and session can earn only one stamp.
        </p>
        <div className="mt-5 flex flex-wrap justify-end gap-3">
          <button
            type="button"
            onClick={() => setStampConfirmationOpen(false)}
            className="min-h-11 rounded-xl border border-[#D8D0C2] px-5 text-sm font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleAwardCashierStamp()}
            className="min-h-11 rounded-xl bg-[#141416] px-5 text-sm font-semibold text-[#E6C98B] disabled:opacity-50"
          >
            Confirm Award
          </button>
        </div>
      </ModalDialog>
    </StaffShell>
  );
}

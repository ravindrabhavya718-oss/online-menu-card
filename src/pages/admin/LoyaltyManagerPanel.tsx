import { useCallback, useEffect, useState } from 'react';
import { Gift, Search, Settings, UserX } from 'lucide-react';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';
import type { LoyaltyAccount } from '../../types/domain';

interface LoyaltyReportResponse {
  accounts: LoyaltyAccount[];
  stamps: Array<Record<string, unknown>>;
  rewards: Array<Record<string, unknown>>;
  redemptions: Array<Record<string, unknown>>;
  adjustments: Array<Record<string, unknown>>;
}

export function LoyaltyManagerPanel() {
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed'>('percentage');
  const [discountValue, setDiscountValue] = useState('');
  const [minimumBill, setMinimumBill] = useState('0');
  const [maximumDiscount, setMaximumDiscount] = useState('0');
  const [validityDays, setValidityDays] = useState('30');
  const [combine, setCombine] = useState(false);
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [report, setReport] = useState<LoyaltyReportResponse | null>(null);

  const load = useCallback(async () => {
    const reports = await invokeEdgeFunction<LoyaltyReportResponse>('loyalty-manage', { action: 'reports' });
    if (reports.data) setReport(reports.data);
    if (supabase) {
      const { data } = await supabase
        .from('loyalty_settings')
        .select('*')
        .eq('singleton_key', true)
        .maybeSingle();
      if (data) {
        setDiscountType(data.discount_type === 'fixed' ? 'fixed' : 'percentage');
        setDiscountValue(data.is_configured ? String(data.discount_value) : '');
        setMinimumBill((data.minimum_bill_paise / 100).toFixed(2));
        setMaximumDiscount((data.maximum_discount_paise / 100).toFixed(2));
        setValidityDays(String(data.validity_days));
        setCombine(data.can_combine_discounts === true);
      }
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const saveSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = discountType === 'percentage'
      ? Number(discountValue)
      : Math.round(Number(discountValue) * 100);
    const res = await invokeEdgeFunction('loyalty-manage', {
      action: 'configure',
      discount_type: discountType,
      discount_value: value,
      minimum_bill_paise: Math.round(Number(minimumBill) * 100),
      maximum_discount_paise: Math.round(Number(maximumDiscount) * 100),
      validity_days: Number(validityDays),
      applies_to_next_bill: true,
      can_combine_discounts: combine,
    });
    setFeedback(res.error ?? 'Loyalty discount configuration saved.');
    await load();
  };

  const adjustAccount = async (account: LoyaltyAccount, adjustmentType: 'SUSPEND' | 'UNSUSPEND') => {
    const reason = window.prompt('Reason for this audited loyalty adjustment');
    if (!reason?.trim()) return;
    const res = await invokeEdgeFunction('loyalty-manage', {
      action: 'adjust',
      loyalty_account_id: account.id,
      adjustment_type: adjustmentType,
      reason: reason.trim(),
    });
    setFeedback(res.error ?? `Loyalty account ${adjustmentType === 'SUSPEND' ? 'suspended' : 'reactivated'}.`);
    await load();
  };

  const unlockedCount = (report?.rewards ?? []).filter((reward) => reward.status === 'UNLOCKED').length;
  const redeemedCount = (report?.rewards ?? []).filter((reward) => reward.status === 'REDEEMED').length;
  const filteredAccounts = (report?.accounts ?? []).filter((account) => {
    const term = search.toLowerCase();
    return `${account.customer_name} ${account.masked_phone} ${account.email}`.toLowerCase().includes(term);
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-semibold">Digital Loyalty Management</h2>
        <p className="text-xs text-[#656058]">Six eligible visits unlock one owner-configured digital discount reward.</p>
      </div>
      {feedback ? <div role="status" className="rounded-xl border border-[#C9A45C] bg-[#F2ECE1] p-3 text-xs font-semibold">{feedback}</div> : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <article className="rounded-2xl border border-[#E4DCCD] bg-white p-4"><p className="text-xs text-[#656058]">Loyalty members</p><p className="mt-2 text-3xl font-bold">{report?.accounts.length ?? 0}</p></article>
        <article className="rounded-2xl border border-[#E4DCCD] bg-white p-4"><p className="text-xs text-[#656058]">Stamps awarded</p><p className="mt-2 text-3xl font-bold">{report?.stamps.length ?? 0}</p></article>
        <article className="rounded-2xl border border-[#E4DCCD] bg-white p-4"><p className="text-xs text-[#656058]">Rewards pending</p><p className="mt-2 text-3xl font-bold">{unlockedCount}</p></article>
        <article className="rounded-2xl border border-[#E4DCCD] bg-white p-4"><p className="text-xs text-[#656058]">Rewards redeemed</p><p className="mt-2 text-3xl font-bold">{redeemedCount}</p></article>
      </div>

      <form onSubmit={saveSettings} className="grid gap-4 rounded-2xl border border-[#E4DCCD] bg-white p-5 text-xs sm:grid-cols-2 lg:grid-cols-3">
        <div className="sm:col-span-3 flex items-center gap-2"><Settings className="h-4 w-4" /><h3 className="text-sm font-bold">Reward Configuration</h3></div>
        <label><span className="mb-1 block font-semibold">Stamp threshold</span><input value="6" readOnly className="min-h-10 w-full rounded-xl border border-[#E4DCCD] bg-stone-100 px-3" /></label>
        <label><span className="mb-1 block font-semibold">Discount type</span><select value={discountType} onChange={(event) => setDiscountType(event.target.value as 'percentage' | 'fixed')} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3"><option value="percentage">Percentage</option><option value="fixed">Fixed rupee amount</option></select></label>
        <label><span className="mb-1 block font-semibold">{discountType === 'percentage' ? 'Discount (%)' : 'Discount (₹)'}</span><input required type="number" min="0.01" step="0.01" value={discountValue} onChange={(event) => setDiscountValue(event.target.value)} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3" /></label>
        <label><span className="mb-1 block font-semibold">Minimum bill (₹)</span><input type="number" min="0" step="0.01" value={minimumBill} onChange={(event) => setMinimumBill(event.target.value)} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3" /></label>
        <label><span className="mb-1 block font-semibold">Maximum discount (₹)</span><input type="number" min="0" step="0.01" value={maximumDiscount} onChange={(event) => setMaximumDiscount(event.target.value)} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3" /></label>
        <label><span className="mb-1 block font-semibold">Validity (days)</span><input type="number" min="1" value={validityDays} onChange={(event) => setValidityDays(event.target.value)} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3" /></label>
        <label className="flex items-center gap-2 sm:col-span-3"><input type="checkbox" checked={combine} onChange={(event) => setCombine(event.target.checked)} />Allow combining with other discounts</label>
        <button type="submit" className="min-h-11 rounded-xl bg-[#141416] px-4 text-xs font-semibold text-[#E6C98B] sm:col-span-3">Save Loyalty Configuration</button>
      </form>

      <section className="rounded-2xl border border-[#E4DCCD] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-sm font-bold"><Gift className="h-4 w-4" />Customer Loyalty Cards</h3>
          <label className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#656058]" aria-hidden="true" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or mobile" className="min-h-10 rounded-xl border border-[#E4DCCD] pl-9 pr-3 text-xs" />
          </label>
        </div>
        <div className="mt-4 space-y-2">
          {filteredAccounts.map((account) => (
            <article key={account.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4DCCD] p-3 text-xs">
              <div><p className="font-bold">{account.customer_name}</p><p className="text-[#656058]">{account.email || account.masked_phone}</p></div>
              <button type="button" onClick={() => adjustAccount(account, account.is_suspended ? 'UNSUSPEND' : 'SUSPEND')} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-300 px-3 font-semibold text-rose-800">
                <UserX className="h-3.5 w-3.5" />{account.is_suspended ? 'Reactivate' : 'Suspend'}
              </button>
            </article>
          ))}
          {filteredAccounts.length === 0 ? <p className="text-xs text-[#656058]">No loyalty members match the search.</p> : null}
        </div>
      </section>
    </div>
  );
}

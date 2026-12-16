import { useCallback, useEffect, useState } from 'react';
import { Gift, Search, Settings, UserX } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';
import type { LoyaltyAccount } from '../../types/domain';

interface RewardMenuOption {
  id: string;
  sku: string;
  title: string;
}

interface LoyaltyReportResponse {
  accounts: LoyaltyAccount[];
  stamps: Array<Record<string, unknown>>;
  rewards: Array<Record<string, unknown>>;
  redemptions: Array<Record<string, unknown>>;
  adjustments: Array<Record<string, unknown>>;
}

export function LoyaltyManagerPanel() {
  const { profile } = useAuth();
  const [minimumBill, setMinimumBill] = useState('0');
  const [validityDays, setValidityDays] = useState('30');
  const [dessertMenuItemId, setDessertMenuItemId] = useState('');
  const [availableMenuItems, setAvailableMenuItems] = useState<RewardMenuOption[]>([]);
  const [activeProgramVersion, setActiveProgramVersion] = useState(1);
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [report, setReport] = useState<LoyaltyReportResponse | null>(null);

  const load = useCallback(async () => {
    const reports = await invokeEdgeFunction<LoyaltyReportResponse>('loyalty-manage', { action: 'reports' });
    if (reports.data) setReport(reports.data);
    if (reports.error) setFeedback(reports.error);
    if (!supabase) {
      setFeedback('Supabase backend is not configured.');
      return;
    }

    const [settingsRes, menuItemsRes, categoriesRes, translationsRes] = await Promise.all([
      supabase
        .from('loyalty_settings')
        .select('*')
        .eq('singleton_key', true)
        .maybeSingle(),
      supabase
        .from('menu_items')
        .select('id, sku, category_id')
        .eq('is_available', true)
        .eq('is_archived', false),
      supabase
        .from('categories')
        .select('id, slug')
        .eq('is_active', true),
      supabase
        .from('menu_translations')
        .select('entity_id, title')
        .eq('entity_type', 'menu_item')
        .eq('language_code', 'en')
        .eq('translation_status', 'approved'),
    ]);
    const queryError = settingsRes.error ?? menuItemsRes.error ??
      categoriesRes.error ?? translationsRes.error;
    if (queryError) {
      setFeedback(`Unable to load loyalty configuration: ${queryError.message}`);
      setAvailableMenuItems([]);
      return;
    }
    if (!settingsRes.data) {
      setFeedback('Loyalty settings have not been initialized in Supabase.');
      setAvailableMenuItems([]);
      return;
    }
    const data = settingsRes.data;
    setMinimumBill((data.minimum_bill_paise / 100).toFixed(2));
    setValidityDays(String(data.validity_days));
    setActiveProgramVersion(data.new_cycle_program_version ?? 1);
    const rewardSchedule = data.new_cycle_reward_schedule as {
      rewards?: Array<{ kind?: string; free_menu_item_id?: string }>;
    } | null;
    const freeItemReward = rewardSchedule?.rewards?.find(
      (reward) => reward.kind === 'free_item'
    );
    setDessertMenuItemId(freeItemReward?.free_menu_item_id ?? '');
    const dessertCategoryIds = new Set(
      (categoriesRes.data ?? [])
        .filter((category) => /dessert|sweet/i.test(category.slug))
        .map((category) => category.id)
    );
    const availableItems = (menuItemsRes.data ?? [])
      .filter((item) => dessertCategoryIds.has(item.category_id))
      .map((item) => ({
        id: item.id,
        sku: item.sku,
        title: translationsRes.data?.find(
          (translation) => translation.entity_id === item.id
        )?.title ?? item.sku,
      }));
    setAvailableMenuItems(availableItems);
    if (!availableItems.some((item) => item.id === freeItemReward?.free_menu_item_id)) {
      setDessertMenuItemId('');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const saveSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    const res = await invokeEdgeFunction('loyalty-manage', {
      action: 'configure',
      minimum_bill_paise: Math.round(Number(minimumBill) * 100),
      validity_days: Number(validityDays),
      dessert_menu_item_id: dessertMenuItemId,
      applies_to_next_bill: true,
      can_combine_discounts: false,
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
        <p className="text-xs text-[#656058]">
          New cycles use five visits: 10% off, 20% off, one owner-selected dessert, one stamp-only visit, then 50% off up to ₹300. Each reward is used on a later eligible bill. Existing six-visit cycles remain unchanged.
        </p>
      </div>
      {feedback ? <div role="status" className="rounded-xl border border-[#C9A45C] bg-[#F2ECE1] p-3 text-xs font-semibold">{feedback}</div> : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <article className="rounded-2xl border border-[#E4DCCD] bg-white p-4"><p className="text-xs text-[#656058]">Loyalty members</p><p className="mt-2 text-3xl font-bold">{report?.accounts.length ?? 0}</p></article>
        <article className="rounded-2xl border border-[#E4DCCD] bg-white p-4"><p className="text-xs text-[#656058]">Stamps awarded</p><p className="mt-2 text-3xl font-bold">{report?.stamps.length ?? 0}</p></article>
        <article className="rounded-2xl border border-[#E4DCCD] bg-white p-4"><p className="text-xs text-[#656058]">Rewards pending</p><p className="mt-2 text-3xl font-bold">{unlockedCount}</p></article>
        <article className="rounded-2xl border border-[#E4DCCD] bg-white p-4"><p className="text-xs text-[#656058]">Rewards redeemed</p><p className="mt-2 text-3xl font-bold">{redeemedCount}</p></article>
      </div>

      {profile?.role_code === 'owner' ? (
      <form onSubmit={saveSettings} className="grid gap-4 rounded-2xl border border-[#E4DCCD] bg-white p-5 text-xs sm:grid-cols-2 lg:grid-cols-3">
        <div className="sm:col-span-3 flex items-center gap-2"><Settings className="h-4 w-4" /><h3 className="text-sm font-bold">Reward Configuration</h3></div>
        <p className="sm:col-span-3 text-[#656058]">
          {activeProgramVersion === 2
            ? 'The five-visit plan is active for newly created cycles. Cycles already in progress keep their original plan.'
            : 'The existing six-visit plan remains active until you select a dessert and save this configuration.'}
        </p>
        <label><span className="mb-1 block font-semibold">Five-visit reward plan</span><input value="10% · 20% · Free dessert · Stamp · 50% (max ₹300)" readOnly className="min-h-10 w-full rounded-xl border border-[#E4DCCD] bg-stone-100 px-3" /></label>
        <label>
          <span className="mb-1 block font-semibold">Dessert for visit 3</span>
          <select
            value={dessertMenuItemId}
            onChange={(event) => setDessertMenuItemId(event.target.value)}
            required
            disabled={availableMenuItems.length === 0}
            className="min-h-10 w-full rounded-xl border border-[#E4DCCD] bg-white px-3"
          >
            <option value="">Select an available menu item</option>
            {availableMenuItems.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title || item.sku}
              </option>
            ))}
          </select>
          {availableMenuItems.length === 0 ? (
            <span className="mt-1 block text-amber-800">Create an active Dessert/Sweets category and publish an available item in it before activating this plan.</span>
          ) : null}
        </label>
        <label><span className="mb-1 block font-semibold">Minimum eligible food subtotal (₹)</span><input type="number" min="0" step="0.01" value={minimumBill} onChange={(event) => setMinimumBill(event.target.value)} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3" /></label>
        <label><span className="mb-1 block font-semibold">Validity (days)</span><input type="number" min="1" value={validityDays} onChange={(event) => setValidityDays(event.target.value)} className="min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3" /></label>
        <button type="submit" disabled={!dessertMenuItemId || availableMenuItems.length === 0} className="min-h-11 rounded-xl bg-[#141416] px-4 text-xs font-semibold text-[#E6C98B] disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-3">Save and activate for new cycles</button>
      </form>
      ) : (
        <p className="rounded-xl border border-[#E4DCCD] bg-white p-4 text-xs text-[#656058]">
          Only the owner can configure the loyalty program.
        </p>
      )}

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

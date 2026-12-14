import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import {
  CheckCircle2,
  ChefHat,
  Clock,
  CreditCard,
  FileDown,
  Minus,
  Plus,
  Receipt,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { BrandLogo } from '../components/brand/BrandLogo';
import { LoadingScreen } from '../components/brand/LoadingScreen';
import { ReceiptView } from '../components/receipt/ReceiptView';
import { DietaryBadge } from '../components/ui/DietaryBadge';
import { ModalDialog } from '../components/ui/ModalDialog';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { LANGUAGE_LABELS, pickLocalized, t } from '../lib/i18n';
import { fetchPublishedMenu, DEFAULT_PLACEHOLDER_SETTINGS } from '../lib/menuData';
import { formatPaise } from '../lib/money';
import { buildInvoicePdfBytes } from '../lib/pdf';
import { invokeEdgeFunction, supabase } from '../lib/supabase';
import type {
  Bill,
  Category,
  Language,
  MenuItem,
  Order,
  RestaurantSettings,
  TableSession,
} from '../types/domain';

interface ValidateQrResponse {
  guest_session_token: string;
  session: TableSession;
  table: { table_code: string; display_name: string; section: string };
  restaurant: RestaurantSettings;
}

interface GuestSessionStateResponse {
  session: TableSession;
  orders: Order[];
  bill: Bill | null;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

export function QrMenuPage() {
  const { token } = useParams<{ token: string }>();
  const location = useLocation();
  const { user } = useAuth();
  const { language, setLanguage } = useLanguage();
  const initialLangRef = useRef(language);
  const {
    setSessionId,
    items: cartItems,
    addItem,
    updateQuantity,
    removeItem,
    clearCart,
    totalItems,
    estimatedSubtotalPaise,
  } = useCart();

  const [loading, setLoading] = useState(true);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [loyaltyLinked, setLoyaltyLinked] = useState<boolean | null>(null);
  const [session, setSession] = useState<TableSession | null>(null);
  const [tableInfo, setTableInfo] = useState<{ table_code: string; display_name: string; section: string } | null>(null);
  const [settings, setSettings] = useState<RestaurantSettings>(DEFAULT_PLACEHOLDER_SETTINGS);
  const [categories, setCategories] = useState<Category[]>([]);
  const [dishes, setDishes] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [bill, setBill] = useState<Bill | null>(null);

  const [activeTab, setActiveTab] = useState<'menu' | 'orders' | 'bill'>('menu');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [dietFilter, setDietFilter] = useState<'all' | 'veg' | 'popular'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeDish, setActiveDish] = useState<MenuItem | null>(null);
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [dishNotes, setDishNotes] = useState('');
  const [dishQty, setDishQty] = useState(1);

  const [cartOpen, setCartOpen] = useState(false);
  const [orderNote, setOrderNote] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [paymentMessage, setPaymentMessage] = useState<string | null>(null);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const refreshSessionState = useCallback(async (gToken: string) => {
    const res = await invokeEdgeFunction<GuestSessionStateResponse>(
      'guest-session',
      { action: 'get_state' },
      { guestSessionToken: gToken }
    );
    if (res.data) {
      setSession(res.data.session);
      setOrders(res.data.orders);
      setBill(res.data.bill);
    }
  }, []);

  useEffect(() => {
    if (!token) {
      setValidationError(t(initialLangRef.current, 'invalidQrBody'));
      setLoading(false);
      return;
    }

    let cancelled = false;
    (async () => {
      setLoading(true);
      setValidationError(null);

      const [qrRes, menuBundle] = await Promise.all([
        invokeEdgeFunction<ValidateQrResponse>('validate-qr', {
          qr_token: token,
          preferred_language: initialLangRef.current,
        }),
        fetchPublishedMenu(),
      ]);

      if (cancelled) return;

      setCategories(menuBundle.categories.filter((c) => c.is_active));
      setDishes(menuBundle.items.filter((i) => !i.is_archived));
      setSettings(menuBundle.settings);

      if (qrRes.error || !qrRes.data) {
        setValidationError(
          qrRes.status === 0
            ? 'Unable to reach the table verification service. Check your connection and try again.'
            : qrRes.error || t(initialLangRef.current, 'invalidQrBody')
        );
        setLoading(false);
        return;
      }

      setGuestToken(qrRes.data.guest_session_token);
      if (user) {
        const bindRes = await invokeEdgeFunction('loyalty-manage', { action: 'bind_customer' }, {
          guestSessionToken: qrRes.data.guest_session_token,
        });
        if (cancelled) return;
        if (bindRes.error) {
          setLoyaltyLinked(false);
          setFeedbackBanner(
            `Your Google account could not be linked to this table session. No stamp will be awarded to an unlinked account. ${bindRes.error}`
          );
        } else {
          setLoyaltyLinked(true);
        }
      } else {
        setLoyaltyLinked(false);
      }
      setSession(qrRes.data.session);
      setSessionId(qrRes.data.session.id);
      setTableInfo(qrRes.data.table);
      if (qrRes.data.restaurant) {
        setSettings((prev) => ({ ...prev, ...qrRes.data!.restaurant }));
      }

      await refreshSessionState(qrRes.data.guest_session_token);
      if (!cancelled) setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [token, refreshSessionState, setSessionId, user]);

  // Realtime + interval refresh for live order status and bill updates
  useEffect(() => {
    if (!guestToken || !session) return;
    const interval = window.setInterval(() => {
      if (navigator.onLine) refreshSessionState(guestToken);
    }, 10000);

    if (!supabase) return () => window.clearInterval(interval);

    const channel = supabase
      .channel(`guest_session_${session.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders', filter: `table_session_id=eq.${session.id}` },
        () => refreshSessionState(guestToken)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bills', filter: `table_session_id=eq.${session.id}` },
        () => refreshSessionState(guestToken)
      )
      .subscribe();

    return () => {
      window.clearInterval(interval);
      supabase?.removeChannel(channel);
    };
  }, [guestToken, session, refreshSessionState]);

  const handleLanguageChange = async (nextLang: Language) => {
    setLanguage(nextLang);
    if (guestToken) {
      await invokeEdgeFunction('guest-session', { action: 'set_language', language: nextLang }, { guestSessionToken: guestToken });
    }
  };

  const filteredDishes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dishes.filter((d) => {
      if (selectedCategory !== 'all' && d.category_id !== selectedCategory) return false;
      if (dietFilter === 'veg' && d.dietary_type !== 'veg' && d.dietary_type !== 'vegan') return false;
      if (dietFilter === 'popular' && !d.is_popular) return false;
      if (!q) return true;
      const hay = [
        d.titles.en,
        d.titles.te,
        d.titles.hi,
        d.descriptions.en,
        d.descriptions.te,
        d.descriptions.hi,
        ...d.ingredients,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [dishes, selectedCategory, dietFilter, searchQuery]);

  const openDishModal = (dish: MenuItem) => {
    setActiveDish(dish);
    setSelectedAddonIds([]);
    setDishNotes('');
    setDishQty(1);
  };

  const handleAddConfiguredDish = () => {
    if (!activeDish || !activeDish.is_available) return;
    const chosenAddons = activeDish.addons
      .filter((a) => selectedAddonIds.includes(a.id))
      .map((a) => ({ id: a.id, titles: a.titles, price_paise: a.price_paise }));

    addItem({
      menu_item_id: activeDish.id,
      title_en: activeDish.titles.en,
      titles: activeDish.titles,
      unit_price_paise: activeDish.price_paise,
      quantity: dishQty,
      selected_addons: chosenAddons,
      special_instructions: dishNotes.trim(),
      image_url: activeDish.images[0]?.public_url,
    });
    setActiveDish(null);
    setFeedbackBanner(`${pickLocalized(activeDish.titles, language)} added to your table cart.`);
  };

  const handleSubmitOrder = async () => {
    if (!isOnline) {
      setFeedbackBanner(t(language, 'offlineBanner'));
      return;
    }
    if (!guestToken || cartItems.length === 0) return;

    setSubmittingOrder(true);
    const idempotencyKey = `ord_${session?.id ?? 's'}_${crypto.randomUUID()}`;
    const res = await invokeEdgeFunction<{ order_number: string }>(
      'guest-order',
      {
        idempotency_key: idempotencyKey,
        special_instructions: orderNote.trim(),
        items: cartItems.map((i) => ({
          menu_item_id: i.menu_item_id,
          quantity: i.quantity,
          addon_ids: i.selected_addons.map((a) => a.id),
          special_instructions: i.special_instructions,
        })),
      },
      { guestSessionToken: guestToken }
    );

    setSubmittingOrder(false);
    if (res.error || !res.data) {
      setFeedbackBanner(res.error ?? 'Order submission failed.');
      return;
    }

    clearCart();
    setOrderNote('');
    setCartOpen(false);
    setActiveTab('orders');
    setFeedbackBanner(`${t(language, 'orderConfirmed')}: ${res.data.order_number}`);
    await refreshSessionState(guestToken);
  };

  const handleRequestBill = async () => {
    if (!guestToken || !isOnline) return;
    const res = await invokeEdgeFunction('guest-session', { action: 'request_bill' }, { guestSessionToken: guestToken });
    if (!res.error) {
      await refreshSessionState(guestToken);
      setActiveTab('bill');
      setFeedbackBanner(t(language, 'billRequested'));
    }
  };

  const handleAiSearch = async () => {
    if (!guestToken || !searchQuery.trim()) return;
    const res = await invokeEdgeFunction<{ configured?: boolean; reason?: string; message?: string }>(
      'ai-assistant',
      { action: 'natural_search', query: searchQuery.trim() },
      { guestSessionToken: guestToken }
    );
    if (res.error) {
      setAiMessage(res.error);
    } else if (res.data?.reason) {
      setAiMessage(res.data.reason);
    }
  };

  const handleOnlinePayment = async () => {
    if (!guestToken || !bill || !isOnline) return;
    setPaymentMessage(null);
    const orderRes = await invokeEdgeFunction<{
      configured: boolean;
      razorpay_key_id: string;
      gateway_order_id: string;
      amount_paise: number;
      currency: string;
      invoice_number: string;
    }>('create-razorpay-order', { bill_id: bill.id }, { guestSessionToken: guestToken });

    if (orderRes.error || !orderRes.data) {
      setPaymentMessage(orderRes.error ?? 'Payment gateway unavailable.');
      return;
    }

    if (!window.Razorpay) {
      await new Promise<void>((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://checkout.razorpay.com/v1/checkout.js';
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('Unable to load Razorpay Checkout'));
        document.body.appendChild(script);
      }).catch((err) => {
        setPaymentMessage(err.message);
      });
    }

    if (!window.Razorpay) return;

    const rzp = new window.Razorpay({
      key: orderRes.data.razorpay_key_id,
      amount: orderRes.data.amount_paise,
      currency: orderRes.data.currency,
      name: settings.brand_name,
      description: `Invoice ${orderRes.data.invoice_number}`,
      order_id: orderRes.data.gateway_order_id,
      handler: async (response: Record<string, string>) => {
        const verifyRes = await invokeEdgeFunction(
          'verify-razorpay-payment',
          {
            bill_id: bill.id,
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature,
          },
          { guestSessionToken: guestToken }
        );
        if (verifyRes.error) {
          setPaymentMessage(verifyRes.error);
        } else {
          setPaymentMessage('Payment verified and recorded.');
          await refreshSessionState(guestToken);
        }
      },
    });
    rzp.open();
  };

  const handleDownloadPdf = async () => {
    if (!bill) return;
    if (guestToken && isOnline) {
      const res = await invokeEdgeFunction<Blob>(
        'generate-invoice-pdf',
        { bill_id: bill.id },
        { guestSessionToken: guestToken }
      );
      if (res.data instanceof Blob) {
        const url = URL.createObjectURL(res.data);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${bill.invoice_number}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
        return;
      }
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

  if (loading) {
    return <LoadingScreen brandName={settings.brand_name} message="Validating table session..." />;
  }

  if (validationError || !session || !tableInfo) {
    return (
      <main className="grid min-h-svh place-items-center bg-[#141416] px-6 text-[#FAF7F2]">
        <div className="max-w-md rounded-2xl border border-[#C9A45C]/40 bg-[#1D1D21] p-8 text-center">
          <BrandLogo brandName={settings.brand_name} theme="dark" compact />
          <h1 className="font-display mt-6 text-3xl font-semibold text-[#E6C98B]">
            {t(language, 'invalidQrTitle')}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#D7D0C4]">{validationError}</p>
          <Link
            to="/"
            className="mt-6 inline-flex min-h-11 items-center rounded-full border border-[#C9A45C]/40 px-5 text-sm font-semibold text-[#E6C98B] transition hover:bg-[#C9A45C]/10"
          >
            Return to restaurant home
          </Link>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-svh bg-[#FAF7F2] pb-28 text-[#141416]">
      <header className="sticky top-0 z-30 border-b border-[#C9A45C]/30 bg-[#141416] px-4 py-3 text-[#FAF7F2]">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3">
          <BrandLogo brandName={settings.brand_name} logoUrl={settings.logo_url} compact theme="dark" />
          <div className="flex items-center gap-2">
            <Link
              to={`/loyalty?returnTo=${encodeURIComponent(location.pathname)}`}
              className="rounded-full border border-[#C9A45C]/40 px-3 py-1 text-xs font-semibold text-[#E6C98B]"
            >
              {!user ? 'Join RK Rewards' : loyaltyLinked ? 'RK Rewards · Linked' : 'Link RK Rewards'}
            </Link>
            <span className="rounded-full border border-[#C9A45C]/50 bg-[#C9A45C]/15 px-3 py-1 text-xs font-semibold text-[#E6C98B]">
              {t(language, 'tableLabel')} {tableInfo.table_code}
            </span>
            <label htmlFor="guest-lang-select" className="visually-hidden">
              {t(language, 'languageLabel')}
            </label>
            <select
              id="guest-lang-select"
              value={language}
              onChange={(e) => handleLanguageChange(e.target.value as Language)}
              className="min-h-9 rounded-full border border-[#C9A45C]/40 bg-[#1D1D21] px-3 text-xs font-medium text-[#FAF7F2]"
            >
              {(['en', 'te', 'hi'] as Language[]).map((lang) => (
                <option key={lang} value={lang}>
                  {LANGUAGE_LABELS[lang].native}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Navigation tabs */}
        <nav aria-label="Dining workflow" className="mx-auto mt-3 flex max-w-4xl gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('menu')}
            className={`min-h-10 flex-1 rounded-xl px-3 text-xs font-semibold transition ${
              activeTab === 'menu' ? 'bg-[#C9A45C] text-[#141416]' : 'bg-[#1D1D21] text-[#D7D0C4]'
            }`}
          >
            {t(language, 'browseMenu')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`min-h-10 flex-1 rounded-xl px-3 text-xs font-semibold transition ${
              activeTab === 'orders' ? 'bg-[#C9A45C] text-[#141416]' : 'bg-[#1D1D21] text-[#D7D0C4]'
            }`}
          >
            {t(language, 'liveOrders')} ({orders.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('bill')}
            className={`min-h-10 flex-1 rounded-xl px-3 text-xs font-semibold transition ${
              activeTab === 'bill' ? 'bg-[#C9A45C] text-[#141416]' : 'bg-[#1D1D21] text-[#D7D0C4]'
            }`}
          >
            {t(language, 'consolidatedBill')}
          </button>
        </nav>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-5">
        {!isOnline ? (
          <div role="alert" className="mb-4 flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-900">
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t(language, 'offlineBanner')}</span>
          </div>
        ) : null}

        {feedbackBanner ? (
          <div role="status" aria-live="polite" className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-[#C9A45C]/50 bg-[#F2ECE1] px-4 py-3 text-xs font-semibold text-[#141416]">
            <span>{feedbackBanner}</span>
            <button type="button" onClick={() => setFeedbackBanner(null)} className="text-[#9E7B38] underline">
              Dismiss
            </button>
          </div>
        ) : null}

        {activeTab === 'menu' ? (
          <section aria-label="Digital Menu">
            <search className="space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute top-3.5 left-3.5 h-4 w-4 text-[#656058]" aria-hidden="true" />
                <label htmlFor="dish-search" className="visually-hidden">
                  {t(language, 'searchPlaceholder')}
                </label>
                <input
                  id="dish-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t(language, 'searchPlaceholder')}
                  className="min-h-12 w-full rounded-xl border border-[#E4DCCD] bg-white pr-24 pl-10 text-sm"
                />
                {settings.ai_enabled && searchQuery.trim().length > 2 ? (
                  <button
                    type="button"
                    onClick={handleAiSearch}
                    className="absolute top-2 right-2 inline-flex min-h-8 items-center gap-1 rounded-lg bg-[#141416] px-2.5 text-[11px] font-semibold text-[#E6C98B]"
                  >
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    AI
                  </button>
                ) : null}
              </div>

              {aiMessage ? (
                <p className="rounded-xl border border-[#C9A45C]/40 bg-white px-3 py-2 text-xs text-[#656058]">{aiMessage}</p>
              ) : null}

              <div className="flex gap-2 overflow-x-auto pb-1">
                {(['all', 'veg', 'popular'] as const).map((filterKey) => (
                  <button
                    key={filterKey}
                    type="button"
                    onClick={() => setDietFilter(filterKey)}
                    className={`min-h-9 shrink-0 rounded-full border px-3.5 text-xs font-semibold transition ${
                      dietFilter === filterKey
                        ? 'border-[#141416] bg-[#141416] text-[#E6C98B]'
                        : 'border-[#E4DCCD] bg-white text-[#656058]'
                    }`}
                  >
                    {filterKey === 'all'
                      ? t(language, 'filterAll')
                      : filterKey === 'veg'
                        ? t(language, 'filterVegOnly')
                        : t(language, 'filterPopular')}
                  </button>
                ))}
              </div>

              <div className="flex gap-2 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className={`min-h-10 shrink-0 rounded-xl px-4 text-xs font-semibold ${
                    selectedCategory === 'all' ? 'bg-[#C9A45C] text-[#141416]' : 'bg-[#F2ECE1] text-[#141416]'
                  }`}
                >
                  {t(language, 'allCategories')}
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`min-h-10 shrink-0 rounded-xl px-4 text-xs font-semibold ${
                      selectedCategory === cat.id ? 'bg-[#C9A45C] text-[#141416]' : 'bg-[#F2ECE1] text-[#141416]'
                    }`}
                  >
                    {pickLocalized(cat.titles, language)}
                  </button>
                ))}
              </div>
            </search>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              {filteredDishes.map((dish) => (
                <article
                  key={dish.id}
                  className={`flex flex-col justify-between overflow-hidden rounded-2xl border bg-white shadow-sm ${
                    dish.is_available ? 'border-[#E4DCCD]' : 'border-stone-200 opacity-75'
                  }`}
                >
                  <div>
                    {dish.images[0] ? (
                      <button
                        type="button"
                        onClick={() => openDishModal(dish)}
                        className="block w-full overflow-hidden text-left"
                      >
                        <img
                          src={dish.images[0].public_url}
                          alt={dish.images[0].alt_text || pickLocalized(dish.titles, language)}
                          loading="lazy"
                          width={640}
                          height={400}
                          className="aspect-[16/10] w-full object-cover transition duration-300 hover:scale-[1.02]"
                        />
                      </button>
                    ) : null}
                    <div className="p-4">
                      <div className="flex items-center justify-between gap-2">
                        <DietaryBadge type={dish.dietary_type} language={language} />
                        {dish.is_popular ? (
                          <span className="rounded-full bg-[#C9A45C]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#9E7B38]">
                            {t(language, 'popularBadge')}
                          </span>
                        ) : null}
                      </div>
                      <h2 className="mt-2 font-sans text-base font-bold text-[#141416]">
                        {pickLocalized(dish.titles, language)}
                      </h2>
                      <p className="mt-1 text-xs leading-relaxed text-[#656058]">
                        {pickLocalized(dish.descriptions, language)}
                      </p>
                      <div className="mt-2 flex items-center gap-3 text-[11px] text-[#656058]">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          {dish.prep_time_minutes} {t(language, 'mins')}
                        </span>
                        {dish.allergens.length > 0 ? (
                          <span>
                            {t(language, 'allergens')}: {dish.allergens.join(', ')}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-[#F2ECE1] px-4 py-3">
                    <span className="text-base font-bold text-[#141416]">
                      {formatPaise(dish.price_paise, settings.currency_symbol)}
                    </span>
                    {dish.is_available ? (
                      <button
                        type="button"
                        onClick={() => openDishModal(dish)}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[#141416] px-4 py-2 text-xs font-semibold text-[#E6C98B] transition hover:bg-[#2A2A30]"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        {dish.addons.length > 0 ? t(language, 'customize') : t(language, 'addToCart')}
                      </button>
                    ) : (
                      <span className="text-xs font-semibold text-rose-700">{t(language, 'unavailable')}</span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        {activeTab === 'orders' ? (
          <section aria-label="Live Orders" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="font-display text-3xl font-semibold">{t(language, 'liveOrders')}</h1>
              {orders.length > 0 && session.status === 'open' ? (
                <button
                  type="button"
                  onClick={handleRequestBill}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#141416] px-5 text-xs font-semibold text-[#E6C98B]"
                >
                  <Receipt className="h-4 w-4" aria-hidden="true" />
                  {t(language, 'requestBill')}
                </button>
              ) : null}
            </div>

            {orders.length === 0 ? (
              <div className="rounded-2xl border border-[#E4DCCD] bg-white p-8 text-center text-sm text-[#656058]">
                {t(language, 'noOrdersYet')}
              </div>
            ) : (
              orders.map((ord) => (
                <article key={ord.id} className="rounded-2xl border border-[#E4DCCD] bg-white p-4 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F2ECE1] pb-3">
                    <div>
                      <p className="text-sm font-bold text-[#141416]">{ord.order_number}</p>
                      <p className="text-xs text-[#656058]">
                        {new Date(ord.created_at).toLocaleTimeString()}
                      </p>
                    </div>
                    <StatusBadge status={ord.status} language={language} />
                  </div>
                  <ul className="mt-3 space-y-2">
                    {ord.order_items.map((item) => (
                      <li key={item.id} className="flex items-start justify-between gap-3 text-sm">
                        <div>
                          <p className="font-medium">
                            {item.quantity} × {item.item_name_localized_snapshot?.[language] || item.item_name_snapshot}
                          </p>
                          {item.addons_snapshot?.length > 0 ? (
                            <p className="text-xs text-[#656058]">
                              + {item.addons_snapshot.map((a) => a.name).join(', ')}
                            </p>
                          ) : null}
                        </div>
                        <div className="text-right">
                          <p className="font-semibold">{formatPaise(item.line_total_paise, settings.currency_symbol)}</p>
                          <StatusBadge status={item.kitchen_status} language={language} />
                        </div>
                      </li>
                    ))}
                  </ul>
                </article>
              ))
            )}
          </section>
        ) : null}

        {activeTab === 'bill' ? (
          <section aria-label="Table Bill and Invoice" className="space-y-5">
            <h1 className="font-display text-3xl font-semibold">{t(language, 'consolidatedBill')}</h1>

            {!bill ? (
              <div className="rounded-2xl border border-[#E4DCCD] bg-white p-6 text-center">
                <p className="text-sm text-[#656058]">
                  {session.status === 'bill_requested'
                    ? 'Your steward and cashier have received your bill request. The consolidated invoice will appear here shortly.'
                    : 'When you have finished ordering, request your consolidated table bill.'}
                </p>
                {orders.length > 0 && session.status === 'open' ? (
                  <button
                    type="button"
                    onClick={handleRequestBill}
                    className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-[#C9A45C] px-6 text-xs font-semibold text-[#141416]"
                  >
                    <Receipt className="h-4 w-4" aria-hidden="true" />
                    {t(language, 'requestBill')}
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="space-y-4">
                {paymentMessage ? (
                  <div role="status" className="rounded-xl border border-[#C9A45C] bg-white px-4 py-3 text-xs font-medium text-[#141416]">
                    {paymentMessage}
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-3">
                  {bill.outstanding_paise > 0 ? (
                    <button
                      type="button"
                      onClick={handleOnlinePayment}
                      disabled={!isOnline}
                      className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[#141416] px-5 text-sm font-semibold text-[#E6C98B] disabled:opacity-50"
                    >
                      <CreditCard className="h-4 w-4" aria-hidden="true" />
                      {t(language, 'payOnline')} ({formatPaise(bill.outstanding_paise, settings.currency_symbol)})
                    </button>
                  ) : (
                    <div className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-100 px-5 text-sm font-semibold text-emerald-900">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      {t(language, 'paidInFull')}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleDownloadPdf}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#141416] bg-white px-5 text-sm font-semibold text-[#141416]"
                  >
                    <FileDown className="h-4 w-4" aria-hidden="true" />
                    {t(language, 'downloadInvoice')}
                  </button>
                </div>

                {bill.outstanding_paise > 0 ? (
                  <p className="rounded-xl border border-[#E4DCCD] bg-[#F2ECE1] px-4 py-3 text-xs text-[#656058]">
                    <strong>{t(language, 'payAtCounter')}:</strong> {t(language, 'counterInstruction')}
                  </p>
                ) : null}

                <ReceiptView bill={bill} />
              </div>
            )}
          </section>
        ) : null}
      </main>

      {/* Sticky Bottom Cart Bar */}
      {totalItems > 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#C9A45C]/40 bg-[#141416] px-4 py-3 text-[#FAF7F2] shadow-2xl">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-4">
            <div>
              <p className="text-xs text-[#D7D0C4]">
                {totalItems} {totalItems === 1 ? 'item' : 'items'}
              </p>
              <p className="text-base font-bold text-[#E6C98B]">
                {formatPaise(estimatedSubtotalPaise, settings.currency_symbol)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="inline-flex min-h-12 items-center gap-2 rounded-full bg-[#C9A45C] px-6 text-sm font-semibold text-[#141416]"
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              {t(language, 'reviewOrder')}
            </button>
          </div>
        </div>
      ) : null}

      {/* Dish Customization Modal */}
      <ModalDialog
        open={Boolean(activeDish)}
        onClose={() => setActiveDish(null)}
        title={activeDish ? pickLocalized(activeDish.titles, language) : ''}
      >
        {activeDish ? (
          <div className="space-y-4">
            {activeDish.images.length > 0 ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {activeDish.images.map((img) => (
                  <img
                    key={img.id}
                    src={img.public_url}
                    alt={img.alt_text || pickLocalized(activeDish.titles, language)}
                    className="aspect-[16/10] w-full rounded-xl object-cover"
                  />
                ))}
              </div>
            ) : null}

            <div className="flex items-center justify-between">
              <DietaryBadge type={activeDish.dietary_type} language={language} />
              <span className="text-lg font-bold">
                {formatPaise(activeDish.price_paise, settings.currency_symbol)}
              </span>
            </div>

            <p className="text-sm leading-relaxed text-[#656058]">
              {pickLocalized(activeDish.descriptions, language)}
            </p>

            {activeDish.ingredients.length > 0 ? (
              <p className="text-xs text-[#656058]">
                <strong>{t(language, 'ingredients')}:</strong> {activeDish.ingredients.join(', ')}
              </p>
            ) : null}

            {activeDish.addons.length > 0 ? (
              <fieldset className="space-y-2 rounded-xl border border-[#E4DCCD] p-3">
                <legend className="px-1 text-xs font-semibold uppercase">{t(language, 'addons')}</legend>
                {activeDish.addons.map((addon) => {
                  const checked = selectedAddonIds.includes(addon.id);
                  return (
                    <label
                      key={addon.id}
                      className="flex min-h-11 cursor-pointer items-center justify-between rounded-lg px-2 hover:bg-[#F2ECE1]"
                    >
                      <span className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setSelectedAddonIds((prev) =>
                              e.target.checked ? [...prev, addon.id] : prev.filter((id) => id !== addon.id)
                            );
                          }}
                          className="h-4 w-4 accent-[#141416]"
                        />
                        {pickLocalized(addon.titles, language)}
                      </span>
                      <span className="text-xs font-semibold">
                        +{formatPaise(addon.price_paise, settings.currency_symbol)}
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            ) : null}

            <div>
              <label htmlFor="dish-special-notes" className="mb-1 block text-xs font-semibold">
                {t(language, 'specialInstructions')}
              </label>
              <textarea
                id="dish-special-notes"
                rows={2}
                value={dishNotes}
                onChange={(e) => setDishNotes(e.target.value)}
                placeholder={t(language, 'specialInstructionsHint')}
                className="w-full rounded-xl border border-[#E4DCCD] bg-white p-3 text-sm"
              />
            </div>

            <div className="flex items-center justify-between gap-4 pt-2">
              <div className="inline-flex items-center rounded-full border border-[#E4DCCD] bg-white">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  onClick={() => setDishQty((q) => Math.max(1, q - 1))}
                  className="inline-flex h-11 w-11 items-center justify-center"
                >
                  <Minus className="h-4 w-4" aria-hidden="true" />
                </button>
                <span className="w-8 text-center text-sm font-bold">{dishQty}</span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  onClick={() => setDishQty((q) => Math.min(20, q + 1))}
                  className="inline-flex h-11 w-11 items-center justify-center"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleAddConfiguredDish}
                className="inline-flex min-h-12 flex-1 items-center justify-center rounded-full bg-[#141416] px-6 text-sm font-semibold text-[#E6C98B]"
              >
                {t(language, 'addToCart')}
              </button>
            </div>
          </div>
        ) : null}
      </ModalDialog>

      {/* Cart Review Modal */}
      <ModalDialog open={cartOpen} onClose={() => setCartOpen(false)} title={t(language, 'yourOrder')}>
        {cartItems.length === 0 ? (
          <p className="text-sm text-[#656058]">{t(language, 'emptyCart')}</p>
        ) : (
          <div className="space-y-4">
            <ul className="divide-y divide-[#E4DCCD]">
              {cartItems.map((item) => {
                const unitWithAddons =
                  item.unit_price_paise + item.selected_addons.reduce((s, a) => s + a.price_paise, 0);
                return (
                  <li key={item.cart_key} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#141416]">{pickLocalized(item.titles, language)}</p>
                      {item.selected_addons.length > 0 ? (
                        <p className="text-xs text-[#656058]">
                          + {item.selected_addons.map((a) => pickLocalized(a.titles, language)).join(', ')}
                        </p>
                      ) : null}
                      {item.special_instructions ? (
                        <p className="text-xs italic text-[#9E7B38]">“{item.special_instructions}”</p>
                      ) : null}
                      <p className="mt-1 text-xs font-semibold">
                        {formatPaise(unitWithAddons * item.quantity, settings.currency_symbol)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Decrease ${item.title_en}`}
                        onClick={() => updateQuantity(item.cart_key, -1)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E4DCCD]"
                      >
                        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <span className="w-6 text-center text-sm font-bold">{item.quantity}</span>
                      <button
                        type="button"
                        aria-label={`Increase ${item.title_en}`}
                        onClick={() => updateQuantity(item.cart_key, 1)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E4DCCD]"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${item.title_en}`}
                        onClick={() => removeItem(item.cart_key)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div>
              <label htmlFor="order-kitchen-notes" className="mb-1 block text-xs font-semibold">
                {t(language, 'specialInstructions')}
              </label>
              <textarea
                id="order-kitchen-notes"
                rows={2}
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                placeholder={t(language, 'specialInstructionsHint')}
                className="w-full rounded-xl border border-[#E4DCCD] bg-white p-3 text-sm"
              />
            </div>

            <div className="flex items-center justify-between border-t border-[#E4DCCD] pt-3">
              <span className="text-sm font-semibold">{t(language, 'subtotal')}</span>
              <span className="text-lg font-bold">
                {formatPaise(estimatedSubtotalPaise, settings.currency_symbol)}
              </span>
            </div>

            <button
              type="button"
              onClick={handleSubmitOrder}
              disabled={submittingOrder || !isOnline}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#141416] px-6 text-sm font-semibold text-[#E6C98B] disabled:opacity-50"
            >
              <ChefHat className="h-4 w-4" aria-hidden="true" />
              {submittingOrder ? t(language, 'submitting') : t(language, 'submitOrder')}
            </button>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}

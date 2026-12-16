import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Gift, Stamp } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { getGoogleProviderStatus, invokeEdgeFunction, supabase } from '../../lib/supabase';
import type {
  LoyaltyAccount,
  LoyaltyCycle,
  LoyaltyNotification,
  LoyaltyRedemption,
  LoyaltyReward,
  LoyaltyStamp,
} from '../../types/domain';

interface LoyaltyCardResponse {
  account: LoyaltyAccount | null;
  cycle: LoyaltyCycle | null;
  stamps: LoyaltyStamp[];
  rewards: LoyaltyReward[];
  redemptions: LoyaltyRedemption[];
  notifications: LoyaltyNotification[];
  settings: {
    stamps_required: number;
    discount_type: 'percentage' | 'fixed' | null;
    discount_value: number;
    minimum_bill_paise: number;
    maximum_discount_paise: number;
    is_configured: boolean;
  } | null;
}

const labels = {
  en: {
    title: 'Digital Loyalty Card',
    signIn: 'Sign in to access your loyalty card',
    google: 'Continue with Google',
    googleUnavailable: 'Google login is not configured yet. Please try again later.',
    setupPending: 'Google sign-in is currently unavailable.',
    account: 'Google account',
    signOut: 'Sign out',
    visits: 'visits completed',
    remaining: 'more visits to reach the final reward.',
    unlocked: 'Final reward unlocked',
    pending: 'Reward configuration pending',
    available: 'Available rewards',
    nextReward: 'Next milestone reward',
    previous: 'Previous rewards',
    history: 'Stamp history',
    none: 'No loyalty activity yet.',
  },
  te: {
    title: 'డిజిటల్ లాయల్టీ కార్డ్',
    signIn: 'మీ లాయల్టీ కార్డ్ కోసం సైన్ ఇన్ చేయండి',
    google: 'Googleతో కొనసాగించండి',
    googleUnavailable: 'Google లాగిన్ ఇంకా కాన్ఫిగర్ కాలేదు. తర్వాత మళ్లీ ప్రయత్నించండి.',
    setupPending: 'Google సైన్-ఇన్ ప్రస్తుతం అందుబాటులో లేదు.',
    account: 'Google ఖాతా',
    signOut: 'లాగ్ అవుట్',
    visits: 'సందర్శనలు పూర్తయ్యాయి',
    remaining: 'చివరి రివార్డ్‌ను చేరుకోవడానికి మరిన్ని సందర్శనలు.',
    unlocked: 'చివరి రివార్డ్ అందుబాటులో ఉంది',
    pending: 'రివార్డ్ కాన్ఫిగరేషన్ పెండింగ్‌లో ఉంది',
    available: 'అందుబాటులో ఉన్న రివార్డ్లు',
    nextReward: 'తదుపరి మైలురాయి రివార్డ్',
    previous: 'గత రివార్డ్లు',
    history: 'స్టాంప్ చరిత్ర',
    none: 'ఇంకా లాయల్టీ చర్య లేదు.',
  },
  hi: {
    title: 'डिजिटल लॉयल्टी कार्ड',
    signIn: 'अपना लॉयल्टी कार्ड देखने के लिए साइन इन करें',
    google: 'Google से जारी रखें',
    googleUnavailable: 'Google लॉगिन अभी कॉन्फ़िगर नहीं है। कृपया बाद में प्रयास करें।',
    setupPending: 'Google साइन-इन अभी उपलब्ध नहीं है।',
    account: 'Google खाता',
    signOut: 'साइन आउट',
    visits: 'विज़िट पूरी हुईं',
    remaining: 'अंतिम रिवॉर्ड तक पहुंचने के लिए और विज़िट।',
    unlocked: 'अंतिम रिवॉर्ड उपलब्ध है',
    pending: 'रिवॉर्ड कॉन्फ़िगरेशन लंबित है',
    available: 'उपलब्ध रिवॉर्ड',
    nextReward: 'अगला माइलस्टोन रिवॉर्ड',
    previous: 'पिछले रिवॉर्ड',
    history: 'स्टाम्प इतिहास',
    none: 'अभी कोई लॉयल्टी गतिविधि नहीं है.',
  },
};

export function CustomerLoyaltyPage() {
  const { user, signOut } = useAuth();
  const { language } = useLanguage();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const copy = labels[language];
  const [feedback, setFeedback] = useState<string | null>(null);
  const [card, setCard] = useState<LoyaltyCardResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [googleProviderStatus, setGoogleProviderStatus] = useState<{
    enabled: boolean;
    error: string | null;
  } | null>(null);
  const [cardLoading, setCardLoading] = useState(false);
  const [stampNotice, setStampNotice] = useState<{ id: string; message: string } | null>(null);
  const seenStampNoticeIds = useRef(new Set<string>());
  const previousUserId = useRef<string | null>(null);
  const googleOAuthEnabled = import.meta.env.VITE_GOOGLE_OAUTH_ENABLED === 'true';
  const customerUserId = user?.id;
  const currentCustomerUserId = useRef(customerUserId);
  currentCustomerUserId.current = customerUserId;

  useEffect(() => {
    if (!googleOAuthEnabled) {
      setGoogleProviderStatus(null);
      return;
    }
    let active = true;
    void getGoogleProviderStatus().then((status) => {
      if (active) setGoogleProviderStatus(status);
    });
    return () => {
      active = false;
    };
  }, [googleOAuthEnabled]);

  const loadCard = useCallback(async (backgroundRefresh = false) => {
    if (!customerUserId) return;
    if (!backgroundRefresh) setCardLoading(true);
    const requestedUserId = customerUserId;
    const res = await invokeEdgeFunction<LoyaltyCardResponse>('loyalty-manage', {
      action: backgroundRefresh ? 'refresh_card' : 'get_card',
    });
    if (currentCustomerUserId.current !== requestedUserId) return;
    if (!backgroundRefresh) setCardLoading(false);
    if (res.error || !res.data) {
      setFeedback(res.error ?? 'Unable to load the saved loyalty card.');
      return;
    }
    setCard(res.data);
    setFeedback(null);
    const newNotice = res.data.notifications.find(
      (notification) =>
        notification.notification_type === 'STAMP_AWARDED_CONFIRMATION' &&
        !notification.is_read &&
        !seenStampNoticeIds.current.has(notification.id)
    );
    if (newNotice) {
      seenStampNoticeIds.current.add(newNotice.id);
      setStampNotice({ id: newNotice.id, message: 'You earned 1 RK Rewards stamp!' });
    }
  }, [customerUserId]);

  useEffect(() => {
    if (previousUserId.current !== customerUserId) {
      previousUserId.current = customerUserId ?? null;
      seenStampNoticeIds.current.clear();
      setCard(null);
      setStampNotice(null);
      setFeedback(null);
    }
    if (!customerUserId) return;

    void loadCard();
    const refreshVisibleCard = () => {
      if (document.visibilityState === 'visible') void loadCard(true);
    };
    const intervalId = window.setInterval(refreshVisibleCard, 5000);
    window.addEventListener('focus', refreshVisibleCard);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshVisibleCard);
    };
  }, [loadCard, customerUserId]);

  const signInWithGoogle = async () => {
    if (!googleOAuthEnabled) {
      setFeedback(copy.googleUnavailable);
      return;
    }
    if (!supabase) {
      setFeedback('Supabase backend is not configured.');
      return;
    }
    if (!googleProviderStatus?.enabled) {
      setFeedback(
        googleProviderStatus?.error ??
          'Google sign-in is unavailable because the Google provider is not enabled in the configured Supabase project.',
      );
      return;
    }
    setBusy(true);
    const redirectTo = new URL(
      `${import.meta.env.BASE_URL}loyalty${window.location.search}`,
      window.location.origin,
    ).toString();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo },
    });
    setBusy(false);
    if (error) setFeedback(error.message);
  };

  const threshold = card?.settings?.stamps_required ?? 6;
  const stampCount = card?.cycle?.stamp_count ?? 0;
  const isFiveVisitCycle = card?.cycle?.program_version === 2;
  const nextMilestoneReward = isFiveVisitCycle
    ? stampCount < 1
      ? language === 'te'
        ? 'తదుపరి అర్హమైన సందర్శనపై 10% తగ్గింపు'
        : language === 'hi'
        ? 'अगली योग्य विज़िट पर 10% छूट'
        : '10% discount on the next eligible visit'
      : stampCount < 2
      ? language === 'te'
        ? 'తదుపరి అర్హమైన సందర్శనపై 20% తగ్గింపు'
        : language === 'hi'
        ? 'अगली योग्य विज़िट पर 20% छूट'
        : '20% discount on the next eligible visit'
      : stampCount < 3
      ? language === 'te'
        ? 'తదుపరి అర్హమైన సందర్శనపై ఒక ఉచిత డెజర్ట్'
        : language === 'hi'
        ? 'अगली योग्य विज़िट पर एक मुफ़्त डेज़र्ट'
        : 'One owner-selected dessert on the next eligible visit'
      : stampCount < 4
      ? language === 'te'
        ? 'స్టాంప్ మాత్రమే'
        : language === 'hi'
        ? 'केवल स्टाम्प'
        : 'Stamp only'
      : stampCount < 5
      ? language === 'te'
        ? 'తదుపరి అర్హమైన సందర్శనపై 50% తగ్గింపు (గరిష్ఠం ₹300)'
        : language === 'hi'
        ? 'अगली योग्य विज़िट पर 50% छूट (अधिकतम ₹300)'
        : '50% discount, capped at ₹300, on the next eligible visit'
      : null
    : language === 'te'
    ? 'ఆరు స్టాంపుల తర్వాత తదుపరి అర్హమైన సందర్శనపై 50% తగ్గింపు'
    : language === 'hi'
    ? 'छह स्टाम्प के बाद अगली योग्य विज़िट पर 50% छूट'
    : '50% discount on the next eligible visit after six stamps';
  const remaining = Math.max(threshold - stampCount, 0);
  const isUnlocked = card?.cycle?.status === 'REWARD_UNLOCKED';
  const returnTo = searchParams.get('returnTo');
  const safeReturnTo = returnTo?.startsWith('/m/') && !returnTo.startsWith('//')
    ? returnTo
    : null;

  return (
    <main className="min-h-screen bg-[#141416] px-4 py-8 text-[#FAF7F2]">
      <div className="mx-auto max-w-xl">
        <BrandLogo brandName="RK RESTAURANT – Since 1971" theme="dark" />
        <h1 className="mt-8 font-display text-3xl font-semibold">{copy.title}</h1>

        {!user ? (
          <section className="mt-6 space-y-4 rounded-3xl border border-[#C9A45C]/40 bg-[#1D1D21] p-6">
            <p className="text-sm font-semibold">{copy.signIn}</p>
            <button
              disabled={busy || !googleOAuthEnabled || googleProviderStatus?.enabled !== true}
              type="button"
              onClick={() => void signInWithGoogle()}
              className="flex min-h-12 w-full items-center justify-center gap-3 rounded-xl bg-white px-4 text-sm font-semibold text-[#141416] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <svg aria-hidden="true" viewBox="0 0 48 48" className="h-5 w-5">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.74 7.18l7.73 6C44.43 38.03 46.98 31.9 46.98 24.55Z" />
                <path fill="#FBBC05" d="M10.53 28.59a14.4 14.4 0 0 1 0-9.18l-7.98-6.19a23.9 23.9 0 0 0 0 21.56l7.98-6.19Z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.14 1.45-4.88 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z" />
              </svg>
              {copy.google}
            </button>
            {!googleOAuthEnabled ? (
              <p className="text-xs text-[#D7D0C4]">{copy.setupPending}</p>
            ) : googleProviderStatus?.error ? (
              <p role="alert" className="text-xs text-rose-200">
                Google provider check failed: {googleProviderStatus.error}
              </p>
            ) : googleProviderStatus && !googleProviderStatus.enabled ? (
              <p role="alert" className="text-xs text-rose-200">
                Google sign-in is disabled in this Supabase project. Enable the Google provider in Supabase Auth before continuing.
              </p>
            ) : null}
          </section>
        ) : (
          <section className="mt-6 space-y-5">
            {feedback ? <p role="status" className="rounded-xl bg-[#C9A45C]/15 p-3 text-xs">{feedback}</p> : null}
            {stampNotice ? (
              <div role="status" aria-live="polite" className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-900/40 p-3 text-sm font-semibold text-emerald-100">
                <span>{stampNotice.message}</span>
                <button
                  type="button"
                  onClick={() => setStampNotice(null)}
                  aria-label="Dismiss stamp notification"
                  className="shrink-0 text-xs underline"
                >
                  Dismiss
                </button>
              </div>
            ) : null}
            {cardLoading ? <p role="status" className="text-sm text-[#D7D0C4]">Loading your saved loyalty card…</p> : null}
            <p className="text-xs text-[#D7D0C4]">
              {copy.account}: {String(user.user_metadata?.full_name ?? user.user_metadata?.name ?? card?.account?.customer_name ?? 'Customer')}
              {user.email ? ` · ${user.email}` : ''}
            </p>
            {safeReturnTo ? (
              <button
                type="button"
                onClick={() => navigate(safeReturnTo)}
                className="min-h-10 rounded-xl border border-[#C9A45C]/40 px-4 text-xs font-semibold"
              >
                Return to active table order
              </button>
            ) : null}
            <article className="rounded-3xl border border-[#C9A45C]/50 bg-[#1D1D21] p-6 shadow-2xl">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs uppercase tracking-widest text-[#C9A45C]">
                    {card?.account?.customer_name ?? 'Customer'}
                  </p>
                  <p className="mt-1 text-sm text-[#D7D0C4]">
                    {user.email ?? card?.account?.email ?? ''}
                  </p>
                </div>
                <Gift className="h-8 w-8 text-[#C9A45C]" aria-hidden="true" />
              </div>

              <div className="mt-7 grid grid-cols-6 gap-2" aria-label={`${stampCount} ${copy.visits}`}>
                {Array.from({ length: threshold }).map((_, index) => (
                  <div
                    key={index}
                    className={`flex aspect-square items-center justify-center rounded-full border ${
                      index < stampCount
                        ? 'border-[#C9A45C] bg-[#C9A45C] text-[#141416]'
                        : 'border-[#C9A45C]/30 bg-[#141416] text-[#8E887E]'
                    }`}
                  >
                    {index < stampCount ? <CheckCircle2 className="h-5 w-5" aria-hidden="true" /> : <Stamp className="h-5 w-5" aria-hidden="true" />}
                  </div>
                ))}
              </div>
              <div className="mt-5 h-2 overflow-hidden rounded-full bg-[#141416]">
                <div className="h-full rounded-full bg-[#C9A45C]" style={{ width: `${Math.min((stampCount / threshold) * 100, 100)}%` }} />
              </div>
              <p className="mt-3 text-sm font-semibold">
                {stampCount} of {threshold} {copy.visits}
              </p>
              <p className="mt-1 text-xs text-[#D7D0C4]">
                {isUnlocked ? copy.unlocked : remaining > 0 ? `${remaining} ${copy.remaining}` : copy.pending}
              </p>
              {nextMilestoneReward ? (
                <p className="mt-2 text-xs text-[#D7D0C4]">
                  {copy.nextReward}: {nextMilestoneReward}
                </p>
              ) : null}
              {isUnlocked && card?.settings?.is_configured ? (
                <p className="mt-3 rounded-xl bg-emerald-900/40 p-3 text-sm font-semibold text-emerald-100">
                  {card.settings.discount_type === 'percentage'
                    ? `${card.settings.discount_value}% reward`
                    : `₹${(card.settings.discount_value / 100).toFixed(2)} reward`}
                </p>
              ) : isUnlocked ? (
                <p className="mt-3 rounded-xl bg-amber-900/40 p-3 text-sm font-semibold text-amber-100">{copy.pending}</p>
              ) : null}
            </article>

            <article className="rounded-2xl border border-[#C9A45C]/30 bg-[#1D1D21] p-5">
              <h2 className="font-semibold">{copy.available}</h2>
              {(card?.rewards ?? []).filter((reward) => reward.status === 'UNLOCKED').length === 0 ? (
                <p className="mt-3 text-xs text-[#D7D0C4]">{copy.none}</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {card!.rewards.filter((reward) => reward.status === 'UNLOCKED').map((reward) => (
                    <li key={reward.id} className="rounded-lg bg-[#141416] px-3 py-2 text-xs">
                      {reward.reward_type === 'free_item'
                        ? 'Free dessert'
                        : `${reward.discount_value}% RK Rewards discount${reward.maximum_discount_paise > 0 ? ` (max ₹${(reward.maximum_discount_paise / 100).toFixed(2)})` : ''}`}
                      {' · '}use on one next eligible visit
                    </li>
                  ))}
                </ul>
              )}
            </article>

            <article className="rounded-2xl border border-[#C9A45C]/30 bg-[#1D1D21] p-5">
              <h2 className="font-semibold">{copy.history}</h2>
              {(card?.stamps ?? []).length === 0 ? (
                <p className="mt-3 text-xs text-[#D7D0C4]">{copy.none}</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {card!.stamps.map((stamp) => (
                    <li key={stamp.id} className="flex justify-between rounded-lg bg-[#141416] px-3 py-2 text-xs">
                      <span>Stamp earned</span>
                      <time>{new Date(stamp.awarded_at).toLocaleDateString()}</time>
                    </li>
                  ))}
                </ul>
              )}
            </article>

            <article className="rounded-2xl border border-[#C9A45C]/30 bg-[#1D1D21] p-5">
              <h2 className="font-semibold">{copy.previous}</h2>
              {(card?.rewards ?? []).filter((reward) => reward.status === 'REDEEMED').length === 0 ? (
                <p className="mt-3 text-xs text-[#D7D0C4]">{copy.none}</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {card!.rewards.filter((reward) => reward.status === 'REDEEMED').map((reward) => (
                    <li key={reward.id} className="rounded-lg bg-[#141416] px-3 py-2 text-xs">
                      Redeemed · {new Date(reward.redeemed_at ?? reward.unlocked_at).toLocaleDateString()}
                    </li>
                  ))}
                </ul>
              )}
            </article>

            <button type="button" onClick={() => void signOut()} className="min-h-10 rounded-xl border border-[#C9A45C]/40 px-4 text-xs font-semibold">
              {copy.signOut}
            </button>
          </section>
        )}
        {feedback && !user ? <p role="status" className="mt-4 rounded-xl bg-[#C9A45C]/15 p-3 text-xs">{feedback}</p> : null}
      </div>
    </main>
  );
}

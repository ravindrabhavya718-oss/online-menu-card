import { useEffect, useState } from 'react';
import { CheckCircle2, Gift, Stamp } from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';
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
    signIn: 'Sign in with mobile OTP',
    phone: 'Mobile number',
    sendOtp: 'Send OTP',
    otp: 'OTP code',
    verify: 'Verify and open card',
    signOut: 'Sign out',
    visits: 'visits completed',
    remaining: 'more visits to unlock your discount!',
    unlocked: 'Discount reward unlocked',
    pending: 'Reward configuration pending',
    previous: 'Previous rewards',
    history: 'Stamp history',
    none: 'No loyalty activity yet.',
  },
  te: {
    title: 'డిజిటల్ లాయల్టీ కార్డ్',
    signIn: 'మొబైల్ OTPతో ప్రవేశించండి',
    phone: 'మొబైల్ నంబర్',
    sendOtp: 'OTP పంపండి',
    otp: 'OTP కోడ్',
    verify: 'నిర్ధారించి కార్డ్ తెరవండి',
    signOut: 'లాగ్ అవుట్',
    visits: 'సందర్శనలు పూర్తయ్యాయి',
    remaining: 'మరిన్ని సందర్శనల తర్వాత డిస్కౌంట్ తెరవబడుతుంది!',
    unlocked: 'డిస్కౌంట్ రివార్డ్ అందుబాటులో ఉంది',
    pending: 'రివార్డ్ కాన్ఫిగరేషన్ పెండింగ్‌లో ఉంది',
    previous: 'గత రివార్డ్లు',
    history: 'స్టాంప్ చరిత్ర',
    none: 'ఇంకా లాయల్టీ చర్య లేదు.',
  },
  hi: {
    title: 'डिजिटल लॉयल्टी कार्ड',
    signIn: 'मोबाइल OTP से साइन इन करें',
    phone: 'मोबाइल नंबर',
    sendOtp: 'OTP भेजें',
    otp: 'OTP कोड',
    verify: 'सत्यापित करें और कार्ड खोलें',
    signOut: 'साइन आउट',
    visits: 'विज़िट पूरी हुईं',
    remaining: 'और विज़िट पूरी होने पर छूट मिलेगी!',
    unlocked: 'डिस्काउंट रिवॉर्ड उपलब्ध है',
    pending: 'रिवॉर्ड कॉन्फ़िगरेशन लंबित है',
    previous: 'पिछले रिवॉर्ड',
    history: 'स्टाम्प इतिहास',
    none: 'अभी कोई लॉयल्टी गतिविधि नहीं है.',
  },
};

export function CustomerLoyaltyPage() {
  const { user, signOut } = useAuth();
  const { language } = useLanguage();
  const copy = labels[language];
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [card, setCard] = useState<LoyaltyCardResponse | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user || !supabase) return;
    void invokeEdgeFunction<LoyaltyCardResponse>('loyalty-manage', { action: 'get_card' })
      .then((res) => {
        if (res.data) setCard(res.data);
      });
  }, [user]);

  const sendOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase) {
      setFeedback('Supabase backend is not configured.');
      return;
    }
    setBusy(true);
    const normalized = phone.trim();
    const { error } = await supabase.auth.signInWithOtp({ phone: normalized });
    setBusy(false);
    if (error) setFeedback(error.message);
    else {
      setOtpSent(true);
      setFeedback('OTP sent to the registered mobile number.');
    }
  };

  const verifyOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({
      phone: phone.trim(),
      token: otp.trim(),
      type: 'sms',
    });
    setBusy(false);
    if (error) setFeedback(error.message);
  };

  const threshold = card?.settings?.stamps_required ?? 6;
  const stampCount = card?.cycle?.stamp_count ?? 0;
  const remaining = Math.max(threshold - stampCount, 0);
  const isUnlocked = card?.cycle?.status === 'REWARD_UNLOCKED';

  return (
    <main className="min-h-screen bg-[#141416] px-4 py-8 text-[#FAF7F2]">
      <div className="mx-auto max-w-xl">
        <BrandLogo brandName="RK RESTAURANT – Since 1971" theme="dark" />
        <h1 className="mt-8 font-display text-3xl font-semibold">{copy.title}</h1>

        {!user ? (
          <form onSubmit={otpSent ? verifyOtp : sendOtp} className="mt-6 space-y-4 rounded-3xl border border-[#C9A45C]/40 bg-[#1D1D21] p-6">
            <p className="text-sm font-semibold">{copy.signIn}</p>
            <label className="block text-xs">
              {copy.phone}
              <input
                type="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                required
                placeholder="+91XXXXXXXXXX"
                className="mt-2 min-h-12 w-full rounded-xl border border-[#C9A45C]/30 bg-[#141416] px-4"
              />
            </label>
            {otpSent ? (
              <label className="block text-xs">
                {copy.otp}
                <input
                  inputMode="numeric"
                  value={otp}
                  onChange={(event) => setOtp(event.target.value)}
                  required
                  className="mt-2 min-h-12 w-full rounded-xl border border-[#C9A45C]/30 bg-[#141416] px-4"
                />
              </label>
            ) : null}
            <button disabled={busy} type="submit" className="min-h-12 w-full rounded-xl bg-[#C9A45C] text-sm font-bold text-[#141416]">
              {otpSent ? copy.verify : copy.sendOtp}
            </button>
          </form>
        ) : (
          <section className="mt-6 space-y-5">
            {feedback ? <p role="status" className="rounded-xl bg-[#C9A45C]/15 p-3 text-xs">{feedback}</p> : null}
            <article className="rounded-3xl border border-[#C9A45C]/50 bg-[#1D1D21] p-6 shadow-2xl">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs uppercase tracking-widest text-[#C9A45C]">
                    {card?.account?.customer_name ?? 'Customer'}
                  </p>
                  <p className="mt-1 text-sm text-[#D7D0C4]">
                    {card?.account?.masked_phone || 'Mobile number protected'}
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

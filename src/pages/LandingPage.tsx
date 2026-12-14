import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Camera, ChefHat, Gift, QrCode, ShieldCheck, Sparkles, UtensilsCrossed } from 'lucide-react';
import { BrandLogo } from '../components/brand/BrandLogo';
import { TableQrScanner } from '../components/qr/TableQrScanner';
import { DietaryBadge } from '../components/ui/DietaryBadge';
import { useLanguage } from '../context/LanguageContext';
import { LANGUAGE_LABELS, pickLocalized, t } from '../lib/i18n';
import { formatPaise } from '../lib/money';
import { DEFAULT_PLACEHOLDER_SETTINGS, fetchPublishedMenu } from '../lib/menuData';
import { extractTableQrToken } from '../lib/qr';
import type { Category, Language, MenuItem, RestaurantSettings } from '../types/domain';

export function LandingPage() {
  const { language, setLanguage } = useLanguage();
  const navigate = useNavigate();
  const [settings, setSettings] = useState<RestaurantSettings>(DEFAULT_PLACEHOLDER_SETTINGS);
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [isDbConnected, setIsDbConnected] = useState(true);
  const [tokenInput, setTokenInput] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [manualEntryOpen, setManualEntryOpen] = useState(false);

  useEffect(() => {
    fetchPublishedMenu().then((bundle) => {
      setSettings(bundle.settings);
      setCategories(bundle.categories.filter((c) => c.is_active));
      setItems(bundle.items.filter((i) => !i.is_archived));
      setIsDbConnected(bundle.isConfigured);
    });
  }, []);

  const handleTokenSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tokenInput.trim();
    if (!cleaned) return;
    navigate(`/m/${encodeURIComponent(cleaned)}`);
  };

  const handleQrDetected = useCallback(
    (value: string) => {
      const scannedToken = extractTableQrToken(value);
      if (!scannedToken) return false;
      navigate(`/m/${encodeURIComponent(scannedToken)}`);
      return true;
    },
    [navigate]
  );

  return (
    <div className="min-h-svh bg-[#FAF7F2] text-[#141416]">
      {scannerOpen ? (
        <TableQrScanner
          onClose={() => setScannerOpen(false)}
          onDetected={handleQrDetected}
          onManualFallback={() => {
            setScannerOpen(false);
            setManualEntryOpen(true);
          }}
        />
      ) : null}
      <a href="#main-content" className="visually-hidden rounded bg-[#141416] px-4 py-2 text-[#FAF7F2]">
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b border-[#C9A45C]/25 bg-[#141416]/95 px-4 py-3 text-[#FAF7F2] backdrop-blur-md sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <BrandLogo
            brandName={settings.brand_name}
            tagline={settings.tagline}
            logoUrl={settings.logo_url}
            theme="dark"
          />

          <nav aria-label="Primary" className="flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-full border border-[#C9A45C]/30 bg-[#1D1D21] p-1" role="group" aria-label={t(language, 'languageLabel')}>
              {(['en', 'te', 'hi'] as Language[]).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setLanguage(lang)}
                  aria-pressed={language === lang}
                  className={`min-h-8 rounded-full px-3 text-xs font-medium transition ${
                    language === lang ? 'bg-[#C9A45C] text-[#141416]' : 'text-[#D7D0C4] hover:text-white'
                  }`}
                >
                  {LANGUAGE_LABELS[lang].native}
                </button>
              ))}
            </div>

            <Link
              to="/staff/login"
              className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[#C9A45C]/40 px-4 py-2 text-xs font-semibold tracking-wider text-[#E6C98B] uppercase transition hover:bg-[#C9A45C]/15"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Staff Suite
            </Link>
            <Link
              to="/loyalty"
              className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[#C9A45C]/40 px-4 py-2 text-xs font-semibold tracking-wider text-[#E6C98B] uppercase transition hover:bg-[#C9A45C]/15"
            >
              <Gift className="h-4 w-4" aria-hidden="true" />
              Loyalty
            </Link>
          </nav>
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        {!isDbConnected ? (
          <div className="border-b border-amber-300 bg-amber-50 px-4 py-3 text-center text-xs font-medium text-amber-950">
            Database status: Awaiting <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> configuration in <code>.env.local</code>.
          </div>
        ) : null}

        {/* Hero Section */}
        <section className="relative overflow-hidden bg-[#141416] px-4 py-14 text-[#FAF7F2] sm:px-8 sm:py-20">
          <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-[1.2fr_0.8fr]">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-[#C9A45C]/35 bg-[#C9A45C]/10 px-3.5 py-1 text-[11px] font-semibold tracking-[0.2em] text-[#E6C98B] uppercase">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Exclusively Dine-In Culinary Experience
              </p>
              <h1 className="font-display mt-5 text-4xl leading-tight font-semibold tracking-wide text-[#FAF7F2] sm:text-6xl">
                {settings.brand_name}
              </h1>
              {settings.is_placeholder_brand ? (
                <p className="mt-2 text-xs font-medium tracking-wide text-[#C9A45C]">
                  RK RESTAURANT – Since 1971 — Owner can update address, logo, and tax profile in Settings.
                </p>
              ) : null}
              <p className="mt-4 max-w-xl text-base leading-relaxed text-[#D7D0C4]">
                Scan the brass-inlaid QR card at your dining table to explore our curated seasonal courses in English, Telugu, or Hindi, customize pairings, track live kitchen firing, and settle seamlessly.
              </p>

              <div className="mt-8 flex flex-wrap gap-3">
                <a
                  href="#menu-showcase"
                  className="inline-flex min-h-12 items-center gap-2 rounded-full bg-[#C9A45C] px-6 py-3 text-sm font-semibold text-[#141416] transition hover:bg-[#E6C98B]"
                >
                  <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
                  {t(language, 'browseMenu')}
                </a>
                <Link
                  to="/staff/login"
                  className="inline-flex min-h-12 items-center gap-2 rounded-full border border-[#C9A45C]/40 px-6 py-3 text-sm font-semibold text-[#FAF7F2] transition hover:bg-white/10"
                >
                  <ChefHat className="h-4 w-4" aria-hidden="true" />
                  Operations Portal
                </Link>
              </div>
            </div>

            <div className="rounded-2xl border border-[#C9A45C]/30 bg-[#1D1D21] p-6 shadow-2xl">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#C9A45C]/15 text-[#E6C98B]">
                  <QrCode className="h-6 w-6" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="font-display text-2xl font-semibold text-[#FAF7F2]">Table QR Check-In</h2>
                  <p className="text-xs text-[#D7D0C4]">Scan your table QR code to open its menu</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#C9A45C] px-4 text-sm font-semibold text-[#141416] transition hover:bg-[#E6C98B]"
              >
                <Camera className="h-5 w-5" aria-hidden="true" />
                Scan Table QR
              </button>

              <details
                open={manualEntryOpen}
                onToggle={(event) => setManualEntryOpen(event.currentTarget.open)}
                className="mt-4 rounded-xl border border-[#C9A45C]/20 bg-[#141416]/60 p-4"
              >
                <summary className="cursor-pointer text-sm font-medium text-[#E6C98B]">
                  Enter token manually
                </summary>
                <form onSubmit={handleTokenSubmit} className="mt-4 space-y-3">
                  <div>
                    <label htmlFor="table-token-input" className="mb-1.5 block text-xs font-medium text-[#D7D0C4]">
                      Table QR Token
                    </label>
                    <input
                      id="table-token-input"
                      type="text"
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value)}
                      placeholder="Paste opaque table QR token"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      className="min-h-12 w-full rounded-xl border border-[#C9A45C]/30 bg-[#141416] px-4 text-sm text-[#FAF7F2] placeholder:text-[#7E786F]"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#C9A45C]/40 px-4 text-sm font-semibold text-[#E6C98B] transition hover:bg-[#C9A45C]/10"
                  >
                    Open Table Menu
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </form>
              </details>
            </div>
          </div>
        </section>

        {/* Read-only Menu Showcase */}
        <section id="menu-showcase" className="mx-auto max-w-6xl px-4 py-14 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E4DCCD] pb-4">
            <div>
              <p className="text-xs font-semibold tracking-[0.2em] text-[#9E7B38] uppercase">Curated Showcase</p>
              <h2 className="font-display mt-1 text-3xl font-semibold text-[#141416] sm:text-4xl">
                Dine-In Tasting & À La Carte
              </h2>
            </div>
            <p className="text-xs text-[#656058]">Ordering unlocks automatically when seated at a verified table QR.</p>
          </div>

          {categories.length === 0 ? (
            <div className="mt-8 rounded-2xl border border-[#E4DCCD] bg-[#F2ECE1] p-8 text-center">
              <p className="text-sm font-medium text-[#141416]">
                Published dishes appear here automatically once Supabase is connected and seeded.
              </p>
            </div>
          ) : (
            <div className="mt-8 space-y-10">
              {categories.map((cat) => {
                const catItems = items.filter((i) => i.category_id === cat.id);
                if (catItems.length === 0) return null;
                return (
                  <div key={cat.id}>
                    <h3 className="font-display text-2xl font-semibold text-[#141416]">
                      {pickLocalized(cat.titles, language)}
                    </h3>
                    <p className="text-sm text-[#656058]">{pickLocalized(cat.descriptions, language)}</p>
                    <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {catItems.map((dish) => (
                        <article
                          key={dish.id}
                          className="overflow-hidden rounded-2xl border border-[#E4DCCD] bg-white shadow-sm transition hover:border-[#C9A45C]"
                        >
                          {dish.images[0] ? (
                            <img
                              src={dish.images[0].public_url}
                              alt={dish.images[0].alt_text || pickLocalized(dish.titles, language)}
                              loading="lazy"
                              width={600}
                              height={400}
                              className="aspect-[16/10] w-full object-cover"
                            />
                          ) : null}
                          <div className="p-4">
                            <div className="flex items-start justify-between gap-2">
                              <DietaryBadge type={dish.dietary_type} language={language} />
                              <span className="font-semibold text-[#141416]">
                                {formatPaise(dish.price_paise, settings.currency_symbol)}
                              </span>
                            </div>
                            <h4 className="mt-2 font-semibold text-[#141416]">
                              {pickLocalized(dish.titles, language)}
                            </h4>
                            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#656058]">
                              {pickLocalized(dish.descriptions, language)}
                            </p>
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <footer className="border-t border-[#E4DCCD] bg-[#141416] px-4 py-8 text-xs text-[#D7D0C4] sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-[#E6C98B]">{settings.brand_name}</p>
            {settings.address ? <p className="mt-1">{settings.address}</p> : null}
            {settings.phone ? <p>{settings.phone}</p> : null}
          </div>
          <p>Dine-In Smart Operating System · English / తెలుగు / हिन्दी</p>
        </div>
      </footer>
    </div>
  );
}

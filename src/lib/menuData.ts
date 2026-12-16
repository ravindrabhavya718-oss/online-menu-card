import { supabase } from './supabase';
import type {
  Category,
  Language,
  LocalizedText,
  MenuAddon,
  MenuItem,
  MenuItemImage,
  RestaurantSettings,
} from '../types/domain';

export interface PublishedMenuBundle {
  settings: RestaurantSettings;
  categories: Category[];
  items: MenuItem[];
  isConfigured: boolean;
}

export const DEFAULT_PLACEHOLDER_SETTINGS: RestaurantSettings = {
  id: 'unconfigured',
  brand_name: (import.meta.env.VITE_DEFAULT_BRAND_NAME as string | undefined) || 'RK RESTAURANT – Since 1971',
  is_placeholder_brand: false,
  tagline: 'Digital Dine-In Experience',
  address: '',
  phone: '',
  email: '',
  tax_registration_label: '',
  tax_registration_number: '',
  currency_code: 'INR',
  currency_symbol: '₹',
  tax_enabled: false,
  tax_name: 'Tax',
  tax_rate_bps: 0,
  tax_inclusive: false,
  tax_treatment: 'single',
  tax_discount_reduces_taxable_value: false,
  tax_verified: false,
  tax_verification_reference: '',
  service_charge_bps: 0,
  invoice_prefix: 'INV',
  invoice_footer: 'Thank you for dining with us.',
  logo_url: '',
  primary_color: '#C9A45C',
  supported_languages: ['en', 'te', 'hi'],
  default_language: 'en',
  razorpay_enabled: false,
  ai_enabled: false,
};

interface RawTranslation {
  entity_type: string;
  entity_id: string;
  language_code: Language;
  title: string;
  description: string;
  translation_status: string;
}

function buildLocalizedMaps(
  translations: RawTranslation[],
  entityType: string,
  entityId: string
): { titles: LocalizedText; descriptions: LocalizedText } {
  const matching = translations.filter(
    (tr) => tr.entity_type === entityType && tr.entity_id === entityId && tr.translation_status === 'approved'
  );
  const titles: LocalizedText = { en: '' };
  const descriptions: LocalizedText = { en: '' };
  for (const row of matching) {
    titles[row.language_code] = row.title;
    descriptions[row.language_code] = row.description;
  }
  return { titles, descriptions };
}

export async function fetchPublishedMenu(includeArchived = false): Promise<PublishedMenuBundle> {
  if (!supabase) {
    return {
      settings: DEFAULT_PLACEHOLDER_SETTINGS,
      categories: [],
      items: [],
      isConfigured: false,
    };
  }

  const [settingsRes, catRes, itemRes, transRes, imgRes, addonRes] = await Promise.all([
    supabase.from('public_restaurant_settings').select('*').limit(1).maybeSingle(),
    supabase.from('categories').select('*').order('sort_order', { ascending: true }),
    includeArchived
      ? supabase.from('menu_items').select('*').order('sort_order', { ascending: true })
      : supabase.from('menu_items').select('*').eq('is_archived', false).order('sort_order', { ascending: true }),
    supabase.from('menu_translations').select('*').eq('translation_status', 'approved'),
    supabase.from('menu_item_images').select('*').order('sort_order', { ascending: true }),
    supabase.from('menu_addons').select('*').order('sort_order', { ascending: true }),
  ]);

  const translations = (transRes.data ?? []) as RawTranslation[];
  const images = (imgRes.data ?? []) as MenuItemImage[];
  const rawAddons = (addonRes.data ?? []) as Array<{
    id: string;
    menu_item_id: string;
    price_paise: number;
    max_quantity: number;
    is_available: boolean;
    sort_order: number;
  }>;

  const categories: Category[] = (catRes.data ?? []).map((cat) => {
    const loc = buildLocalizedMaps(translations, 'category', cat.id);
    return {
      id: cat.id,
      slug: cat.slug,
      sort_order: cat.sort_order,
      is_active: cat.is_active,
      titles: { ...loc.titles, en: loc.titles.en || cat.slug },
      descriptions: loc.descriptions,
    };
  });

  const addonsByItem = new Map<string, MenuAddon[]>();
  for (const addon of rawAddons) {
    const loc = buildLocalizedMaps(translations, 'addon', addon.id);
    const list = addonsByItem.get(addon.menu_item_id) ?? [];
    list.push({
      ...addon,
      titles: { ...loc.titles, en: loc.titles.en || 'Optional Add-on' },
    });
    addonsByItem.set(addon.menu_item_id, list);
  }

  const items: MenuItem[] = (itemRes.data ?? []).map((item) => {
    const loc = buildLocalizedMaps(translations, 'menu_item', item.id);
    return {
      ...item,
      titles: { ...loc.titles, en: loc.titles.en || item.sku },
      descriptions: loc.descriptions,
      images: images.filter((img) => img.menu_item_id === item.id),
      addons: addonsByItem.get(item.id) ?? [],
    };
  });

  return {
    settings: {
      ...DEFAULT_PLACEHOLDER_SETTINGS,
      ...(settingsRes.data as Partial<RestaurantSettings> | null),
    },
    categories,
    items,
    isConfigured: true,
  };
}

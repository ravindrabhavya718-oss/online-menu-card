export type Language = 'en' | 'te' | 'hi';

export type StaffRole = 'owner' | 'manager' | 'cashier' | 'kitchen' | 'waiter';

export type LoyaltyCycleStatus = 'STARTED' | 'IN_PROGRESS' | 'REWARD_UNLOCKED' | 'REDEEMED';

export interface LoyaltyAccount {
  id: string;
  customer_user_id: string;
  customer_name: string;
  email: string;
  masked_phone: string;
  is_suspended: boolean;
  created_at: string;
}

export interface LoyaltyCycle {
  id: string;
  loyalty_account_id: string;
  cycle_number: number;
  stamp_count: number;
  status: LoyaltyCycleStatus;
  program_version?: number;
  stamps_required_snapshot?: number;
  reward_schedule_snapshot?: {
    version: number;
    stamps_required: number;
    rewards: Array<Record<string, string | number>>;
  };
  started_at: string;
  unlocked_at: string | null;
  redeemed_at: string | null;
}

export interface LoyaltyStamp {
  id: string;
  loyalty_account_id: string;
  cycle_id: string;
  table_session_id: string;
  order_id: string;
  bill_id: string;
  awarded_by: string;
  awarded_at: string;
}

export interface LoyaltyReward {
  id: string;
  loyalty_account_id: string;
  cycle_id: string;
  status: 'UNLOCKED' | 'REDEEMED' | 'EXPIRED' | 'CANCELLED';
  reward_type?: 'discount' | 'free_item';
  milestone_visit?: number;
  free_menu_item_id?: string | null;
  discount_type: 'percentage' | 'fixed' | null;
  discount_value: number;
  maximum_discount_paise: number;
  minimum_bill_paise: number;
  expires_at: string | null;
  unlocked_at: string;
  redeemed_at: string | null;
}

export interface LoyaltyRedemption {
  id: string;
  reward_id: string;
  loyalty_account_id: string;
  bill_id: string;
  discount_paise: number;
  reward_type?: 'discount' | 'free_item';
  free_menu_item_id?: string | null;
  redeemed_at: string;
}

export interface LoyaltyNotification {
  id: string;
  notification_type: string;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export type DietaryType = 'veg' | 'non_veg' | 'vegan' | 'egg';

export type OrderStatus =
  | 'NEW'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY'
  | 'SERVED'
  | 'COMPLETED'
  | 'CANCELLED';

export type KitchenItemStatus =
  | 'NEW'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY'
  | 'SERVED'
  | 'CANCELLED';

export type TableOccupancyStatus =
  | 'available'
  | 'occupied'
  | 'bill_requested'
  | 'reserved'
  | 'cleaning';

export type TableSessionStatus = 'open' | 'bill_requested' | 'settled' | 'closed' | 'void';

export type BillStatus =
  | 'draft'
  | 'finalized'
  | 'partially_paid'
  | 'paid'
  | 'cancelled'
  | 'credit_note_issued';

export type PaymentChannel = 'online' | 'counter';

export type PaymentMethod = 'upi' | 'razorpay' | 'cash' | 'counter_upi' | 'pos_card';

export interface RestaurantSettings {
  id: string;
  brand_name: string;
  is_placeholder_brand: boolean;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  tax_registration_label: string;
  tax_registration_number: string;
  currency_code: string;
  currency_symbol: string;
  tax_enabled: boolean;
  tax_name: string;
  tax_rate_bps: number;
  tax_inclusive: boolean;
  tax_treatment: 'single' | 'cgst_sgst';
  tax_discount_reduces_taxable_value: boolean;
  tax_verified: boolean;
  tax_verification_reference: string;
  service_charge_bps: number;
  invoice_prefix: string;
  invoice_footer: string;
  logo_url: string;
  primary_color: string;
  supported_languages: Language[];
  default_language: Language;
  razorpay_enabled: boolean;
  ai_enabled: boolean;
}

export interface KitchenStation {
  id: string;
  code: string;
  name: string;
  sort_order: number;
  is_active: boolean;
}

export interface StaffProfile {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  role_code: StaffRole;
  assigned_station_id: string | null;
  is_active: boolean;
  account_status: 'pending' | 'active' | 'suspended' | 'deactivated';
  created_at: string;
}

export interface StaffInvitation {
  id: string;
  auth_user_id: string;
  email: string;
  full_name: string;
  role_code: Exclude<StaffRole, 'owner'>;
  assigned_station_id: string | null;
  invited_by: string | null;
  status: 'pending' | 'accepted' | 'expired' | 'revoked';
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
}

export interface LocalizedText {
  en: string;
  te?: string;
  hi?: string;
}

export interface MenuTranslationRecord {
  id: string;
  entity_type: 'category' | 'menu_item' | 'addon';
  entity_id: string;
  language_code: Language;
  title: string;
  description: string;
  translation_status: 'draft' | 'pending_approval' | 'approved' | 'rejected';
  is_ai_generated: boolean;
}

export interface Category {
  id: string;
  slug: string;
  sort_order: number;
  is_active: boolean;
  titles: LocalizedText;
  descriptions: LocalizedText;
}

export interface MenuAddon {
  id: string;
  menu_item_id: string;
  price_paise: number;
  max_quantity: number;
  is_available: boolean;
  sort_order: number;
  titles: LocalizedText;
}

export interface MenuItemImage {
  id: string;
  menu_item_id: string;
  storage_path: string;
  public_url: string;
  alt_text: string;
  is_primary: boolean;
  sort_order: number;
}

export interface MenuItem {
  id: string;
  category_id: string;
  kitchen_station_id: string | null;
  sku: string;
  price_paise: number;
  dietary_type: DietaryType;
  allergens: string[];
  ingredients: string[];
  spice_level: 'mild' | 'medium' | 'spicy' | 'none';
  prep_time_minutes: number;
  is_available: boolean;
  is_popular: boolean;
  is_archived: boolean;
  sort_order: number;
  titles: LocalizedText;
  descriptions: LocalizedText;
  images: MenuItemImage[];
  addons: MenuAddon[];
}

export interface CartItem {
  cart_key: string;
  menu_item_id: string;
  title_en: string;
  titles: LocalizedText;
  unit_price_paise: number;
  quantity: number;
  selected_addons: Array<{
    id: string;
    titles: LocalizedText;
    price_paise: number;
  }>;
  special_instructions: string;
  image_url?: string;
}

export interface DiningTable {
  id: string;
  table_code: string;
  display_name: string;
  section: string;
  capacity: number;
  is_active: boolean;
  occupancy_status: TableOccupancyStatus;
  assigned_waiter_id: string | null;
}

export interface TableSession {
  id: string;
  table_id: string;
  status: TableSessionStatus;
  preferred_language: Language;
  guest_count: number;
  opened_at: string;
  bill_requested_at: string | null;
  closed_at: string | null;
  customer_user_id?: string | null;
}

export interface OrderItem {
  id: string;
  order_id: string;
  menu_item_id: string;
  kitchen_station_id: string | null;
  item_name_snapshot: string;
  item_name_localized_snapshot: Record<string, string>;
  unit_price_paise_snapshot: number;
  addons_snapshot: Array<{ id: string; name: string; price_paise: number }>;
  addons_total_paise: number;
  quantity: number;
  line_total_paise: number;
  special_instructions: string;
  kitchen_status: KitchenItemStatus;
  created_at: string;
}

export interface Order {
  id: string;
  order_number: string;
  table_session_id: string;
  table_id: string;
  status: OrderStatus;
  source: 'customer_qr' | 'waiter' | 'pos';
  special_instructions: string;
  subtotal_paise: number;
  created_at: string;
  order_items: OrderItem[];
  dining_tables?: { table_code: string; display_name: string } | null;
}

export interface BillItem {
  id: string;
  bill_id: string;
  order_id: string;
  order_item_id: string;
  item_name_snapshot: string;
  quantity: number;
  unit_price_paise: number;
  addons_total_paise: number;
  line_total_paise: number;
}

export interface Payment {
  id: string;
  bill_id: string;
  table_session_id: string;
  channel: PaymentChannel;
  method: PaymentMethod;
  amount_paise: number;
  status: 'pending' | 'authorized' | 'captured' | 'failed' | 'refunded' | 'partially_refunded';
  gateway_name: string;
  gateway_order_id: string | null;
  gateway_payment_id: string | null;
  gateway_signature_verified: boolean;
  cashier_id: string | null;
  captured_at: string | null;
  created_at: string;
}

export interface Bill {
  id: string;
  invoice_number: string;
  table_session_id: string;
  table_id: string;
  status: BillStatus;
  restaurant_snapshot: {
    brand_name?: string;
    address?: string;
    phone?: string;
    email?: string;
    tax_registration_label?: string;
    tax_registration_number?: string;
    invoice_footer?: string;
    currency_code?: string;
    currency_symbol?: string;
  };
  subtotal_paise: number;
  discount_paise: number;
  loyalty_discount_paise: number;
  taxable_paise: number | null;
  loyalty_reward_id: string | null;
  loyalty_reward_label?: string;
  loyalty_reward_order_item_id?: string | null;
  discount_reason: string;
  tax_rate_bps: number;
  tax_amount_paise: number;
  tax_breakdown: Array<{
    name: string;
    rate_bps: number;
    amount_paise: number;
    inclusive: boolean;
  }>;
  service_charge_paise: number;
  grand_total_paise: number;
  amount_paid_paise: number;
  outstanding_paise: number;
  is_immutable: boolean;
  reprint_count: number;
  credit_note_for_bill_id: string | null;
  finalized_at: string | null;
  bill_items?: BillItem[];
  payments?: Payment[];
  dining_tables?: { table_code: string; display_name: string } | null;
}

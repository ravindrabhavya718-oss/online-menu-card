-- ============================================================================
-- Migration 0001: Initial Schema for AURUM TABLE Dine-In Restaurant OS
-- Monetary rule: ALL currency amounts stored in integer paise (1 INR = 100 paise)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Sequences for human-readable sequential order and invoice numbers
CREATE SEQUENCE IF NOT EXISTS order_number_seq START WITH 1001;
CREATE SEQUENCE IF NOT EXISTS invoice_number_seq START WITH 10001;

-- 1. Roles
CREATE TABLE IF NOT EXISTS public.roles (
  code TEXT PRIMARY KEY CHECK (code IN ('owner', 'manager', 'cashier', 'kitchen', 'waiter')),
  display_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Kitchen Stations
CREATE TABLE IF NOT EXISTS public.kitchen_stations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Staff Profiles (linked to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL DEFAULT '',
  role_code TEXT NOT NULL REFERENCES public.roles(code),
  assigned_station_id UUID NULL REFERENCES public.kitchen_stations(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Restaurant Settings (single-restaurant configuration)
-- Note: Tax rate, tax registration, address, and phone remain blank/disabled until owner/accountant verifies and configures them.
CREATE TABLE IF NOT EXISTS public.restaurant_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton_key BOOLEAN NOT NULL UNIQUE DEFAULT TRUE CHECK (singleton_key = TRUE),
  brand_name TEXT NOT NULL DEFAULT 'AURUM TABLE',
  is_placeholder_brand BOOLEAN NOT NULL DEFAULT TRUE,
  tagline TEXT NOT NULL DEFAULT 'Contemporary Fine Dining',
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  tax_registration_label TEXT NOT NULL DEFAULT '',
  tax_registration_number TEXT NOT NULL DEFAULT '',
  currency_code TEXT NOT NULL DEFAULT 'INR' CHECK (char_length(currency_code) = 3),
  currency_symbol TEXT NOT NULL DEFAULT '₹',
  tax_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  tax_name TEXT NOT NULL DEFAULT 'Tax',
  tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps >= 0 AND tax_rate_bps <= 5000),
  tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE,
  service_charge_bps INTEGER NOT NULL DEFAULT 0 CHECK (service_charge_bps >= 0 AND service_charge_bps <= 3000),
  invoice_prefix TEXT NOT NULL DEFAULT 'INV',
  invoice_footer TEXT NOT NULL DEFAULT 'Thank you for dining with us.',
  receipt_format TEXT NOT NULL DEFAULT '80mm' CHECK (receipt_format IN ('58mm', '80mm', 'a4')),
  logo_url TEXT NOT NULL DEFAULT '',
  primary_color TEXT NOT NULL DEFAULT '#C9A45C',
  supported_languages TEXT[] NOT NULL DEFAULT ARRAY['en', 'te', 'hi'],
  default_language TEXT NOT NULL DEFAULT 'en' CHECK (default_language IN ('en', 'te', 'hi')),
  razorpay_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ai_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  thermal_bridge_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Categories
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Menu Items
CREATE TABLE IF NOT EXISTS public.menu_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES public.categories(id) ON DELETE RESTRICT,
  kitchen_station_id UUID NULL REFERENCES public.kitchen_stations(id) ON DELETE SET NULL,
  sku TEXT NOT NULL UNIQUE,
  price_paise INTEGER NOT NULL CHECK (price_paise >= 0),
  dietary_type TEXT NOT NULL DEFAULT 'veg' CHECK (dietary_type IN ('veg', 'non_veg', 'vegan', 'egg')),
  allergens TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ingredients TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  spice_level TEXT NOT NULL DEFAULT 'medium' CHECK (spice_level IN ('mild', 'medium', 'spicy', 'none')),
  prep_time_minutes INTEGER NOT NULL DEFAULT 15 CHECK (prep_time_minutes >= 1 AND prep_time_minutes <= 180),
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  is_popular BOOLEAN NOT NULL DEFAULT FALSE,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Menu Translations (English, Telugu, Hindi) with AI approval gate
CREATE TABLE IF NOT EXISTS public.menu_translations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('category', 'menu_item', 'addon')),
  entity_id UUID NOT NULL,
  language_code TEXT NOT NULL CHECK (language_code IN ('en', 'te', 'hi')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  translation_status TEXT NOT NULL DEFAULT 'approved' CHECK (translation_status IN ('draft', 'pending_approval', 'approved', 'rejected')),
  is_ai_generated BOOLEAN NOT NULL DEFAULT FALSE,
  approved_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (entity_type, entity_id, language_code)
);

-- 8. Menu Item Images
CREATE TABLE IF NOT EXISTS public.menu_item_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_item_id UUID NOT NULL REFERENCES public.menu_items(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL DEFAULT '',
  public_url TEXT NOT NULL,
  alt_text TEXT NOT NULL DEFAULT '',
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9. Menu Add-ons & Customizations
CREATE TABLE IF NOT EXISTS public.menu_addons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_item_id UUID NOT NULL REFERENCES public.menu_items(id) ON DELETE CASCADE,
  price_paise INTEGER NOT NULL DEFAULT 0 CHECK (price_paise >= 0),
  max_quantity INTEGER NOT NULL DEFAULT 1 CHECK (max_quantity >= 1 AND max_quantity <= 10),
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 10. Dining Tables
CREATE TABLE IF NOT EXISTS public.dining_tables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_code TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  section TEXT NOT NULL DEFAULT 'Main Dining',
  capacity INTEGER NOT NULL DEFAULT 4 CHECK (capacity >= 1 AND capacity <= 30),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  occupancy_status TEXT NOT NULL DEFAULT 'available'
    CHECK (occupancy_status IN ('available', 'occupied', 'bill_requested', 'reserved', 'cleaning')),
  assigned_waiter_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 11. QR Tokens (non-guessable opaque tokens; never expose internal IDs)
CREATE TABLE IF NOT EXISTS public.qr_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id UUID NOT NULL REFERENCES public.dining_tables(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  token_preview TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  revoked_at TIMESTAMPTZ NULL,
  expires_at TIMESTAMPTZ NULL,
  created_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 12. Table Sessions
CREATE TABLE IF NOT EXISTS public.table_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id UUID NOT NULL REFERENCES public.dining_tables(id) ON DELETE RESTRICT,
  session_token_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'bill_requested', 'settled', 'closed', 'void')),
  opened_by_qr_token_id UUID NULL REFERENCES public.qr_tokens(id) ON DELETE SET NULL,
  assigned_waiter_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  guest_count INTEGER NOT NULL DEFAULT 2 CHECK (guest_count >= 1 AND guest_count <= 30),
  preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'te', 'hi')),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  bill_requested_at TIMESTAMPTZ NULL,
  closed_at TIMESTAMPTZ NULL,
  closed_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL
);

-- Enforce single active session per table
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_table_session
  ON public.table_sessions (table_id)
  WHERE status IN ('open', 'bill_requested', 'settled');

-- 13. Orders
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT NOT NULL UNIQUE,
  table_session_id UUID NOT NULL REFERENCES public.table_sessions(id) ON DELETE RESTRICT,
  table_id UUID NOT NULL REFERENCES public.dining_tables(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'NEW'
    CHECK (status IN ('NEW', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'COMPLETED', 'CANCELLED')),
  source TEXT NOT NULL DEFAULT 'customer_qr' CHECK (source IN ('customer_qr', 'waiter', 'pos')),
  placed_by_staff_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  special_instructions TEXT NOT NULL DEFAULT '',
  subtotal_paise INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_paise >= 0),
  cancelled_reason TEXT NULL,
  cancelled_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 14. Order Items (with immutable price & localized name snapshots)
CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  menu_item_id UUID NOT NULL REFERENCES public.menu_items(id) ON DELETE RESTRICT,
  kitchen_station_id UUID NULL REFERENCES public.kitchen_stations(id) ON DELETE SET NULL,
  item_name_snapshot TEXT NOT NULL,
  item_name_localized_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  unit_price_paise_snapshot INTEGER NOT NULL CHECK (unit_price_paise_snapshot >= 0),
  addons_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  addons_total_paise INTEGER NOT NULL DEFAULT 0 CHECK (addons_total_paise >= 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 50),
  line_total_paise INTEGER NOT NULL CHECK (line_total_paise >= 0),
  special_instructions TEXT NOT NULL DEFAULT '',
  kitchen_status TEXT NOT NULL DEFAULT 'NEW'
    CHECK (kitchen_status IN ('NEW', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 15. Kitchen Events
CREATE TABLE IF NOT EXISTS public.kitchen_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  order_item_id UUID NULL REFERENCES public.order_items(id) ON DELETE CASCADE,
  station_id UUID NULL REFERENCES public.kitchen_stations(id) ON DELETE SET NULL,
  from_status TEXT NULL,
  to_status TEXT NOT NULL,
  actor_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 16. Bills / Invoices
CREATE TABLE IF NOT EXISTS public.bills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number TEXT NOT NULL UNIQUE,
  table_session_id UUID NOT NULL REFERENCES public.table_sessions(id) ON DELETE RESTRICT,
  table_id UUID NOT NULL REFERENCES public.dining_tables(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'finalized'
    CHECK (status IN ('draft', 'finalized', 'partially_paid', 'paid', 'cancelled', 'credit_note_issued')),
  restaurant_snapshot JSONB NOT NULL,
  subtotal_paise INTEGER NOT NULL CHECK (subtotal_paise >= 0),
  discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  discount_reason TEXT NOT NULL DEFAULT '',
  discount_authorized_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps >= 0),
  tax_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (tax_amount_paise >= 0),
  tax_breakdown JSONB NOT NULL DEFAULT '[]'::jsonb,
  service_charge_paise INTEGER NOT NULL DEFAULT 0 CHECK (service_charge_paise >= 0),
  grand_total_paise INTEGER NOT NULL CHECK (grand_total_paise >= 0),
  amount_paid_paise INTEGER NOT NULL DEFAULT 0 CHECK (amount_paid_paise >= 0),
  outstanding_paise INTEGER NOT NULL CHECK (outstanding_paise >= 0),
  is_immutable BOOLEAN NOT NULL DEFAULT TRUE,
  reprint_count INTEGER NOT NULL DEFAULT 0 CHECK (reprint_count >= 0),
  credit_note_for_bill_id UUID NULL REFERENCES public.bills(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL UNIQUE,
  finalized_at TIMESTAMPTZ NULL DEFAULT now(),
  finalized_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  cancelled_at TIMESTAMPTZ NULL,
  cancelled_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  cancellation_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_bill_paid_bounds CHECK (amount_paid_paise <= grand_total_paise OR grand_total_paise = 0)
);

-- Prevent duplicate active invoice per table session (cancelled/credit notes excluded)
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_bill_per_session
  ON public.bills (table_session_id)
  WHERE status IN ('draft', 'finalized', 'partially_paid', 'paid');

-- 17. Bill Items
CREATE TABLE IF NOT EXISTS public.bill_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id UUID NOT NULL REFERENCES public.bills(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  order_item_id UUID NOT NULL REFERENCES public.order_items(id) ON DELETE RESTRICT,
  item_name_snapshot TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
  addons_total_paise INTEGER NOT NULL DEFAULT 0 CHECK (addons_total_paise >= 0),
  line_total_paise INTEGER NOT NULL CHECK (line_total_paise >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 18. Payments
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id UUID NOT NULL REFERENCES public.bills(id) ON DELETE RESTRICT,
  table_session_id UUID NOT NULL REFERENCES public.table_sessions(id) ON DELETE RESTRICT,
  channel TEXT NOT NULL CHECK (channel IN ('online', 'counter')),
  method TEXT NOT NULL CHECK (method IN ('upi', 'razorpay', 'cash', 'counter_upi', 'pos_card')),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'authorized', 'captured', 'failed', 'refunded', 'partially_refunded')),
  gateway_name TEXT NOT NULL DEFAULT '',
  gateway_order_id TEXT NULL,
  gateway_payment_id TEXT NULL,
  gateway_signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
  cashier_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  captured_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_gateway_payment_id
  ON public.payments (gateway_payment_id)
  WHERE gateway_payment_id IS NOT NULL;

-- 19. Payment Events (idempotent webhook & gateway audit trail)
CREATE TABLE IF NOT EXISTS public.payment_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NULL REFERENCES public.payments(id) ON DELETE SET NULL,
  gateway_event_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
  processed BOOLEAN NOT NULL DEFAULT FALSE,
  error_message TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 20. Refunds
CREATE TABLE IF NOT EXISTS public.refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  bill_id UUID NOT NULL REFERENCES public.bills(id) ON DELETE RESTRICT,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processed', 'failed')),
  gateway_refund_id TEXT NULL,
  processed_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ NULL
);

-- 21. Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  before_state JSONB NULL,
  after_state JSONB NULL,
  ip_address TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- Performance Indexes
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_menu_items_cat ON public.menu_items(category_id, is_archived, is_available);
CREATE INDEX IF NOT EXISTS idx_menu_translations_lookup ON public.menu_translations(entity_type, entity_id, language_code, translation_status);
CREATE INDEX IF NOT EXISTS idx_menu_images_item ON public.menu_item_images(menu_item_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_menu_addons_item ON public.menu_addons(menu_item_id, is_available);
CREATE INDEX IF NOT EXISTS idx_qr_tokens_table ON public.qr_tokens(table_id, is_active);
CREATE INDEX IF NOT EXISTS idx_table_sessions_table ON public.table_sessions(table_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_session ON public.orders(table_session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(status, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON public.order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_station ON public.order_items(kitchen_station_id, kitchen_status);
CREATE INDEX IF NOT EXISTS idx_kitchen_events_order ON public.kitchen_events(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bills_session ON public.bills(table_session_id);
CREATE INDEX IF NOT EXISTS idx_bills_created ON public.bills(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_bill ON public.payments(bill_id, status);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs(entity_type, entity_id, created_at DESC);

-- Automatic updated_at trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'kitchen_stations', 'profiles', 'restaurant_settings', 'categories',
    'menu_items', 'menu_translations', 'menu_addons', 'dining_tables',
    'orders', 'order_items', 'bills', 'payments'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I', tbl, tbl);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', tbl, tbl);
  END LOOP;
END;
$$;

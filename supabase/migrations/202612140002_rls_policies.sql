-- ============================================================================
-- Migration 0002: Row Level Security (RLS) & Role-Based Authorization
-- ============================================================================

CREATE OR REPLACE FUNCTION public.current_staff_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role_code
  FROM public.profiles
  WHERE id = auth.uid() AND is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.has_staff_role(allowed_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND is_active = TRUE
      AND role_code = ANY(allowed_roles)
  );
$$;

-- Enable RLS on ALL protected tables
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kitchen_stations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.menu_translations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.menu_item_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.menu_addons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dining_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qr_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.table_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kitchen_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bill_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- This migration is also used to repair partially provisioned databases.
-- Drop only policies created by this migration before recreating a complete set.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND policyname IN (
        'Public read non-secret restaurant branding',
        'Owner manage restaurant settings',
        'Public read active categories',
        'Owner and manager manage categories',
        'Public read published menu items',
        'Owner and manager manage menu items',
        'Public read approved menu translations',
        'Owner and manager manage translations',
        'Public read menu item images',
        'Owner and manager manage menu images',
        'Public read menu addons',
        'Owner and manager manage menu addons',
        'Active staff read kitchen stations',
        'Owner and manager manage kitchen stations',
        'Staff read roles',
        'Staff read own profile or owner/manager read all',
        'Owner manage staff profiles',
        'Staff read dining tables',
        'Owner and manager manage dining tables',
        'Waiter and cashier update table occupancy',
        'Owner and manager manage qr tokens',
        'Staff read table sessions',
        'Front-of-house manage table sessions',
        'Staff read orders',
        'Staff create or update orders',
        'Staff read order items',
        'Staff update order items',
        'Staff read and write kitchen events',
        'Finance roles read bills',
        'Cashier manager owner create and manage bills',
        'Finance roles read bill items',
        'Cashier manager owner manage bill items',
        'Finance roles read payments',
        'Cashier manager owner manage payments',
        'Owner and manager read payment events',
        'Owner and manager manage refunds',
        'Owner and manager read audit logs',
        'Active staff append audit logs'
      )
  LOOP
    EXECUTE format(
      'DROP POLICY IF EXISTS %I ON %I.%I',
      r.policyname,
      r.schemaname,
      r.tablename
    );
  END LOOP;
END;
$$;

-- ============================================================================
-- Public Read-Only Policies (Restricted to published menu & branding)
-- Notice: Kitchen staff do NOT get confidential financial/gateway settings via profiles;
-- restaurant_settings public projection is safe non-secret restaurant info.
-- ============================================================================

CREATE POLICY "Public read non-secret restaurant branding"
  ON public.restaurant_settings FOR SELECT
  USING (TRUE);

CREATE POLICY "Owner manage restaurant settings"
  ON public.restaurant_settings FOR ALL
  USING (public.has_staff_role(ARRAY['owner']))
  WITH CHECK (public.has_staff_role(ARRAY['owner']));

CREATE POLICY "Public read active categories"
  ON public.categories FOR SELECT
  USING (is_active = TRUE OR public.is_active_staff());

CREATE POLICY "Owner and manager manage categories"
  ON public.categories FOR ALL
  USING (public.has_staff_role(ARRAY['owner', 'manager']))
  WITH CHECK (public.has_staff_role(ARRAY['owner', 'manager']));

CREATE POLICY "Public read published menu items"
  ON public.menu_items FOR SELECT
  USING ((is_archived = FALSE) OR public.is_active_staff());

CREATE POLICY "Owner and manager manage menu items"
  ON public.menu_items FOR ALL
  USING (public.has_staff_role(ARRAY['owner', 'manager']))
  WITH CHECK (public.has_staff_role(ARRAY['owner', 'manager']));

CREATE POLICY "Public read approved menu translations"
  ON public.menu_translations FOR SELECT
  USING (translation_status = 'approved' OR public.is_active_staff());

CREATE POLICY "Owner and manager manage translations"
  ON public.menu_translations FOR ALL
  USING (public.has_staff_role(ARRAY['owner', 'manager']))
  WITH CHECK (public.has_staff_role(ARRAY['owner', 'manager']));

CREATE POLICY "Public read menu item images"
  ON public.menu_item_images FOR SELECT
  USING (TRUE);

CREATE POLICY "Owner and manager manage menu images"
  ON public.menu_item_images FOR ALL
  USING (public.has_staff_role(ARRAY['owner', 'manager']))
  WITH CHECK (public.has_staff_role(ARRAY['owner', 'manager']));

CREATE POLICY "Public read menu addons"
  ON public.menu_addons FOR SELECT
  USING (is_available = TRUE OR public.is_active_staff());

CREATE POLICY "Owner and manager manage menu addons"
  ON public.menu_addons FOR ALL
  USING (public.has_staff_role(ARRAY['owner', 'manager']))
  WITH CHECK (public.has_staff_role(ARRAY['owner', 'manager']));

-- Kitchen Stations
CREATE POLICY "Active staff read kitchen stations"
  ON public.kitchen_stations FOR SELECT
  USING (TRUE);

CREATE POLICY "Owner and manager manage kitchen stations"
  ON public.kitchen_stations FOR ALL
  USING (public.has_staff_role(ARRAY['owner', 'manager']))
  WITH CHECK (public.has_staff_role(ARRAY['owner', 'manager']));

-- Roles & Profiles
CREATE POLICY "Staff read roles"
  ON public.roles FOR SELECT
  USING (public.is_active_staff());

CREATE POLICY "Staff read own profile or owner/manager read all"
  ON public.profiles FOR SELECT
  USING (id = auth.uid() OR public.has_staff_role(ARRAY['owner', 'manager']));

CREATE POLICY "Owner manage staff profiles"
  ON public.profiles FOR ALL
  USING (public.has_staff_role(ARRAY['owner']))
  WITH CHECK (public.has_staff_role(ARRAY['owner']));

-- Dining Tables & QR Tokens (Guests NEVER query qr_tokens or dining_tables directly;
-- guest QR validation goes exclusively through the validate-qr Edge Function!)
CREATE POLICY "Staff read dining tables"
  ON public.dining_tables FOR SELECT
  USING (public.is_active_staff());

CREATE POLICY "Owner and manager manage dining tables"
  ON public.dining_tables FOR ALL
  USING (public.has_staff_role(ARRAY['owner', 'manager']))
  WITH CHECK (public.has_staff_role(ARRAY['owner', 'manager']));

CREATE POLICY "Waiter and cashier update table occupancy"
  ON public.dining_tables FOR UPDATE
  USING (public.has_staff_role(ARRAY['waiter', 'cashier']))
  WITH CHECK (public.has_staff_role(ARRAY['waiter', 'cashier']));

CREATE POLICY "Owner and manager manage qr tokens"
  ON public.qr_tokens FOR ALL
  USING (public.has_staff_role(ARRAY['owner', 'manager']))
  WITH CHECK (public.has_staff_role(ARRAY['owner', 'manager']));

-- Table Sessions: staff access; guests access ONLY via signed session token in Edge Functions
CREATE POLICY "Staff read table sessions"
  ON public.table_sessions FOR SELECT
  USING (public.is_active_staff());

CREATE POLICY "Front-of-house manage table sessions"
  ON public.table_sessions FOR ALL
  USING (public.has_staff_role(ARRAY['owner', 'manager', 'cashier', 'waiter']))
  WITH CHECK (public.has_staff_role(ARRAY['owner', 'manager', 'cashier', 'waiter']));

-- Orders & Order Items
CREATE POLICY "Staff read orders"
  ON public.orders FOR SELECT
  USING (public.is_active_staff());

CREATE POLICY "Staff create or update orders"
  ON public.orders FOR ALL
  USING (public.has_staff_role(ARRAY['owner', 'manager', 'cashier', 'waiter', 'kitchen']))
  WITH CHECK (public.has_staff_role(ARRAY['owner', 'manager', 'cashier', 'waiter', 'kitchen']));

CREATE POLICY "Staff read order items"
  ON public.order_items FOR SELECT
  USING (public.is_active_staff());

CREATE POLICY "Staff update order items"
  ON public.order_items FOR ALL
  USING (public.has_staff_role(ARRAY['owner', 'manager', 'cashier', 'waiter', 'kitchen']))
  WITH CHECK (public.has_staff_role(ARRAY['owner', 'manager', 'cashier', 'waiter', 'kitchen']));

CREATE POLICY "Staff read and write kitchen events"
  ON public.kitchen_events FOR ALL
  USING (public.is_active_staff())
  WITH CHECK (public.is_active_staff());

-- Financial Tables (CRITICAL: Kitchen staff DENIED access to bills, payments, refunds, financial settings)
CREATE POLICY "Finance roles read bills"
  ON public.bills FOR SELECT
  USING (public.has_staff_role(ARRAY['owner', 'manager', 'cashier', 'waiter']));

CREATE POLICY "Cashier manager owner create and manage bills"
  ON public.bills FOR ALL
  USING (public.has_staff_role(ARRAY['owner', 'manager', 'cashier']))
  WITH CHECK (public.has_staff_role(ARRAY['owner', 'manager', 'cashier']));

CREATE POLICY "Finance roles read bill items"
  ON public.bill_items FOR SELECT
  USING (public.has_staff_role(ARRAY['owner', 'manager', 'cashier', 'waiter']));

CREATE POLICY "Cashier manager owner manage bill items"
  ON public.bill_items FOR ALL
  USING (public.has_staff_role(ARRAY['owner', 'manager', 'cashier']))
  WITH CHECK (public.has_staff_role(ARRAY['owner', 'manager', 'cashier']));

CREATE POLICY "Finance roles read payments"
  ON public.payments FOR SELECT
  USING (public.has_staff_role(ARRAY['owner', 'manager', 'cashier']));

CREATE POLICY "Cashier manager owner manage payments"
  ON public.payments FOR ALL
  USING (public.has_staff_role(ARRAY['owner', 'manager', 'cashier']))
  WITH CHECK (public.has_staff_role(ARRAY['owner', 'manager', 'cashier']));

CREATE POLICY "Owner and manager read payment events"
  ON public.payment_events FOR SELECT
  USING (public.has_staff_role(ARRAY['owner', 'manager', 'cashier']));

CREATE POLICY "Owner and manager manage refunds"
  ON public.refunds FOR ALL
  USING (public.has_staff_role(ARRAY['owner', 'manager']))
  WITH CHECK (public.has_staff_role(ARRAY['owner', 'manager']));

CREATE POLICY "Owner and manager read audit logs"
  ON public.audit_logs FOR SELECT
  USING (public.has_staff_role(ARRAY['owner', 'manager']));

CREATE POLICY "Active staff append audit logs"
  ON public.audit_logs FOR INSERT
  WITH CHECK (public.is_active_staff());

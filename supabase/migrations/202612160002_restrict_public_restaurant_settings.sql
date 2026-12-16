DROP POLICY IF EXISTS "Public read non-secret restaurant branding"
  ON public.restaurant_settings;

CREATE POLICY "Payment staff read restaurant settings"
  ON public.restaurant_settings FOR SELECT
  USING (public.has_staff_role(ARRAY['owner', 'manager', 'cashier']));

REVOKE ALL PRIVILEGES ON TABLE public.restaurant_settings FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.restaurant_settings TO authenticated;

CREATE VIEW public.public_restaurant_settings
  WITH (security_barrier = true)
AS
SELECT
  id,
  brand_name,
  is_placeholder_brand,
  tagline,
  address,
  phone,
  currency_code,
  currency_symbol,
  logo_url,
  primary_color,
  supported_languages,
  default_language,
  ai_enabled
FROM public.restaurant_settings;

REVOKE ALL ON public.public_restaurant_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.public_restaurant_settings TO anon, authenticated;

-- RK RESTAURANT digital-only configuration migration.

ALTER TABLE public.restaurant_settings
  DROP CONSTRAINT IF EXISTS restaurant_settings_receipt_format_check;

ALTER TABLE public.restaurant_settings
  ADD CONSTRAINT restaurant_settings_receipt_format_check
  CHECK (receipt_format IN ('digital'));

UPDATE public.restaurant_settings
SET brand_name = 'RK RESTAURANT – Since 1971',
    is_placeholder_brand = FALSE,
    receipt_format = 'digital'
WHERE singleton_key = TRUE;

COMMENT ON TABLE public.restaurant_settings IS 'RK RESTAURANT - Since 1971 digital-only restaurant configuration.';

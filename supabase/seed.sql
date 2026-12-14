-- RK RESTAURANT seed data.
-- Intentionally contains no invented menu, dish, price, payment, customer, or dining-table records.

INSERT INTO public.roles (code, display_name, description, permissions) VALUES
  ('owner', 'Owner', 'Full system governance, settings, staff, tax, reports, refunds', '{"all": true}'::jsonb),
  ('manager', 'Manager', 'Menu, tables, QR management, voids, discounts, reports', '{"menu": true, "tables": true, "orders": true, "billing": true, "reports": true}'::jsonb),
  ('cashier', 'Cashier / POS', 'Digital bills, counter and online payments, session closure', '{"billing": true, "payments": true, "tables": true}'::jsonb),
  ('kitchen', 'Kitchen Staff', 'Kitchen Display System status transitions only', '{"kds": true}'::jsonb),
  ('waiter', 'Waiter', 'Assigned tables, order placement, serving status, bill requests', '{"tables": true, "orders": true, "serve": true, "request_bill": true}'::jsonb)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.restaurant_settings (
  singleton_key, brand_name, is_placeholder_brand, tagline,
  address, phone, email, tax_registration_label, tax_registration_number,
  currency_code, currency_symbol, tax_enabled, tax_name, tax_rate_bps,
  tax_inclusive, service_charge_bps,   invoice_prefix, invoice_footer, receipt_format
) VALUES (
  TRUE,
  'RK RESTAURANT – Since 1971',
  FALSE,
  'Digital Dine-In Experience',
  '',
  '',
  '',
  '',
  '',
  'INR',
  '₹',
  FALSE,
  'Tax',
  0,
  FALSE,
  0,
  'INV',
  'Thank you for dining with RK RESTAURANT – Since 1971.',
  'digital'
)
ON CONFLICT (singleton_key) DO UPDATE
SET brand_name = EXCLUDED.brand_name,
    is_placeholder_brand = FALSE,
    tagline = EXCLUDED.tagline,
    receipt_format = 'digital';

# RK RESTAURANT – Since 1971

A complete digital dine-in restaurant platform built with **React, TypeScript, Vite, Tailwind CSS, PWA, and Supabase**. Features include English, Telugu and Hindi support, secure table QR menus, live kitchen operations, digital bills, PDF invoices, and owner administration. This system has no physical printer dependency.

> The application uses the final restaurant name **RK RESTAURANT – Since 1971**. Address, phone, logo, tax treatment, and registration numbers remain owner-managed configuration values.

## Digital Loyalty
- Customer card: `/loyalty`
- Admin loyalty configuration and reports: Owner/Manager `/admin` → Loyalty
- Staff award: Cashier after an eligible bill is fully paid
- Cashier redemption: the 50% reward is reserved on the next eligible invoice and redeemed only when the bill is fully paid
- Loyalty sign-in: Google OAuth through Supabase Auth; disabled until provider credentials and the GitHub Actions variable are configured
- Six valid stamps unlock one 50% discount for the next eligible visit; redemption starts a fresh six-stamp cycle.

## Loyalty Discount & GST

- Apply the database migration and deploy the updated invoice/loyalty functions before using the changed billing workflow:
  ```bash
  supabase db push
  supabase functions deploy loyalty-manage
  supabase functions deploy generate-invoice-pdf
  ```
- The owner must have a qualified tax professional verify the rate, inclusive/exclusive pricing, tax split, and whether the loyalty discount reduces the taxable value before enabling tax. Save the verification reference in **Admin → Settings**. Tax remains inactive by default, and invoice finalization is blocked if tax is enabled without a verified positive rate and reference.
- No GST rate is assumed by the application. The owner must verify the applicable treatment, including CGST/SGST versus a single component, for the restaurant's circumstances.
- Finalized invoice lines and tax records are immutable. The invoice records the loyalty reward ID; payment of the full balance redeems it exactly once.

---

## Architecture Overview

- **Frontend (`/src`)**:
  - **Customer Website & QR Menu** (`/` & `/m/:token`): Mobile-first luxury menu, language switcher (`en` / `te` / `hi`), dietary & allergen indicators, add-on customization, session-persistent cart, live kitchen tracking, bill request, online payment, and PDF invoice download.
  - **Kitchen Display System (`/kitchen`)**: Realtime station-routed order tickets (`Starters`, `Mains`, `Beverages`, `Desserts`), audio/visual alerts, item and order status transitions (`NEW → ACCEPTED → PREPARING → READY`). Financial/tax data is strictly restricted.
  - **Waiter Floor Console (`/waiter`)**: Table occupancy, seat guests, add authorized items, mark dishes `SERVED`, and trigger bill requests.
  - **Cashier / POS System (`/pos`)**: Consolidates all session orders, previews authorized discounts and configured taxes, finalizes immutable invoices via PostgreSQL transactional RPC, supports counter and online payments, downloads server-generated PDF invoices, and closes settled table sessions.
  - **Owner Admin Dashboard (`/admin`)**: KPIs, Menu & Multilingual Catalog (with AI translation approval queue), Tables & Printable QR Cards, Orders, Payments & Refunds, Staff Provisioning, Sales/Tax Reports with CSV export, and System Settings.
- **Database (`/supabase/migrations`)**:
  - 21 normalized PostgreSQL tables with integer paise monetary columns, `CHECK` constraints, immutability triggers on finalized `bills` and `bill_items`, transactional RPCs (`create_dinein_order`, `consolidate_and_finalize_bill`, `record_payment_settlement`), and strict Row Level Security (RLS).
- **Edge Functions (`/supabase/functions`)**:
  - `validate-qr`, `guest-session`, `guest-order`, `create-razorpay-order`, `verify-razorpay-payment`, `razorpay-webhook`, `generate-invoice-pdf`, `ai-assistant`, `staff-manage`.

---

## Quick Setup

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure environment**:
   Copy `.env.example` to `.env.local` and supply your Supabase project URL and anon key.
3. **Apply Database Migrations & Seed**:
   ```bash
   supabase db push
   # Or reset local Supabase:
   supabase start
   supabase db reset
   ```
4. **Provision the First Owner User**:
   Create an Auth user in Supabase Dashboard (Authentication → Users), then insert their profile row into `public.profiles` with `role_code = 'owner'`.
5. **Run Development Server**:
   ```bash
   npm run dev
   ```

---

## Integration Status (Awaiting Credentials)

The following external integrations have complete server-side Edge Function implementations and will remain safely disabled (never faking success) until credentials are added via `supabase secrets set`:

| Integration | Required Server Secrets | Behavior Until Configured |
| :--- | :--- | :--- |
| **Razorpay Online Payments** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Returns HTTP `503 awaiting_credentials`; counter payments remain active. |
| **QR Session HMAC Signing** | `QR_TOKEN_HMAC_SECRET` | Required before deploying `validate-qr`, `guest-session`, `guest-order`. |
| **Optional AI Assistant** | `AI_API_KEY`, `AI_API_ENDPOINT` | Safely disabled; AI never alters prices, taxes, invoices, or totals. |

---

## Documentation Index

- [Deployment Guide](docs/DEPLOYMENT.md)
- [Backup & Recovery](docs/BACKUP_AND_RECOVERY.md)
- [Testing & QA](docs/TESTING.md)

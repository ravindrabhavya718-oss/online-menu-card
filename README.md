# AURUM TABLE — Smart Dine-In Restaurant Digital Operating System

A complete, dine-in-only luxury restaurant digital platform built with **React, TypeScript, Vite, Tailwind CSS, PWA, Supabase (PostgreSQL, Auth, Storage, Realtime, Edge Functions)**, Razorpay server-verified payments, multilingual support (**English, Telugu, Hindi**), QR table management, Kitchen Display System (KDS), Waiter floor console, Cashier/POS billing, PDF/Thermal receipts, and Owner administration.

> **Configurable Brand Notice:** `AURUM TABLE` is a configurable brand placeholder. Restaurant name, address, phone, logo, tax treatment, and registration numbers are deliberately left blank/unassumed until configured by the owner and verified by an accountant.

---

## Architecture Overview

- **Frontend (`/src`)**:
  - **Customer Website & QR Menu** (`/` & `/m/:token`): Mobile-first luxury menu, language switcher (`en` / `te` / `hi`), dietary & allergen indicators, add-on customization, session-persistent cart, live kitchen tracking, bill request, online payment, and PDF invoice download.
  - **Kitchen Display System (`/kitchen`)**: Realtime station-routed order tickets (`Starters`, `Mains`, `Beverages`, `Desserts`), audio/visual alerts, item and order status transitions (`NEW → ACCEPTED → PREPARING → READY`). Financial/tax data is strictly restricted.
  - **Waiter Floor Console (`/waiter`)**: Table occupancy, seat guests, add authorized items, mark dishes `SERVED`, and trigger bill requests.
  - **Cashier / POS System (`/pos`)**: Consolidates all session orders, previews authorized discounts and configured taxes, finalizes **immutable** invoices via PostgreSQL transactional RPC, processes partial/split counter & online payments, prints `58mm`/`80mm`/`A4` receipts with reprint `[DUPLICATE COPY]` tracking, downloads server PDFs, and closes settled table sessions.
  - **Owner Admin Dashboard (`/admin`)**: KPIs, Menu & Multilingual Catalog (with AI translation approval queue), Tables & Printable QR Cards, Orders, Payments & Refunds, Staff Provisioning, Sales/Tax Reports with CSV export, and System Settings.
- **Database (`/supabase/migrations`)**:
  - 21 normalized PostgreSQL tables with integer paise monetary columns, `CHECK` constraints, immutability triggers on finalized `bills` and `bill_items`, transactional RPCs (`create_dinein_order`, `consolidate_and_finalize_bill`, `record_payment_settlement`), and strict Row Level Security (RLS).
- **Edge Functions (`/supabase/functions`)**:
  - `validate-qr`, `guest-session`, `guest-order`, `create-razorpay-order`, `verify-razorpay-payment`, `razorpay-webhook`, `generate-invoice-pdf`, `ai-assistant`, `staff-manage`, `thermal-print`.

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
| **ESC/POS Thermal Printer Bridge** | `THERMAL_PRINTER_BRIDGE_URL`, `THERMAL_PRINTER_BRIDGE_TOKEN` | Falls back cleanly to browser print dialog (`58mm` / `80mm` / `A4`). |

---

## Documentation Index

- [Deployment Guide](docs/DEPLOYMENT.md)
- [Backup & Recovery](docs/BACKUP_AND_RECOVERY.md)
- [Testing & QA](docs/TESTING.md)

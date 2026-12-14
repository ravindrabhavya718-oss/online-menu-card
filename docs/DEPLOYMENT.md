# Deployment Guide

## 1. Prerequisites
- Supabase project (PostgreSQL 15+, Auth, Storage, Realtime, Edge Functions)
- Node.js 20+ and Supabase CLI
- HTTPS domain for PWA installation & Razorpay Checkout

## 2. Database & Storage Deployment
```bash
supabase link --project-ref <YOUR_PROJECT_REF>
supabase db push
```
Optionally load sample menu & dining tables:
```bash
psql "$SUPABASE_DB_URL" -f supabase/seed.sql
```

## 3. Configure Server Secrets (Never put these in `.env.local` or Git)
```bash
supabase secrets set \
  QR_TOKEN_HMAC_SECRET="$(openssl rand -hex 32)" \
  RAZORPAY_KEY_ID="rzp_live_xxx" \
  RAZORPAY_KEY_SECRET="xxx" \
  RAZORPAY_WEBHOOK_SECRET="whsec_xxx"
```

Optional integrations:
```bash
supabase secrets set \
  AI_API_KEY="xxx" \
  AI_API_ENDPOINT="https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent"
```

## 4. Deploy Edge Functions
```bash
supabase functions deploy validate-qr
supabase functions deploy guest-session
supabase functions deploy guest-order
supabase functions deploy create-razorpay-order
supabase functions deploy verify-razorpay-payment
supabase functions deploy razorpay-webhook
supabase functions deploy generate-invoice-pdf
supabase functions deploy ai-assistant
supabase functions deploy staff-manage
supabase functions deploy loyalty-manage
```

Configure Razorpay Webhook URL to:
`https://<YOUR_PROJECT_REF>.supabase.co/functions/v1/razorpay-webhook`
Subscribe to `payment.captured` and `payment.failed`.

## 5. Build & Deploy Frontend
```bash
npm run typecheck
npm run test
npm run build
```
For GitHub Pages, push to `main` and enable Pages from GitHub Actions using the included workflow. For Vercel, Netlify, or Cloudflare Pages, deploy `dist/` with SPA fallback (`/* -> /index.html`).

## 6. Pre-Production Acceptance Checklist
- [ ] Confirm RK RESTAURANT – Since 1971 branding and owner-provided address, phone, logo, and tax details.
- [ ] Verify tax rate, inclusive/exclusive setting, and registration ID with your accountant.
- [ ] Test live Razorpay checkout & webhook signature verification in test mode before switching to live keys.

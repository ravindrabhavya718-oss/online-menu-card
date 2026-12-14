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
Optionally load default restaurant settings and staff roles (no sample dishes or customer data):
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

### Configure Google sign-in for loyalty
Google sign-in is disabled in this repository configuration by default. It cannot be confirmed as enabled in the hosted Supabase dashboard from this workspace.

1. In Google Cloud Console, create an OAuth 2.0 **Web application** client.
2. Add this Authorized redirect URI to the Google client:
   `https://<SUPABASE_PROJECT_REF>.supabase.co/auth/v1/callback`
3. In Supabase Dashboard → Authentication → Sign In / Providers → Google, enable Google and enter the Google **Client ID** and **Client Secret**. Keep the secret in Supabase's provider settings; never put it in a `VITE_` variable or commit it.
4. In Supabase Dashboard → Authentication → URL Configuration, set the Site URL to:
   `https://ravindrabhavya718-oss.github.io/online-menu-card/`
   Add these Redirect URLs:
   `https://ravindrabhavya718-oss.github.io/online-menu-card/loyalty`
   `http://localhost:5173/online-menu-card/loyalty`
5. In GitHub repository Settings → Secrets and variables → Actions → Variables, set `VITE_GOOGLE_OAUTH_ENABLED` to `true`, then rerun the Pages workflow. The login control remains disabled until this is done.

For local Supabase, set `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` in the local Supabase environment and enable the provider in `supabase/config.toml` only after adding valid credentials. Set `VITE_GOOGLE_OAUTH_ENABLED=true` in local `.env.local` after Google and Supabase provider setup is complete.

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

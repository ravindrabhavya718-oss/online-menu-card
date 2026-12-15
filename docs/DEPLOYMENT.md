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
OWNER_SETUP_TOKEN="$(openssl rand -hex 32)"
supabase secrets set \
  OWNER_SETUP_TOKEN="$OWNER_SETUP_TOKEN" \
  STAFF_INVITE_REDIRECT_URL="https://ravindrabhavya718-oss.github.io/online-menu-card/staff/accept-invite" \
  QR_TOKEN_HMAC_SECRET="$(openssl rand -hex 32)" \
  RAZORPAY_KEY_ID="rzp_live_xxx" \
  RAZORPAY_KEY_SECRET="xxx" \
  RAZORPAY_WEBHOOK_SECRET="whsec_xxx"
```

### GitHub Pages frontend backend settings
The Pages build must receive these **Actions variables** in GitHub repository Settings → Secrets and variables → Actions → Variables:

- `VITE_SUPABASE_URL`: `https://zivcagztbmrwezllmixu.supabase.co`
- `VITE_SUPABASE_ANON_KEY`: the public anon/publishable key for that same project. This key is intended for browser use and is protected by RLS; never use a service-role key.
- `VITE_GOOGLE_OAUTH_ENABLED`: leave `false` (or unset) until Google is enabled and verified in that exact Supabase project; then set to `true`.

The Pages workflow now fails rather than publishing a frontend without the required Supabase URL/key. After setting variables, rerun the `Deploy to GitHub Pages` workflow.

The current project reference is `zivcagztbmrwezllmixu`. The deployed Pages JavaScript was checked and currently contains no Supabase project origin, so the existing deployment is not connected to a backend until these variables are configured and the Pages workflow is rerun.

### First owner setup and staff invitations
Staff accounts are not pre-created. Public visitors cannot create owner accounts: the first owner must use the one-time `OWNER_SETUP_TOKEN`, which the server validates and consumes against the database's atomic setup state.

1. Generate a fresh, high-entropy setup token as shown above. Keep the shell variable in a password manager and give the token only to the authorized restaurant owner over a secure channel. Never add it to frontend environment variables, source control, or a URL.
2. Link the Supabase CLI to project ref `zivcagztbmrwezllmixu`, apply the migrations, and deploy the public-entrypoint function with its configured JWT behavior:
   ```bash
   supabase link --project-ref zivcagztbmrwezllmixu
   supabase db push
   supabase functions deploy staff-manage --no-verify-jwt
   supabase secrets set OWNER_SETUP_TOKEN="$OWNER_SETUP_TOKEN"
   ```
   `staff-manage` handles its own authorization: first-owner creation requires the one-time setup token, and all later staff-management actions require an active Owner JWT. `--no-verify-jwt` is required so the pre-authentication status/setup actions reach those checks; it does not grant staff access.
   The project's `staff-manage` endpoint currently returns HTTP 404, so it must be deployed to this same project before the setup page can reach it.
3. Open `https://ravindrabhavya718-oss.github.io/online-menu-card/staff/setup`, enter the setup token, owner name, email, and a password of at least 12 characters. The database permits this setup only once.
4. After the owner account is established, remove the bootstrap secret with `supabase secrets unset OWNER_SETUP_TOKEN`.
5. Configure custom SMTP in Supabase Dashboard → Authentication → SMTP Settings. Required values are a verified sender email and the provider's SMTP host, port, username, and password. Verify the sending domain's DNS records with the email provider. Supabase's default email sender is not suitable for production invitations.
6. Set the Supabase Auth email templates (invite and password recovery) and set the Email OTP/link expiry to one hour to match the staff invitation expiry.
7. Add this exact redirect to Supabase Dashboard → Authentication → URL Configuration → Redirect URLs:
   `https://ravindrabhavya718-oss.github.io/online-menu-card/staff/accept-invite`
   For local development also allow:
   `http://localhost:5173/online-menu-card/staff/accept-invite`
   The deployed redirect must match the `STAFF_INVITE_REDIRECT_URL` Edge Function secret.
8. Sign in as the owner and use **Staff & Roles** to invite Managers, Cashiers, Waiters, or Kitchen Staff. Staff must open their email link and set a password of at least 12 characters before their account is activated. Owners can change roles, activate, suspend, deactivate, or revoke pending invitations.

Legacy non-owner profiles are retained but are marked deactivated by the staff-onboarding migration because they have no invitation acceptance record. The owner must send them a new invitation before they can access staff features.

The staff portal uses Supabase Auth email/password accounts created through owner invitations; Google OAuth is not required for staff access. Customer loyalty's Google provider is separate and remains unavailable until its Google Client ID and Client Secret are configured as described below.

### Configure Google sign-in for loyalty
The configured project currently reports Google OAuth disabled, with no Site URL and no redirect allowlist entries. The feature flag alone does not enable the Supabase provider; the loyalty page now checks the selected project's Auth settings and keeps the button disabled until Google is enabled.

1. In Google Cloud Console, create an OAuth 2.0 **Web application** client and provide its Client ID and Client Secret to the Supabase provider form.
2. Add this Authorized redirect URI to the Google client:
   `https://zivcagztbmrwezllmixu.supabase.co/auth/v1/callback`
3. In Supabase Dashboard → Authentication → Sign In / Providers → Google, enable Google and enter the Google **Client ID** and **Client Secret**. Keep the secret in Supabase's provider settings; never put it in a `VITE_` variable or commit it.
4. In Supabase Dashboard → Authentication → URL Configuration, set the Site URL to:
   `https://ravindrabhavya718-oss.github.io/online-menu-card/`
   Add these Redirect URLs:
   `https://ravindrabhavya718-oss.github.io/online-menu-card/loyalty`
   `http://localhost:5173/online-menu-card/loyalty`
5. In GitHub repository Settings → Secrets and variables → Actions → Variables, set `VITE_GOOGLE_OAUTH_ENABLED` to `true`, then rerun the Pages workflow. The login control also checks the configured Supabase project's live Auth settings and stays disabled with a clear message if Google is not actually enabled there.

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

For the customer stamp and revised loyalty-discount workflow, apply migrations with `supabase db push` and deploy the updated functions in the same release:
```bash
supabase functions deploy loyalty-manage
supabase functions deploy generate-invoice-pdf
```
The server requires a Google-linked session for loyalty use. A six-stamp reward applies a 50% discount to the next eligible invoice, is recorded against that invoice, and is redeemed only after its full balance is paid.

GST is disabled and unverified by default. Before enabling it, the owner must record the tax professional's verification reference and confirm the applicable positive rate, inclusive/exclusive menu pricing, single-component versus intra-state CGST/SGST treatment, and whether the loyalty discount reduces taxable value. Finalized financial and tax lines are immutable; test the complete invoice calculation against the restaurant's tax-professional-approved example before production.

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

Table QR links use the deployed site origin and the configured app base path. Regenerate or print table QR codes from the deployed Owner Dashboard so scans open the live site directly at that table's menu. The customer camera scanner requires HTTPS (or localhost during development) and browser camera permission; manual token entry remains available as a fallback.

## 6. Pre-Production Acceptance Checklist
- [ ] Confirm RK RESTAURANT – Since 1971 branding and owner-provided address, phone, logo, and tax details.
- [ ] Verify tax rate, inclusive/exclusive setting, registration ID, GST split, and loyalty-discount taxable-value treatment with your accountant.
- [ ] Test live Razorpay checkout & webhook signature verification in test mode before switching to live keys.
- [ ] With Google OAuth configured, link a test customer to an active table, fully pay its bill, confirm one cashier-awarded stamp, and verify the loyalty card refreshes and duplicate attempts do not add another stamp.
- [ ] Confirm the sixth valid stamp unlocks the owner-configured reward and that the stamp and cashier action appear in loyalty history and audit logs.

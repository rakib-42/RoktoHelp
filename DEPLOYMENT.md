# RoktoHelp — Free-Tier Production Deployment Guide

This guide walks through deploying **RoktoHelp** on a 100% free-tier production stack:

| Layer | Service | Free Tier Limits |
|---|---|---|
| **Frontend Hosting & Edge Functions** | **Cloudflare Pages** | Unlimited bandwidth, 500 builds/month, 100k Function reqs/day |
| **Database, Auth & Realtime** | **Supabase** | 500 MB PostgreSQL, 50,000 MAU, 200 concurrent Realtime connections |
| **Email Verification & Notifications** | **Resend** | 3,000 emails/month, 100 emails/day, custom domain DKIM/SPF |

---

## Security Rules (Non-Negotiable)
- **NEVER** put `SUPABASE_SERVICE_ROLE_KEY` or `RESEND_API_KEY` in `public/`, `env.js`, or any frontend file.
- Only `SUPABASE_URL` and `SUPABASE_ANON_KEY` (public client key) are injected into `public/js/env.js` at build time.
- All database access from the browser is governed by **PostgreSQL Row Level Security (RLS)** in `supabase/migrations/20261203000002_rls_policies.sql`.

---

## Step 1: Set Up Resend (Email Verification & Notifications)

1. Create a free account at [resend.com](https://resend.com).
2. Go to **Domains** -> **Add Domain** and enter your custom domain (e.g. `roktohelp.org` or `mail.roktohelp.org`).
3. Add the **DKIM**, **SPF**, and **DMARC** DNS records provided by Resend into your **Cloudflare DNS** dashboard (set Proxy status to **DNS only** / grey cloud for `TXT` and `MX` records).
4. Wait until Resend shows **Verified**.
5. Go to **API Keys** -> **Create API Key** (Full access or Sending access for your domain). Save the key (`re_xxxxxxxxx`) securely — this is your `RESEND_API_KEY`.

---

## Step 2: Set Up Supabase (PostgreSQL + Auth + Realtime)

1. Create a free project at [supabase.com](https://supabase.com).
2. In **Project Settings -> API**, copy:
   - **Project URL** (`SUPABASE_URL`)
   - **anon public key** (`SUPABASE_ANON_KEY`)
   - **service_role secret key** (`SUPABASE_SERVICE_ROLE_KEY` — keep strictly server-side!)

### 2A. Run Database Migrations & RLS Policies
Either use the Supabase CLI or the SQL Editor in the Supabase Dashboard:

**Option 1 — Supabase CLI (Recommended):**
```bash
npm install -g supabase
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

**Option 2 — Supabase Dashboard SQL Editor:**
Run the 4 migration files in exact order:
1. `supabase/migrations/20261203000001_initial_schema.sql`
2. `supabase/migrations/20261203000002_rls_policies.sql`
3. `supabase/migrations/20261203000003_functions_and_triggers.sql`
4. `supabase/migrations/20261203000004_seed_data.sql`

### 2B. Configure Resend SMTP in Supabase Auth
This makes Supabase Auth send **registration verification** and **password reset** emails through your Resend custom domain:
1. In Supabase Dashboard, go to **Authentication -> SMTP Settings** (or **Project Settings -> Auth -> SMTP**).
2. Enable **Custom SMTP** and enter:
   - **Sender email**: `noreply@yourdomain.com`
   - **Sender name**: `RoktoHelp`
   - **Host**: `smtp.resend.com`
   - **Port**: `465`
   - **Username**: `resend`
   - **Password**: `YOUR_RESEND_API_KEY`
3. Go to **Authentication -> URL Configuration**:
   - **Site URL**: `https://yourdomain.com`
   - **Redirect URLs**:
     - `https://yourdomain.com`
     - `https://yourdomain.com/?reset=1`
     - `https://*.pages.dev` (for preview deployments)
4. Go to **Authentication -> Providers -> Email**:
   - Ensure **Confirm email** is **Enabled**.

### 2C. Deploy the Supabase Email Edge Function (Optional / Recommended)
If you also want to invoke Resend directly from Supabase Edge Functions:
```bash
supabase secrets set RESEND_API_KEY=re_xxxxxxxxx EMAIL_FROM="RoktoHelp <noreply@yourdomain.com>" APP_URL="https://yourdomain.com"
supabase functions deploy send-email-notification
```

---

## Step 3: Deploy Frontend & Edge Functions to Cloudflare Pages

1. Push this repository to **GitHub** (or GitLab).
2. Log in to **Cloudflare Dashboard -> Workers & Pages -> Create -> Pages -> Connect to Git**.
3. Select your `RoktoHelp` repository and configure the build:
   - **Production branch**: `main`
   - **Build command**: `npm run build`
   - **Build output directory**: `public`
   *(Cloudflare Pages automatically detects and deploys `/functions` alongside `public`!)*

4. Go to **Settings -> Environment variables** (for **Production** and **Preview**) and add:
   - `SUPABASE_URL` = `https://your-project-ref.supabase.co`
   - `SUPABASE_ANON_KEY` = `your-supabase-anon-key`
   - `SUPABASE_SERVICE_ROLE_KEY` = `your-supabase-service-role-key` *(Encrypted / Secret — used ONLY by `functions/api/v1/notify-email.js`, never written to `env.js`)*
   - `RESEND_API_KEY` = `re_xxxxxxxxx` *(Encrypted / Secret)*
   - `EMAIL_FROM` = `RoktoHelp <noreply@yourdomain.com>`
   - `APP_URL` = `https://yourdomain.com`

5. Click **Save and Deploy**.

---

## Step 4: Connect Your Existing Custom Domain

1. In **Cloudflare Pages -> Custom domains**, click **Set up a custom domain**.
2. Enter your domain (e.g., `yourdomain.com` and optionally `www.yourdomain.com`).
3. If your domain's nameservers are already on Cloudflare:
   - Cloudflare automatically creates the `CNAME` record pointing to `<your-project>.pages.dev` with **Proxied** (orange cloud) enabled and issues a free **Universal SSL/TLS** certificate.
4. If your domain is registered elsewhere (Namecheap, GoDaddy, etc.):
   - Either transfer DNS to Cloudflare's free nameservers (recommended for automatic SSL & DDoS protection), OR add a `CNAME` record at your registrar pointing `@` / `www` to `<your-project>.pages.dev`.
5. In **Cloudflare SSL/TLS -> Overview**, set SSL mode to **Full (strict)**.
6. Verify your deployment:
   - Visit `https://yourdomain.com/api/v1/health` -> should return `{"ok":true,"supabaseConfigured":true,"emailConfigured":true,...}`.

---

## Step 5: Post-Deployment Verification Checklist

- [ ] Register a new account -> confirm verification email arrives from `noreply@yourdomain.com` via Resend.
- [ ] Click verification link -> confirm `public.users.is_verified_user` becomes `true` in Supabase.
- [ ] Test **Forgot Password?** -> confirm reset email arrives and updates password cleanly.
- [ ] Test **Donor-Requester Chat** -> confirm messages appear instantaneously via Supabase Realtime and unauthorized users are blocked by RLS.
- [ ] Confirm `view-source:https://yourdomain.com/js/env.js` only contains `SUPABASE_URL` and `SUPABASE_ANON_KEY`, with **zero** service-role or Resend keys.

# RoktoHelp — Eligibility-Aware Blood Donor Matching & Emergency Response System

An eligibility-aware blood donor coordination platform and emergency hospital map built with **Node.js + Express**, **SQLite (`node:sqlite`)**, **Leaflet + OpenStreetMap**, and a **bilingual (EN | বাংলা) mobile-first clinical-editorial UI**, based on [RoktoHelp_Complete_Project_Document.pdf](RoktoHelp_Complete_Project_Document.pdf).

> **Medical Disclaimer:** RoktoHelp coordinates eligible donors and hospital requests. It does **not** perform medical screening, blood typing, or cross-matching, which remain the responsibility of the hospital.

---

## Free-Tier Production Deployment (Cloudflare Pages + Supabase + Resend)

RoktoHelp is production-ready for 100% free-tier deployment:
- **Frontend & Edge Functions**: Cloudflare Pages (`public/`, `functions/api/v1/*`, `scripts/build-pages.js`, `public/_headers`, `public/_redirects`)
- **Database, Auth & Realtime**: Supabase PostgreSQL (`supabase/migrations/*` with Row Level Security on every sensitive table, Supabase Auth with email verification & password reset, and Supabase Realtime for authorized donor-requester chat & notifications)
- **Email Delivery**: Resend SMTP (for Supabase Auth verification/reset emails) + Resend HTTPS API (`supabase/functions/send-email-notification` & `functions/api/v1/notify-email.js` for blood request, donor response, and message notifications)

See the complete step-by-step deployment & custom domain guide in **[DEPLOYMENT.md](DEPLOYMENT.md)**.

---

## Work Log (Updated Per Milestone)

| Phase | Work Completed | Key Files |
|---|---|---|
| **1. Project & Security Bootstrap** | Initialized Express 4 server with `helmet` CSP, `cors`, `express-rate-limit`, `.env.example`, `.gitignore`, and `render.yaml` for free hosting. | `package.json`, `src/server.js`, `src/middleware/rateLimits.js`, `render.yaml` |
| **2. Secure Database & Crypto** | Implemented 19 relational tables (18 core PDF tables + `access_verifications`), AES-256-GCM PII encryption at rest, keyed HMAC lookup hashes, coordinate fuzzing (`~350–750m`), and masking utilities. | `src/db/schema.sql`, `src/db/index.js`, `src/utils/crypto.js`, `src/utils/geo.js` |
| **3. Bangladesh Seed Data** | Seeded 8 blood groups, 64 compatibility pairs, 70 Bangladesh areas, **50 verified hospitals** across Dhaka & major divisions, 17 realistic donors, configurable `system_settings`, and sample active requests. | `src/db/seed.js`, `src/config/roktohelp.js` |
| **4. Entry Gate & Auth** | Built mandatory **Location + Terms & Conditions Verification Gate** (`POST /api/v1/access/verify-location`), Email OTP verification (HMAC-hashed, 10m expiry, max 5 tries), JWT auth with `token_version` logout-all-devices, and GDPR-style account anonymization. | `src/services/accessService.js`, `src/services/authService.js`, `src/middleware/auth.js` |
| **5. Matching, Alerts & Escalation** | Built eligibility engine, spatial bounding-box + Haversine radius search, transparent rank scoring, AI response probability + smart batching, atomic slot-locking one-tap Accept/Decline, contact-reveal-after-accept, auto-escalation, two-sided confirmation, penalties/appeals, and admin audit logs. | `src/services/eligibilityService.js`, `src/services/matchingService.js`, `src/services/requestService.js`, `src/services/alertService.js`, `src/services/donationService.js`, `src/services/penaltyService.js`, `src/services/adminService.js`, `src/routes/api.js` |
| **6. Blood-Donation UI & Map** | Built clinical-editorial UI with dark "Night Duty" mode, live EKG heartbeat hero, live emergency ticker, interactive Leaflet hospital & fuzzed-donor radius map, compatibility visualizer, Bangla/English free-text smart parser, donor privacy hub, and admin governance view. | `public/index.html`, `public/css/styles.css`, `public/js/map.js`, `public/js/app.js`, `public/js/api.js`, `public/js/i18n.js`, `public/manifest.webmanifest` |
| **7. Collaboration & Tests** | Created `CHATGPT_HANDOFF.md` for seamless AI collaboration and automated integration/security tests in `tests/core.test.js` (5/5 passing). | `CHATGPT_HANDOFF.md`, `tests/core.test.js` |
| **8. Realtime, Chat & Security Audit** | Added SSE live broadcasting, AES-256-GCM encrypted donor-requester chat, direct-notify cooldowns, post-donation health advice, production env validation, and security cleanup (removed hardcoded API key). | `src/services/realtimeService.js`, `src/services/chatService.js`, `src/server.js`, `.env.example`, `.gitignore`, `public/js/map.js` |
| **9. Privacy Cleanup** | Removed mandatory NID collection from registration, database schema, frontend form, and all documentation. Registration now requires name, email, phone, and password only. | `src/services/authService.js`, `src/db/schema.sql`, `src/db/index.js`, `public/index.html`, `public/js/app.js`, `tests/core.test.js` |
| **10. Request UX, Live Broadcast & Secondary Pages Polish** | Replaced overlapping hospital inputs on Blood Request page with a unified searchable hospital combobox; made Date & Time cards touchable anywhere with quick preset chips and live schedule summary; upgraded Live Emergency Broadcast with animated ambulance/hospital icons and continuous marquee; added hero strips, SVG graphics, animations, and sky/amber/emerald/crimson accents across Request, Leaderboard, Donor Hub, Statistics, and Admin views. | `public/index.html`, `public/js/app.js`, `public/css/styles.css` |

---

## Privacy & Safety Architecture

- **Mandatory Entry Gate**: Every visitor must accept Terms & Conditions, Privacy Policy, and Medical Disclaimer AND verify their current GPS location (`navigator.geolocation` → `POST /api/v1/access/verify-location`) before accessing any feature.
- **Email & Phone Verification (No NID Collected)**: Registration requires a valid name, email address, phone number, and password. Email OTP is HMAC-hashed with a 10-minute expiry and a 5-attempt limit. No National ID (NID) or government document is ever collected or stored.
- **AES-256-GCM Encrypted PII & Chat**: User names, emails, phones, request contact phones, and all donor-requester chat messages are encrypted at rest using **AES-256-GCM** (`ENCRYPTION_KEY`). Lookup indexes (email hash, phone hash) and OTP / alert tokens use keyed HMAC-SHA256 (`TOKEN_HMAC_SECRET`).
- **Strict Search Anonymization & Girls' Privacy Shield**: Public search never returns donor names, emails, or exact home coordinates. Donor pins use area-fuzzed coordinates (~350–750 m offset). Female donors' phone numbers are never shown in public search — contact is only possible via the Notify & Accept flow.
- **Contact Reveal Gate**: A donor's name and phone number are decrypted and shown to the requester **only after** the donor explicitly accepts the alert, which also opens a private encrypted chat channel.
- **Full User Controls**: Donors can toggle Show Phone / Show Email, Hide from Search, set Quiet Hours, Log Out of All Devices (via `token_version` revocation), or permanently Delete & Anonymize Account (wipes all PII while preserving foreign-key audit history).
- **JWT Auth & Production Env Guard**: JWT tokens carry a `token_version` for instant revocation. When `NODE_ENV=production`, the server refuses to start unless `JWT_SECRET`, `TOKEN_HMAC_SECRET`, and a valid 64-hex `ENCRYPTION_KEY` are configured.
- **SQLite Database**: WAL-mode `node:sqlite` (`DatabaseSync`), foreign keys enforced, automatic schema creation + migrations, and automatic demo seeding. Database path configurable via `DB_PATH` (default `./data/roktohelp.db`).
- **Append-Only Audit Logs**: All admin and security actions (bans, penalty reviews, setting changes, login events) are logged with masked IPs (`x.x.x.x`).

---

## Running Locally

```powershell
# 1. Install dependencies (use npm.cmd on Windows PowerShell if scripts are blocked)
npm.cmd install

# 2. Start the server — auto-creates and seeds the SQLite DB on first run
npm.cmd start

# 3. Run automated security & integration tests (5/5 expected)
npm.cmd test
```

Open `http://localhost:3000` in your browser. Allow location access when the Safety & Location Gate appears.

> **No `.env` file needed for local or classroom demo.** Development mode provides built-in fallback keys and shows OTP codes on-screen so you can test registration without a real email server.

### Demo Accounts (Seeded Automatically)

| Role | Email | Password |
|---|---|---|
| Donor / Requester | `tanvir@roktohelp.demo` | `Demo@Rakto2026` |
| Super Admin | `admin@roktohelp.demo` | `Admin@Rakto2026` |

---

## Free Hosting & Custom Domain Deployment

The repository includes `render.yaml` and a `/api/v1/health` health-check endpoint. Deploy to **Render** (free tier), **Koyeb**, or **Railway** in minutes:

1. Push this repository to GitHub (`.env` and `data/*.db` are already git-ignored).
2. Create a **Web Service** on [Render](https://render.com) (or use the **Blueprint** button with `render.yaml`):
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
3. Set these **Environment Variables** in the hosting dashboard:

   | Variable | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `JWT_SECRET` | 64-character random hex string |
   | `TOKEN_HMAC_SECRET` | 64-character random hex string |
   | `ENCRYPTION_KEY` | 64-character random hex string |
   | `DB_PATH` | `/tmp/roktohelp.db` (or persistent disk mount path) |

   Generate all three secrets at once:
   ```powershell
   node -e "const c = require('crypto'); ['JWT_SECRET','TOKEN_HMAC_SECRET','ENCRYPTION_KEY'].forEach(k => console.log(k + '=' + c.randomBytes(32).toString('hex')));"
   ```

4. **Custom Domain + Free HTTPS**: In Render Dashboard → **Settings → Custom Domains**, add your domain. Point a `CNAME` (or Cloudflare `A` record) to the Render hostname. TLS is provisioned automatically.

> **Note on free-tier storage:** Render's free tier uses an ephemeral filesystem — `data/roktohelp.db` resets on restart. Attach a **Persistent Disk** or use a free external PostgreSQL database (Neon / Supabase) for durable production data.

---

## AI-Powered Automatic Accident Detection & Emergency Broadcasting (100% Free Tier)

RoktoHelp integrates automated Bangladesh accident news monitoring into the existing Emergency Broadcast System without any paid AI or server APIs:

- **Google News RSS (EN & বাংলা)** (`src/worker-news.js`, `src/services/newsAccidentService.js`): Fetches Bangladesh road/trauma/fire accident headlines every **15 minutes** via Cloudflare Cron Triggers (`*/15 * * * *`), with **10-minute** RSS caching and SHA-256 `article_url_hash` deduplication.
- **Cloudflare Workers AI (`env.AI`)**: Uses free-tier `@cf/meta/llama-3.1-8b-instruct` (overrideable via `WORKERS_AI_MODEL`) to classify medical emergencies, extract location, severity (`critical`/`urgent`/`moderate`), blood likelihood, and EN/বাংলা one-sentence summaries. Falls back gracefully to deterministic heuristics if free-tier neurons are exhausted.
- **Verified Hospital Matching**: Reuses the verified `hospitals` database to attach real hospital names, addresses, and help-desk / blood-bank numbers (never inventing fake phone numbers).
- **Admin Approval & Ticker Integration**: New AI detections are saved to `accident_incidents` as `draft` (`unverified`) and reviewed in **Admin → AI Accident Broadcast Queue** (`Approve`, `Verify & Approve`, `Reject`, or `Scan News Now (AI)`). Approved alerts appear in the existing **Emergency Ticker** and **Accident Alert Modal** alongside manual blood requests.

### Setup & Deployment (Cloudflare Workers + Supabase)

1. **Apply the Supabase migration** in Supabase SQL Editor (or `supabase db push`):
   - Run `supabase/migrations/20261205000014_accident_incidents.sql` to create `public.accident_incidents` with deduplication (`article_url_hash UNIQUE`) and RLS policies.
2. **Configure Cloudflare Worker secrets & bindings** (`wrangler.jsonc` already includes `"ai": { "binding": "AI" }` and `"triggers": { "crons": ["*/15 * * * *"] }`):
   ```powershell
   npx wrangler secret put SUPABASE_URL
   npx wrangler secret put SUPABASE_ANON_KEY
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
   npx wrangler secret put RESEND_API_KEY
   ```
   Optional non-secret variable in `wrangler.jsonc` / dashboard: `WORKERS_AI_MODEL` (defaults to `@cf/meta/llama-3.1-8b-instruct`).
3. **Deploy to Cloudflare Workers**:
   ```powershell
   node scripts/build-pages.js
   npx wrangler deploy
   ```

---

## Next Session Handoff Notes

- **Current State**: All `9/9` automated tests passing (`npm.cmd test`).
- **Completed in This Session**:
  - **Blood Request Page (`#view-request`)**: Removed the overlapping hospital text + select controls and replaced them with a single unified searchable **Hospital Combobox** (`#req-hospital-combobox`) supporting live search (EN/BN/Area), keyboard navigation, clear/toggle buttons, and automatic sync from Smart Auto-Fill and Find Blood jump.
  - **Date & Time Section**: Made the entire `.picker-field` cards touchable/clickable anywhere (via stretched indicator + `showPicker()` fallback), wired all quick preset chips (`Today`, `Tomorrow`, `ASAP`, `+1 hr`, `10:00 AM`, `04:00 PM`, `08:00 PM`), and styled a live `#req-datetime-summary` badge inside `.schedule-card`.
  - **Live Emergency Broadcast Ticker**: Added animated Ambulance SVG (with flashing beacon), Hospital 24/7 dispatch badge, blood-group dispatch pills, and smooth continuous marquee scrolling (pauses on hover/focus).
  - **Other Pages Polish (Find Blood & Map `#view-search` kept untouched)**: Added `.view-hero-strip` banners with floating SVG icons, refreshing sky/amber/emerald/crimson accent bars, and animated stats bars across `#view-request`, `#view-leaderboard`, `#view-donor`, `#view-stats`, and `#view-admin`.
- **Completed in This Session (AI Suite, BFS Search & News Accident Broadcast)** — `10/10` tests passing:
  - [x] Hospital `help_desk_phone` & `blood_bank_phone` schema, migrations, seed data & `/api/v1/hospitals` exposure.
  - [x] BFS-style `+1 km` expanding-radius donor search (`searchDonorsBfs` in `matchingService.js` + `/api/v1/donors/search` + UI badge).
  - [x] Bilingual Blood Care AI Chatbot (**RoktoBot AI**) via `POST /api/v1/ai/chat` & floating drawer (`public/index.html`, `app.js`, `styles.css`).
  - [x] Banglish/abbreviation & Landmark hospital resolver (`requestService.js`).
  - [x] Request spam/risk scorer + enhanced donor response predictor + `arrivalChecklist` on alert accept.
  - [x] Bangladesh News Portal accident scanner (`newsAccidentService.js` via Google News BD EN/BN RSS) + Emergency Broadcast `ACCIDENT` pills + `#accident-modal` with Hospital Help Desk, Blood Bank & `999` clickable numbers.
  - [x] Automated tests (`10/10` passing in `npm.cmd test`).
- **What Needs To Be Done / Left for Next Session**:
  1. **Real-World Browser / Mobile QA**: Visually test the unified Hospital Combobox, touch-anywhere Date/Time pickers, and animated Broadcast marquee on both desktop and mobile viewports (including Night Duty dark mode).
  2. **Donor Hub Date/Time Pickers**: Optionally wrap `#dp-last-donation`, `#dp-quiet-start`, and `#dp-quiet-end` in `#view-donor` with the same `.picker-field` touch-anywhere card styling for consistency.
  3. **Custom / Unlisted Hospital Fallback**: Decide if requesters should be allowed to submit a custom hospital name/area when a hospital is not in the 50+ seeded Bangladesh hospitals (currently requires selecting a verified hospital from the combobox).
  4. **Real Email / SMS Provider Integration**: Connect `NODEMAILER` / SMTP or SMS gateway credentials for production OTP & donor alert delivery (dev mode currently displays OTP previews on-screen).
  5. **Production Deployment**: Set `NODE_ENV=production` + `JWT_SECRET`, `TOKEN_HMAC_SECRET`, and `ENCRYPTION_KEY` (64 hex chars) and attach persistent storage or PostgreSQL if deploying to Render free tier.

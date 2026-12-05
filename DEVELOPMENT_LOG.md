# RoktoHelp Development Log

> This log tracks every feature, schema update, API endpoint, and UI change so any developer or future chat session can immediately understand the exact state of the project.

---

## 2026-12-01 (Session 2) — AI Suite, BFS Expanding Search & News Accident Broadcast

### Completed Implementation Checklist (2026-12-01 Session 2)
- [x] **1. Hospital Help Desk & Blood Bank Numbers** (`src/db/schema.sql`, `src/db/index.js`, `src/db/seed.js`, `src/routes/api.js`) — Added `help_desk_phone` & `blood_bank_phone` to `hospitals` table, safe migrations, seeded contacts, and exposed them on `/api/v1/hospitals`.
- [x] **2. BFS Expanding-Radius Donor Search** (`src/services/matchingService.js`, `src/routes/api.js`, `public/js/app.js`) — Added `searchDonorsBfs()` starting at requested radius (default `5 km`) and expanding `+1 km` per ring up to `50 km` when no donors are found, reporting `initialRadiusKm`, `radiusKm`, `bfsExpanded`, and `expansionSteps`.
- [x] **3. Blood-Related AI Chatbot (RoktoBot)** (`src/services/aiService.js`, `src/routes/api.js`, `public/index.html`, `public/js/app.js`, `public/css/styles.css`) — Added `POST /api/v1/ai/chat` + floating **RoktoBot AI** drawer answering all blood, compatibility, eligibility, medication, women's health, post-donation care, and platform questions in EN & বাংলা (supports optional `LLM_API_URL`/`LLM_API_KEY` with rich offline fallback).
- [x] **4. Enhanced Smart Parser & Landmark Resolver** (`src/services/requestService.js`) — Added Banglish/abbreviation rules (`DMCH`, `CMCH`, `RMCH`, `SOMCH`, `KMCH`, `NICVD`, `BIRDEM`, `CMH`, `Mitford`) & area-landmark hospital matching.
- [x] **5. Emergency Spam/Risk Scorer, Learned Predictor & Post-Accept Checklist** (`src/services/requestService.js`, `src/services/matchingService.js`, `src/services/alertService.js`) — Added URL/repeated-char/frequency risk flagging, donor experience/warning terms in `predictAcceptanceProbability()`, and `arrivalChecklist` returned on alert accept.
- [x] **6. Bangladesh News Portal Accident Scanner & Emergency Broadcast** (`src/services/newsAccidentService.js`, `src/routes/api.js`, `public/index.html`, `public/js/app.js`, `public/css/styles.css`) — Added Google News BD (EN & BN) RSS accident scanner (`GET /api/v1/news/accidents`), destination/regional trauma hospital matcher, live broadcast `ACCIDENT` pills, and `#accident-modal` with clickable `tel:` Help Desk, Blood Bank, and `999` numbers + one-click blood request creation.
- [x] **7. Automated Tests & Final Verification** (`tests/features.test.js`, `npm.cmd test`) — Verified `10/10` tests passing.

### Left for Next Session
- Connect real `LLM_API_URL` + `LLM_API_KEY` (e.g. Gemini/Groq/OpenAI) in `.env` if external generative LLM responses are desired alongside the offline knowledge base.
- Verify live RSS feed matching in a browser session with active internet and test `#accident-modal` & `#roktobot-widget` on mobile + Night Duty dark mode.
- Add dedicated UI rendering for `arrivalChecklist` inside the Donor Hub accepted-alert card (`#donor-alerts-list`) if desired.

---

## 2026-12-01 — Request Page UX, Live Broadcast & Secondary Views Polish

### 1. Unified Hospital Combobox (`public/index.html`, `public/js/app.js`, `public/css/styles.css`)
- Removed the overlapping `<input>` + `<select>` hospital controls on the Blood Request page (`#view-request`) and replaced them with a single searchable **Hospital Combobox** (`#req-hospital-combobox`) supporting live search across English name, Bangla name, and area/district, keyboard navigation, clear/toggle controls, and automatic sync from Smart Auto-Fill (`#parse-text-btn`) and Find Blood (`#jump-to-request-btn`).

### 2. Touch-Anywhere Date & Time Schedule Card (`public/index.html`, `public/js/app.js`, `public/css/styles.css`)
- Wrapped `#req-needed-date` and `#req-needed-time` in `.schedule-card` with `.picker-field` cards where tapping/clicking **anywhere** inside the card opens the native date/time picker (via stretched indicator + `showPicker()` fallback).
- Wired all quick preset chips (`Today`, `Tomorrow`, `ASAP`, `+1 hr`, `10:00 AM`, `04:00 PM`, `08:00 PM`) and live `#req-datetime-summary` badge updates.

### 3. Live Emergency Broadcast Upgrade (`public/index.html`, `public/js/app.js`, `public/css/styles.css`)
- Added an animated Ambulance SVG (driving motion + flashing beacon), a `24/7 HOSPITAL DISPATCH` hospital icon badge, blood-group dispatch pills, and smooth continuous marquee scrolling (pauses on hover/focus).

### 4. Secondary Pages UI Finishes (`public/index.html`, `public/css/styles.css`)
- Kept the main Find Blood & Map page (`#view-search`) untouched while adding `.view-hero-strip` banners with floating SVG icons, complementary sky/amber/emerald/crimson accent bars, and animated stats bars to `#view-request`, `#view-leaderboard`, `#view-donor`, `#view-stats`, and `#view-admin`.

### 5. Remaining / Next Session Tasks
- Visual & touch QA on mobile and Night Duty dark mode.
- Optional `.picker-field` wrapper upgrade for Donor Hub date/time inputs (`#dp-last-donation`, `#dp-quiet-start`, `#dp-quiet-end`).
- Decide on custom/unlisted hospital fallback for hospitals outside the 50+ seeded list.
- Production SMTP/SMS gateway integration and persistent DB configuration for hosting.

---

## 2026-11-26 — Major Feature & UI Polish Release

### 1. Database Schema & Safe Migrations (`src/db/schema.sql`, `src/db/index.js`)
- Added `nid_hash` (unique HMAC-SHA256), `nid_enc` (AES-256-GCM), `nid_masked`, `is_verified_user`, `show_phone`, `show_email`, and `warnings_count` to `users`.
- Added `untrust_reports` table (`reporter_id`, `donor_id`, `request_id`, `reason`, `created_at`) to track no-show / untrust reports.
- Added `runMigrations(db)` in `src/db/index.js` so existing SQLite databases (`data/roktohelp.db`) automatically receive new columns and indexes on startup without data loss.

### 2. All-Bangladesh Hospitals & Zila/Upazila/Area Hierarchy (`src/db/seed.js`)
- Expanded `AREAS_SEED` to cover all **8 Divisions**, major **Districts (Zilas)**, and **Upazilas / Areas** linked via `parent_id` for cascading selection.
- Expanded `HOSPITALS_SEED` to **50+ real hospitals** across Dhaka, Gazipur, Narayanganj, Tangail, Faridpur, Chattogram, Cumilla, Cox's Bazar, Noakhali, Sylhet, Moulvibazar, Rajshahi, Bogura, Pabna, Khulna, Jashore, Kushtia, Mymensingh, Jamalpur, Rangpur, Dinajpur, Barishal, and Patuakhali.
- Added `syncBangladeshGeoData(db)` so existing databases are automatically populated with new areas and hospitals.

### 3. Mandatory Registration Fields, Email OTP & Verification (`src/services/authService.js`, `src/utils/crypto.js`)
- Added `maskNid()` in `src/utils/crypto.js`.
- Made **Full Name**, **Email**, **Phone Number**, and **Bangladesh NID (10, 13, or 17 digits)** mandatory in `registerUser()`.
- NID is encrypted at rest (`nid_enc`), hashed (`nid_hash`) to prevent duplicate accounts, and masked (`nid_masked`) for profile display.
- Registration sends a 6-digit OTP to **Email** (`purpose: 'register'`). Verifying OTP sets `is_verified_user = 1`.
- Added `updateDonorSettings()` / `PATCH /api/v1/me/profile` so users can update their name, blood group, Zila/Upazila/Area (updating their fuzzed map coordinates), availability, quiet hours, `showPhone`, `showEmail`, and `hiddenFromSearch`.

### 4. Sign-In Required for Finding Blood, Girls' Privacy Shield & Direct Notify (`src/services/matchingService.js`, `src/services/alertService.js`, `src/routes/api.js`)
- `GET /api/v1/donors/search` now requires authentication (`requireAuth`).
- **Girls' Privacy Shield**: Female donors (`gender === 'female'`) never have their phone number or email exposed directly in public search results, even if `show_phone` is toggled on. Blood finders use the **Notify** button instead.
- Non-female donors who enable `show_phone` / `show_email` in Profile Settings have their `directPhone` / `directEmail` displayed to signed-in blood finders.
- Added `POST /api/v1/donors/:donorId/notify` (`notifySingleDonor`) which queues both **Email** and **SMS** notifications for the donor and increments `alerts_received`.

### 5. Leaderboard & Untrust 2-Warning Auto-Ban System (`src/services/adminService.js`, `src/services/penaltyService.js`, `src/services/donationService.js`)
- Added `GET /api/v1/leaderboard` (`getLeaderboard`) ranking top verified donors by `successful_donations` and `rank_score`.
- Added `POST /api/v1/donors/:donorId/untrust` (`untrustDonor`) to report donors who promised to donate and did not show up.
  - 1st warning: increments `warnings_count` to `1` and logs a `warning` penalty + notification.
  - 2nd warning (`warnings_count >= 2`): automatically sets `users.status = 'banned'`, hides donor from search, and logs a permanent `ban` penalty.
- Updated `confirmDonation(..., { noShow: true })` to also increment `warnings_count` and trigger the 2-warning auto-ban.

### 6. Ironclad Terms & Conditions (`src/services/accessService.js`)
- Updated `getTermsDocument()` (version `2026.2`) with clear, bilingual (**EN / বাংলা**) Terms & Conditions covering:
  - Coordination-only role (not a hospital/blood bank).
  - Zero-liability & assumption of risk (mandatory hospital cross-matching & pathogen screening).
  - No guarantee of donor arrival.
  - 2-warning auto-ban policy.
  - Encrypted NID verification & Girls' Privacy Shield.

### 7. Prototype-Inspired UI, Working Map, Animations & Bilingual EN/বাংলা (`public/index.html`, `public/css/styles.css`, `public/js/map.js`, `public/js/i18n.js`, `public/js/app.js`)
- Switched Leaflet assets in `public/index.html` to `/lib/leaflet/leaflet.css` and `/lib/leaflet/leaflet.js` (served locally by Express to satisfy Helmet CSP).
- Fixed `public/js/map.js` initialization and added `focusArea(lat, lng, label)` to mark user-selected Zila/Upazila/Area and hospitals on the map.
- Redesigned the Hero section after `prototype example/Screenshot 2026-11-26 011346.png` with an emerald geometric banner, 3-column layout (Need Blood live requests card, animated floating blood drop + beating heart + EKG centerpiece, Want to Donate eligibility card).
- Added **Hospital Name Search** (with `<datalist>` autocomplete), **Zila → Upazila/Area** cascading selectors, **Leaderboard** view (top-3 podium + ranked list), **My Profile & Hub** with privacy toggles, **Terms & Conditions** modal, and complete **EN | বাংলা** translations.

### 8. Automated Tests (`tests/core.test.js`)
- Updated and expanded `tests/core.test.js` to verify:
  - Mandatory Entry Gate & 45+ Bangladesh hospitals.
  - `401` on unauthenticated `/donors/search`.
  - Mandatory NID/Email/Phone registration & Email OTP verification.
  - `showPhone` toggle vs. Girls' Privacy Shield.
  - Direct `POST /donors/:id/notify` (Email + SMS).
  - `GET /leaderboard`.
  - `POST /donors/:id/untrust` 2-warning auto-ban & login block.

### 9. Map Tile Layers, CSP & Geolocation Fallback (`src/server.js`, `public/js/map.js`, `public/index.html`, `public/js/app.js`)
- Expanded Helmet `imgSrc` CSP in `src/server.js` to allow Google Maps tiles (`mt0..mt3.google.com`), CartoDB, and OpenStreetMap.
- Added Google Maps Streets, OpenStreetMap, and Google Satellite layer switcher in `public/js/map.js` with automatic tile-error fallback to OpenStreetMap, plus `invalidateSize()` timers and window resize listener.
- Added a fallback Bangladesh Zila selector in the Entry Gate if browser GPS permission is blocked/unavailable.


## Session 2026-12-04 — RoktoHelp Production Deployment, Security Hardening & Bug Fixes

### 1. Rebrand & Free-Tier Cloud Architecture
- Renamed all code, config, docs, and migration references from `RaktoLink` / `RoktoLink` / `raktolink` to **RoktoHelp** (`src/config/roktohelp.js`, `public/`, `functions/`, `supabase/`, `tests/`, `README.md`, `DEPLOYMENT.md`).
- Configured **Cloudflare Workers with Static Assets** (`wrangler.jsonc`, `src/worker.js`) + **Supabase** (PostgreSQL, Auth, Realtime, RLS) + **Resend** (custom SMTP & `/api/v1/notify-email`).
- Added `public/js/supabase-api.js` to route `/api/v1/*` requests to Supabase Auth, PostgreSQL (RLS), and RPC functions (`get_public_stats`, `get_leaderboard_safe`, `search_donors_safe`) when running on Cloudflare.

### 2. Security & Bot Mitigation (`src/worker.js`, `tests/worker.test.js`)
- **Exploit & Scanner Blocking**: Immediately blocks `/.env`, `/.git`, `/wp-*`, `/xmlrpc.php`, `/phpmyadmin`, `/cgi-bin`, `/vendor/phpunit`, `/actuator`, and `.php/.asp/.sql/.bak/.tar/.gz/.zip` probes with `403 Forbidden` before touching assets.
- **User-Agent & Origin Guards**: Rejects empty User-Agents and known scanner UAs (`sqlmap`, `nikto`, `nmap`, `masscan`, `nuclei`, `zgrab`, etc.) on `/api/*`; enforces same-origin check on `POST /api/v1/notify-email`.
- **Per-IP Rate Limiting**: Limits `/api/*` to 60 req/min, `/api/v1/access/*` to 15 req/min, and `/api/v1/notify-email` to 10 req/min per `CF-Connecting-IP` (`429 Too Many Requests` + `Retry-After: 60`).
- **Secret Isolation**: `/js/env.js` only exposes `SUPABASE_URL` (normalized, `/rest/v1/` stripped) and `SUPABASE_ANON_KEY`; `SUPABASE_SERVICE_ROLE_KEY` and `RESEND_API_KEY` remain strictly server-side.

### 3. Bugs Fixed
- **Entry Gate `Cannot read properties of undefined (reading 'lat')`**: Added direct Worker JSON handlers for `/api/v1/access/*`, rejected non-JSON responses in `public/js/api.js`, and added coordinate fallbacks in `public/js/app.js`.
- **Map Hospitals & Home Compatibility Grid Missing**: Updated `bootstrapApp()` in `public/js/app.js` to render `renderCompatibilityGuide('O-')` immediately, use `Promise.allSettled` with `/data/hospitals.json` fallback so failed/slow stats or areas never block map hospital markers, and skip legacy `/api/v1/stream` SSE reconnects in Supabase mode.
- **RoktoBot Chatbot**: Implemented cloud-mode `/ai/chat` in `public/js/supabase-api.js` supporting blood compatibility queries, donor eligibility rules, Supabase hospital lookup, and emergency guidance.
- **Supabase Schema Column Mismatches**: Fixed `public/js/supabase-api.js` to use exact schema columns (`auth_uid`, `phone`, `show_phone`, `show_email`, `donors.user_id`, `lat_fuzzed`, `lng_fuzzed`).

### 4. Auth, Privacy & UI Upgrades (`public/index.html`, `public/css/styles.css`, `public/js/app.js`)
- Removed all demo accounts and demo credentials from the Sign In modal; made **Email** mandatory.
- Phone is now **public by default** on registration with an opt-in **"Hide my contact info (automatically unhides when I agree to donate)"** checkbox (`#reg-hide-contact`), and clicking **Verify** on phone (`#reg-phone-verify-btn`) displays `"SMS server is under work, use email for now."`.
- Upgraded **Leaderboard** with Trophy SVG icons, gold/blue/orange podium styling, and a lifted #1 Champion card (`translateY(-18px)`).
- Reorganized **My Profile & Donor Hub** into structured cards (`Identity & Location`, `Availability & Quiet Hours`, `Contact Visibility & Privacy`).

### 5. Verification
- `node scripts/build-pages.js`: passed cleanly.
- `node --test tests/*.test.js`: **15/15** tests passing (`core.test.js`, `features.test.js`, `worker.test.js`).

---

## Session 2026-12-05 — Auth Signup Sync, Verification Button Guard & Map Radius Circle

### 1. Supabase Auth User Sync Fix (`supabase/migrations/20261205000005_fix_auth_user_sync.sql`, `supabase/migrations/20261203000003_functions_and_triggers.sql`)
- Hardened `public.handle_auth_user_sync()` to safely handle duplicate `phone`/`email` conflicts, empty metadata, and optional `donors` seeding, with an outer `EXCEPTION WHEN OTHERS` guard so `auth.users` inserts/updates do not fail with `"Database error saving new user"`.
- **Action required on live Supabase DB**: Run `supabase/migrations/20261205000005_fix_auth_user_sync.sql` in the Supabase SQL Editor (or push migrations) so the hosted database has the updated trigger.

### 2. Registration Submit & Email Verification Guard (`public/index.html`, `public/js/app.js`, `public/js/supabase-client.js`, `public/css/styles.css`)
- Added `#reg-submit-btn` on the Create Account & Send Email Verification button, `regSubmitting` in-flight submit guard, `await ensureRegAreas()` to guarantee Bibhag/Zela/Area `<select>` options are populated before submission, and `.btn:disabled` CSS (`opacity: 0.55`, `cursor: not-allowed`, `pointer-events: none`) to prevent double-clicks while sending verification.
- Added `emailRedirectTo: window.location.origin` to `RaktoSupabase.signUp()` in `public/js/supabase-client.js`.

### 3. Red Map Radius Circle (`public/js/map.js`)
- Extracted `renderRadiusCircle()` (exposed as `window.RaktoMap.setRadiusCircle`) and wired it into `renderHospitals()`, `focusArea()`, and `renderSearchResults()`.
- The red `#F04452` radius circle now renders immediately on initial map load, updates live when dragging the `#search-radius` slider, and updates when selecting a hospital, area/upazila, or GPS center (even before signing in).

### 4. Responsive Top Navigation Bar for PC, Android & iOS (`public/css/styles.css`)
- Added `min-width: 0`, `env(safe-area-inset-left/right)` padding, and `overflow-x: auto` (with hidden scrollbar) on `.nav-links` so navigation tabs never push `.topbar-tools` (`EN | বাংলা`, Profile chip, Sign In button) off-screen on mid-size PC/laptop/tablet viewports.
- Added compact responsive rules at `<= 1280px`, `<= 760px`, `<= 640px`, and `<= 380px` with truncated `.topbar-profile-name` (`text-overflow: ellipsis`) so all controls fit cleanly on Android, iOS, and desktop without clipping.

### 5. Duplicate Email Detection & Extra-Mail Prevention (`supabase/migrations/20261205000006_check_email_exists.sql`, `public/js/supabase-client.js`, `public/index.html`, `public/js/app.js`, `public/css/styles.css`)
- Added `public.check_email_exists(p_email)` RPC (`SECURITY DEFINER`) to detect existing emails across `auth.users` and `public.users`.
- Removed the `sb.auth.resend()` fallback on existing `identities: []` in `RaktoSupabase.signUp()` so duplicate registration attempts never send extra verification emails.
- Added `#reg-email-exists-warn` banner with a **"Switch to Sign In"** button (`#reg-switch-signin-btn`), blur/submit checks against `checkEmailExists()` + `knownExistingEmails`, and automatic `#reg-submit-btn` disabling until the email is changed.

### 6. Verification
- `node scripts/build-pages.js`: passed cleanly.
- `node --test tests/*.test.js`: **15/15** tests passing (`core.test.js`, `features.test.js`, `worker.test.js`).

### 7. UI, Localization, Schema & Eligibility Fixes (Issues 1–17)
- **Entry Gate BN Translations** (`public/index.html`, `public/js/i18n.js`): Added `data-i18n` keys for all 3 safety policy cards, brand tag, terms summary, and guest button in both EN and বাংলা.
- **Ticker ECG Readability** (`public/css/styles.css`): Lowered `.ticker-ecg-layer` opacity to `0.16` and elevated `.ticker-inner` (`z-index: 2`) so the ECG line never obscures broadcast text or badges.
- **GPS Verified Pill & Stats** (`public/js/app.js`): Replaced redundant `"✓ GPS Verified: Verified Area"` with `"✓ GPS Verified"` or `"✓ GPS: <Area>"`, and ensured `#stat-hospitals` reflects `Math.max(stats.verifiedHospitals, state.hospitals.length)`.
- **Search UI & Donor Card Checkbox** (`public/css/styles.css`, `public/js/app.js`, `public/js/supabase-api.js`): Reset checkbox borders/padding on `.toggle-chip input`, aligned `.search-grid-enhanced` at top (`align-items: start`), and fixed `undefined found` badge by returning `count` in `supabase-api.js` and falling back to `donors.length` in `app.js`.
- **Blood Request Schema & Calendar/Tracking** (`public/js/supabase-api.js`, `public/js/app.js`, `public/index.html`, `public/css/styles.css`):
  - Fixed `/requests` POST, `/requests/mine`, and `/requests/calendar` to use exact Supabase columns (`requester_id`, `urgency`, `needed_by`, `note`, `contact_name`, `contact_phone`, `request_fingerprint`) instead of non-existent `is_scheduled`/`requester_user_id`/`needed_by_date`.
  - Fixed `loadBookingCalendar()` to always render the month label and grid even on empty/error responses, and replaced calendar nav arrows with explicit left/right SVG chevrons.
  - Added `"No active requests to track yet"` placeholder in `#tracking-request-select`.
  - Dimmed date/time pickers and disabled time input in `ASAP (No date)` mode while hiding the redundant ASAP summary pill; clicking a dimmed picker switches out of ASAP mode.
  - Shortened `#req-hospital-text` display to `hosp.name` with `text-overflow: ellipsis` so long hospital names don't clip mid-word.
- **Profile Save UUID Fix, DD/MM/YYYY & 90-Day Eligibility** (`public/js/supabase-api.js`, `public/js/app.js`, `public/index.html`):
  - Auto-synced missing `public.users` + `public.requesters` rows in `getCurrentAppUser()` so `user.id` is always a numeric `BIGINT` (fixing `invalid input syntax for type bigint` UUID errors on profile save and request publish).
  - Added `lang="en-GB"` + live `DD/MM/YYYY` helper text (`#dp-last-donation-bd`) and enforced the 90-day recovery rule client- and server-side (`Resting (X/90d)` + `unavailable` availability lock during recovery).
  - Added clean empty-state cards for `#donor-alerts-list` and `#donor-notifications-list` with `.catch()` resilience.
- **Signed-In Session, Profile Hub & Home Donor Panel Fix** (`public/js/supabase-api.js`, `public/js/app.js`):
  - Always syncs Supabase Auth session token in `refreshCurrentUser()` instead of relying on stale `localStorage` tokens.
  - Populates a default `donor` object in `getCurrentAppUser()` and updates `loadDonorHub()` / `updateAuthUi()` so signed-in users never see the `"Sign in to Access Your Profile & Donor Hub"` prompt or `"Register as a Donor"` pitch on the home page.

### 8. Navbar Overflow, Clipping & Mobile Layout Fix (`public/css/styles.css`, `public/js/app.js`)
- Fixed `.nav-btn` shrinking below label width (`flex-shrink: 0`, `flex-shrink: 0` on `.nav-btn svg`, `flex: 0 1 auto; overflow-x: auto` on `.nav-links`, and `max-width: 1520px` on `.topbar-inner`) so **Leaderboard**, **My Profile & Hub**, **Admin**, profile chip, and **Sign Out** never overlap or clip on desktop (`1280px`–`1920px+`, EN & বাংলা).
- Adjusted responsive breakpoints (`<= 1480px`, `<= 1320px`, hamburger drawer at `<= 1260px`) and tightened mobile header controls at `<= 440px` and `<= 380px` with `overflow-x: clip` on `.topbar` so `375px` mobile viewports have zero horizontal overflow.
- Synced `#nav-admin-drawer-btn` visibility in `updateAuthUi()`.
- Verified in headless Chrome across `1920px`, `1400px`, `1366px`, `1280px`, `1220px`, `1024px`, `768px`, and `375px` (light & dark modes, EN & বাংলা) and `node --test tests/*.test.js` (`15/15` passing).

### 9. AI-Powered Automatic Accident Detection & Emergency Broadcasting (`src/worker-news.js`, `src/worker.js`, `wrangler.jsonc`, `supabase/migrations/20261205000014_accident_incidents.sql`, `src/db/schema.sql`, `src/services/newsAccidentService.js`, `src/routes/api.js`, `public/js/supabase-api.js`, `public/js/app.js`, `public/css/styles.css`, `README.md`)
- **Cloudflare Workers AI & Cron Trigger**: Configured `"ai": { "binding": "AI" }` and `"triggers": { "crons": ["*/15 * * * *"] }` in `wrangler.jsonc` and exported `scheduled()` in `src/worker.js` to run `runAccidentDetectionPipeline()`.
- **RSS Collection, 10-Min Cache & Deduplication**: Fetches Bangladesh Google News RSS (EN & বাংলা), caches RSS responses for 10 minutes, rejects opinion/non-emergency/old (`>48h`) items, hashes URLs with SHA-256 (`article_url_hash`), and skips already-stored articles before calling Workers AI (`@cf/meta/llama-3.1-8b-instruct` with graceful heuristic fallback).
- **Verified Hospital Matching & Database Schema**: Created `supabase/migrations/20261205000014_accident_incidents.sql` (with RLS policies) and matching `accident_incidents` table in `src/db/schema.sql`, storing location, severity, blood likelihood, EN/বাংলা summaries, matched hospital info (never inventing fake phones), AI confidence, `verification_status`, and `broadcast_status`.
- **Admin Approval & Existing Ticker/Modal Integration**: Added `GET /api/v1/news/accidents` (`?includeDrafts=true` for admins), `POST /api/v1/news/accidents/scan`, and `POST /api/v1/news/accidents/:id/review` across Worker, Express, and `supabase-api.js`. Upgraded existing Emergency Ticker pills, `#accident-modal`, and `#view-admin` with AI-Detected/Unverified vs Verified badges, EN/বাংলা summaries, and Approve / Verify & Approve / Reject controls while keeping manual broadcasting intact.
- **Tests & Docs**: Added Worker AI/fallback/auth-guard tests in `tests/worker.test.js` and deduplication/admin-review tests in `tests/features.test.js` (`17/17` passing), and updated `README.md` with setup, secrets, migration, and deployment instructions.

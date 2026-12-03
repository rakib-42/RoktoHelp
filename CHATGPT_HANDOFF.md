# RaktoLink — Complete Project Brief & Collaboration Guide for ChatGPT

Use this file to bring **ChatGPT** (or any collaborating developer/AI) up to speed instantly so you, ChatGPT, and Antigravity can build and refine **RaktoLink** together without breaking security or privacy rules.

---

## 1. What RaktoLink Is

**RaktoLink** is an **eligibility-aware blood donor matching and emergency hospital coordination web app** (based on `RaktoLink_Complete_Project_Document.pdf`).

It solves emergency blood coordination in Bangladesh by:
1. Requiring every visitor to pass a **Current Location + Terms & Conditions Verification Gate** before entering.
2. Plotting **all verified hospitals on an interactive map** so requesters/guests can search eligible compatible donors around any hospital (1–50 km radius) or dropped map pin.
3. Ranking donors by confirmed donations, response rate, reliability, distance, and verification level.
4. Keeping **all sensitive user data hidden and encrypted** until a donor explicitly accepts an alert.

---

## 2. Tech Stack & Folder Structure

- **Runtime & Backend**: Node.js (`v24+`) + Express (`/api/v1/...`), serving `public/` as a unified full-stack app (ideal for free hosting).
- **Database**: Built-in `node:sqlite` (`data/raktolink.db`) with 19 normalized relational tables (`src/db/schema.sql`) and automatic seed data (`src/db/seed.js`).
- **Frontend**: Vanilla HTML/CSS/JS + **Leaflet + OpenStreetMap** (`public/js/map.js`), bilingual **EN | বাংলা** (`public/js/i18n.js`), mobile-first bottom nav + PWA manifest.
- **Security**: `helmet` (CSP headers), `express-rate-limit`, `bcryptjs` password hashing, `jsonwebtoken`, **AES-256-GCM** encryption at rest (`src/utils/crypto.js`), keyed HMAC-SHA256 hashes for lookup & OTP/alert tokens.

```text
src/
├── server.js                  # Express app, Helmet CSP, static hosting, 60s escalation/penalty scheduler
├── config/raktolink.js        # Configurable rest intervals, weights, blood compatibility map
├── db/
│   ├── index.js               # SQLite connection, WAL mode, atomic withTransaction()
│   ├── schema.sql             # 19 tables (PDF Part 4 + access_verifications)
│   └── seed.js                # 8 blood groups, 64 pairs, 70 BD areas, 50 verified hospitals, 17 donors
├── middleware/
│   ├── auth.js                # JWT + token_version check, role guard, requireAccessVerified gate
│   └── rateLimits.js          # Rate limiters for API, auth, OTP, request creation
├── routes/api.js              # All /api/v1 endpoints
├── services/                  # Business logic (access, auth, eligibility, matching, request, alert, donation, penalty, admin)
└── utils/                     # AES-256-GCM encryption, masking, Haversine distance, coordinate fuzzing
public/
├── index.html                 # Entry gate modal, hero, map search, request/tracking, donor hub, stats, admin
├── css/styles.css             # Clinical-editorial crimson theme + Night Duty dark mode
└── js/                        # i18n.js, api.js, map.js, app.js
```

---

## 3. Non-Negotiable Security & Privacy Rules (Tell ChatGPT Never to Break These!)

1. **Mandatory Entry Gate (`requireAccessVerified`)**:
   - All main API routes require `X-Access-Token` issued ONLY after `POST /api/v1/access/verify-location` receives `acceptedTerms: true` and valid GPS `lat`/`lng`.
2. **Zero PII in Search or Public Endpoints**:
   - `GET /api/v1/donors/search` must **NEVER** return `name`, `email`, `phone`, `date_of_birth`, or exact home coordinates. Only return `Donor #<id+1000>`, blood group, area name, fuzzed `lat_fuzzed`/`lng_fuzzed`, distance, and rank score.
3. **Encryption at Rest**:
   - `users.name_enc`, `email_enc`, `phone_enc`, and `blood_requests.contact_phone_enc` MUST always go through `encryptField()` / `decryptField()`.
   - Lookup columns (`email_hash`, `phone_hash`) and `otp_codes.code_hash` / `request_alerts.token_hash` MUST only store HMAC hashes.
4. **Contact Reveal Only After Acceptance**:
   - Donor name and phone are decrypted and shown to the requester **ONLY** when `request_alerts.status === 'accepted'` AND `req.user.id === blood_requests.requester_id`.
5. **No NID Collection & Right to Delete**:
   - National ID (NID) is not collected. Support `DELETE /api/v1/me` anonymization (`status = 'deleted'`, wiping PII while preserving foreign-key audit history).

---

## 4. Key API Endpoints (`/api/v1`)

- `GET /health` — Hosting health check
- `GET /access/terms` — Terms, Privacy Commitments, Medical Disclaimer
- `POST /access/verify-location` — `{ lat, lng, acceptedTerms, termsVersion }` -> returns `accessToken`
- `GET /hospitals` — All verified hospitals (`id, name, name_bn, address, lat, lng, area_name`)
- `GET /donors/search` — `?hospitalId=...&lat=...&lng=...&radiusKm=10&bloodGroup=O-&includeCompatible=true&eligibleOnly=true`
- `POST /auth/register`, `POST /auth/otp/send`, `POST /auth/otp/verify`, `POST /auth/login`, `POST /auth/logout-all`
- `GET /me`, `PATCH /me/donor`, `DELETE /me`
- `POST /requests/parse-text` — Bangla/English free-text request parser
- `GET /requests/open`, `GET /requests/mine`, `POST /requests`, `GET /requests/:id/tracking`, `POST /requests/:id/:action`
- `GET /alerts/token/:token`, `POST /alerts/token/:token/respond` — Signed one-tap Accept/Decline
- `GET /donor/alerts`, `POST /donor/alerts/:alertId/respond`, `GET /donor/history`, `POST /donor/penalties/:id/appeal`
- `POST /donations/:id/confirm` — Two-sided confirmation (`side: 'donor' | 'requester'`, optional `noShow: true`)
- `POST /reports`, `GET /stats`, `GET /admin/overview`, `POST /admin/reports/:id/review`, `PUT /admin/settings/:key`

---

## 5. Prompt Template to Copy-Paste into ChatGPT

> "We are building **RaktoLink**, an eligibility-aware blood donor matching and emergency hospital web app in Node.js + Express (`node:sqlite`, Leaflet + OpenStreetMap, vanilla HTML/CSS/JS).
> Here are our strict rules:
> 1) Visitors must verify GPS location + accept Terms & Medical Disclaimer via `/api/v1/access/verify-location` before accessing the site.
> 2) PII (`email`, `phone`, `name`, `contact_phone`) is AES-256-GCM encrypted in SQLite and NEVER returned in search results; coordinates are fuzzed (`~350–750m`).
> 3) Donor contact details are revealed ONLY after the donor taps Accept on a specific request.
> 4) UI uses our custom Clinical-Editorial Crimson & Warm Ivory blood-donation theme (`styles.css`) with Night Duty dark mode and Bangla/English (`i18n.js`).
> I want to improve/add: [DESCRIBE YOUR NEXT FEATURE HERE]. Keep existing API contracts and security rules intact."

---

## 6. Free Hosting + Custom Domain Checklist

1. **Free Node.js Hosts**: Render (`render.yaml` included), Koyeb, or Railway.
2. **Environment Variables**: Set `NODE_ENV=production`, `JWT_SECRET`, `ENCRYPTION_KEY` (64 hex chars), `TOKEN_HMAC_SECRET`.
3. **Important Production Note for Free Hosting**: Render's free tier uses an ephemeral filesystem (`/tmp/raktolink.db` resets on server restart). For permanent production data on free tier, either attach a persistent disk or connect a free PostgreSQL database (Neon / Supabase) by adapting `src/db/index.js`.
4. **Free Domain + HTTPS**: Connect a custom domain (or free DuckDNS / Cloudflare DNS subdomain) in your host's Custom Domain settings with a `CNAME` record; TLS/HTTPS is provisioned automatically.

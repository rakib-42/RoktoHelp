import { onRequestGet as healthGet } from '../functions/api/v1/health.js';
import { onRequestPost as notifyEmailPost } from '../functions/api/v1/notify-email.js';
import {
  queryAccidentIncidents,
  reviewAccidentIncidentInSupabase,
  runAccidentDetectionPipeline,
  verifySupabaseAdmin,
} from './worker-news.js';

const RATE_BUCKETS = new Map();
const BLOCKED_PATH_RE =
  /(\/\.(env|git|svn|hg|DS_Store|htaccess|htpasswd)|\/wp-(admin|login|content|includes)|\/xmlrpc\.php|\/phpmyadmin|\/cgi-bin|\/vendor\/phpunit|\/actuator|\.(php|asp|aspx|jsp|sql|bak|tar|gz|zip)$)/i;
const BAD_BOT_UA_RE = /(sqlmap|nikto|nmap|masscan|nuclei|zgrab|dirbuster|gobuster|wpscan|acunetix|nessus)/i;

function normalizeSupabaseUrl(url) {
  return String(url || '')
    .trim()
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
}

function buildNormalizedEnv(env) {
  return {
    ...env,
    SUPABASE_URL: normalizeSupabaseUrl(env.SUPABASE_URL),
    SUPABASE_ANON_KEY: String(env.SUPABASE_ANON_KEY || '').trim(),
    SUPABASE_SERVICE_ROLE_KEY: String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
  };
}

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function checkRateLimit(ip, key, maxHits, windowMs) {
  const now = Date.now();
  const bucketKey = `${key}:${ip}`;
  const entry = RATE_BUCKETS.get(bucketKey);
  if (!entry || now > entry.resetAt) {
    RATE_BUCKETS.set(bucketKey, { count: 1, resetAt: now + windowMs });
    if (RATE_BUCKETS.size > 5000) {
      for (const [k, v] of RATE_BUCKETS) {
        if (now > v.resetAt) RATE_BUCKETS.delete(k);
      }
    }
    return true;
  }
  if (entry.count >= maxHits) return false;
  entry.count += 1;
  return true;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const ua = request.headers.get('user-agent') || '';
    const clientIp = request.headers.get('cf-connecting-ip') || 'unknown';

    if (BLOCKED_PATH_RE.test(url.pathname) || BAD_BOT_UA_RE.test(ua)) {
      return new Response('Forbidden', { status: 403 });
    }

    const normalizedEnv = buildNormalizedEnv(env);

    if (url.pathname.startsWith('/api/')) {
      if (!ua.trim()) {
        return jsonResponse({ error: 'Missing User-Agent' }, 403);
      }
      if (!checkRateLimit(clientIp, 'api', 60, 60_000)) {
        return jsonResponse({ error: 'Too many requests. Please slow down.' }, 429, {
          'Retry-After': '60',
        });
      }
    }

    if (url.pathname === '/api/v1/health' && request.method === 'GET') {
      return healthGet({ request, env: normalizedEnv, ctx });
    }

    if (url.pathname === '/api/v1/notify-email' && request.method === 'POST') {
      const origin = request.headers.get('origin');
      if (origin && origin !== url.origin) {
        return jsonResponse({ error: 'Cross-origin request denied' }, 403);
      }
      if (!checkRateLimit(clientIp, 'notify', 10, 60_000)) {
        return jsonResponse({ error: 'Email rate limit exceeded' }, 429, { 'Retry-After': '60' });
      }
      return notifyEmailPost({ request, env: normalizedEnv, ctx });
    }

    if (url.pathname === '/api/v1/access/terms' && request.method === 'GET') {
      return jsonResponse({ version: '1.0', title: 'RoktoHelp Terms & Medical Disclaimer' });
    }

    if (url.pathname === '/api/v1/access/status' && request.method === 'GET') {
      return jsonResponse({ verified: false });
    }

    if (url.pathname === '/api/v1/access/guest' && request.method === 'POST') {
      if (!checkRateLimit(clientIp, 'access', 15, 60_000)) {
        return jsonResponse({ error: 'Too many attempts' }, 429, { 'Retry-After': '60' });
      }
      return jsonResponse({
        accessToken: `guest_${crypto.randomUUID()}`,
        mode: 'guest',
        fuzzedCenter: { lat: 23.8103, lng: 90.4125 },
        verifiedArea: { name: 'Guest Mode' },
      });
    }

    if (url.pathname === '/api/v1/access/verify-location' && request.method === 'POST') {
      if (!checkRateLimit(clientIp, 'access', 15, 60_000)) {
        return jsonResponse({ error: 'Too many attempts' }, 429, { 'Retry-After': '60' });
      }
      const body = await request.json().catch(() => ({}));
      const lat = Number.isFinite(Number(body.lat)) ? Number(body.lat) : 23.8103;
      const lng = Number.isFinite(Number(body.lng)) ? Number(body.lng) : 90.4125;
      return jsonResponse({
        accessToken: `loc_${crypto.randomUUID()}`,
        mode: 'verified',
        fuzzedCenter: { lat, lng },
        verifiedArea: { name: 'Verified Area' },
      });
    }

    if (url.pathname === '/api/v1/news/accidents' && request.method === 'GET') {
      const includeDrafts = url.searchParams.get('includeDrafts') === 'true';
      if (includeDrafts) {
        const admin = await verifySupabaseAdmin(request, normalizedEnv);
        if (!admin?.ok) {
          return jsonResponse(
            { error: 'Admin access required', code: admin?.reason || 'ADMIN_VERIFICATION_FAILED' },
            403
          );
        }
        const incidents =
          (await queryAccidentIncidents(normalizedEnv, {
            includeDrafts: true,
            authHeader: admin.authHeader,
          })) || [];
        return jsonResponse({
          source: 'supabase_admin',
          scannedAt: new Date().toISOString(),
          count: incidents.length,
          alerts: incidents,
        });
      }

      const approved = await queryAccidentIncidents(normalizedEnv, { includeDrafts: false });
      const alerts = Array.isArray(approved) ? approved : [];
      return jsonResponse({
        source: alerts.length ? 'supabase_approved' : 'standby',
        scannedAt: new Date().toISOString(),
        count: alerts.length,
        alerts,
      });
    }

    if (url.pathname === '/api/v1/news/accidents/scan' && request.method === 'POST') {
      const admin = await verifySupabaseAdmin(request, normalizedEnv);
      if (!admin?.ok) {
        return jsonResponse(
          { error: 'Admin access required', code: admin?.reason || 'ADMIN_VERIFICATION_FAILED' },
          403
        );
      }
      const result = await runAccidentDetectionPipeline(normalizedEnv, {
        forceRefresh: url.searchParams.get('refresh') === 'true',
        authHeader: admin.authHeader,
      });
      return jsonResponse(result);
    }

    const reviewMatch = url.pathname.match(/^\/api\/v1\/news\/accidents\/([^/]+)\/review$/);
    if (reviewMatch && request.method === 'POST') {
      const admin = await verifySupabaseAdmin(request, normalizedEnv);
      if (!admin?.ok) {
        return jsonResponse(
          { error: 'Admin access required', code: admin?.reason || 'ADMIN_VERIFICATION_FAILED' },
          403
        );
      }
      const body = await request.json().catch(() => ({}));
      const res = await reviewAccidentIncidentInSupabase(normalizedEnv, {
        id: reviewMatch[1],
        decision: body.decision,
        adminUserId: admin.userId,
        authHeader: admin.authHeader,
      });
      if (res.error) return jsonResponse({ error: res.error }, res.status);
      return jsonResponse({ incident: res.incident });
    }

    if (url.pathname.startsWith('/api/')) {
      return jsonResponse({ error: `API route not found: ${url.pathname}` }, 404);
    }

    if (url.pathname === '/js/env.js' && request.method === 'GET') {
      const supabaseUrl = normalizedEnv.SUPABASE_URL;
      const supabaseAnonKey = String(normalizedEnv.SUPABASE_ANON_KEY || '').trim();
      if (supabaseUrl && supabaseAnonKey) {
        const body =
          `// Served by RoktoHelp Worker (public keys only)\n` +
          `window.__ROKTOHELP_ENV__ = {\n` +
          `  SUPABASE_URL: ${JSON.stringify(supabaseUrl)},\n` +
          `  SUPABASE_ANON_KEY: ${JSON.stringify(supabaseAnonKey)},\n` +
          `};\n`;
        return new Response(body, {
          status: 200,
          headers: {
            'Content-Type': 'application/javascript; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
    }

    return env.ASSETS.fetch(request);
  },

  async scheduled(_event, env, ctx) {
    const normalizedEnv = buildNormalizedEnv(env);
    ctx.waitUntil(
      runAccidentDetectionPipeline(normalizedEnv).catch((err) => {
        console.error('[Cron] Scheduled accident scan failed:', err?.message || err);
      })
    );
  },
};

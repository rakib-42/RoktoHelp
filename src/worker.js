import { onRequestGet as healthGet } from '../functions/api/v1/health.js';
import { onRequestPost as notifyEmailPost } from '../functions/api/v1/notify-email.js';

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
  };
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const normalizedEnv = buildNormalizedEnv(env);

    if (url.pathname === '/api/v1/health' && request.method === 'GET') {
      return healthGet({ request, env: normalizedEnv, ctx });
    }

    if (url.pathname === '/api/v1/notify-email' && request.method === 'POST') {
      return notifyEmailPost({ request, env: normalizedEnv, ctx });
    }

    if (url.pathname === '/api/v1/access/terms' && request.method === 'GET') {
      return jsonResponse({ version: '1.0', title: 'RoktoHelp Terms & Medical Disclaimer' });
    }

    if (url.pathname === '/api/v1/access/status' && request.method === 'GET') {
      return jsonResponse({ verified: false });
    }

    if (url.pathname === '/api/v1/access/guest' && request.method === 'POST') {
      return jsonResponse({
        accessToken: `guest_${crypto.randomUUID()}`,
        mode: 'guest',
        fuzzedCenter: { lat: 23.8103, lng: 90.4125 },
        verifiedArea: { name: 'Guest Mode' },
      });
    }

    if (url.pathname === '/api/v1/access/verify-location' && request.method === 'POST') {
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
          },
        });
      }
    }

    return env.ASSETS.fetch(request);
  },
};

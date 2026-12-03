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

    if (url.pathname === '/js/env.js' && request.method === 'GET') {
      const supabaseUrl = normalizedEnv.SUPABASE_URL;
      const supabaseAnonKey = String(normalizedEnv.SUPABASE_ANON_KEY || '').trim();
      if (supabaseUrl && supabaseAnonKey) {
        const body =
          `// Served by RoktoLink Worker (public keys only)\n` +
          `window.__ROKTOLINK_ENV__ = {\n` +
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

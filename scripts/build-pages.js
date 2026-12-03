/**
 * Cloudflare Pages Build Script for RoktoLink
 * 1. Copies Leaflet static assets from node_modules into public/lib/leaflet
 * 2. Generates public/js/env.js with ONLY public Supabase client config
 *    (NEVER writes SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, or other secrets)
 */
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const leafletSrc = path.join(rootDir, 'node_modules', 'leaflet', 'dist');
const leafletDest = path.join(rootDir, 'public', 'lib', 'leaflet');

if (fs.existsSync(leafletSrc)) {
  fs.mkdirSync(leafletDest, { recursive: true });
  fs.cpSync(leafletSrc, leafletDest, { recursive: true });
  console.log('[build-pages] Copied Leaflet assets to public/lib/leaflet');
} else {
  console.warn('[build-pages] Warning: node_modules/leaflet/dist not found');
}

const rawSupabaseUrl = (process.env.SUPABASE_URL || '').trim();
const supabaseUrl = rawSupabaseUrl.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || '').trim();

const envContent = `// Generated at build time by scripts/build-pages.js (public keys only)
window.__ROKTOLINK_ENV__ = {
  SUPABASE_URL: ${JSON.stringify(supabaseUrl)},
  SUPABASE_ANON_KEY: ${JSON.stringify(supabaseAnonKey)},
};
`;

const envOutPath = path.join(rootDir, 'public', 'js', 'env.js');
fs.writeFileSync(envOutPath, envContent, 'utf8');
console.log(
  `[build-pages] Generated public/js/env.js (Supabase configured: ${Boolean(supabaseUrl && supabaseAnonKey)})`
);

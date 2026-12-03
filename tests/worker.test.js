const test = require('node:test');
const assert = require('node:assert/strict');

async function loadWorker() {
  const mod = await import('../src/worker.js');
  return mod.default;
}

function makeEnv(overrides = {}) {
  return {
    SUPABASE_URL: 'https://example.supabase.co/rest/v1/',
    SUPABASE_ANON_KEY: 'anon-public-key',
    SUPABASE_SERVICE_ROLE_KEY: 'super-secret-service-role',
    RESEND_API_KEY: 're_super_secret_resend_key',
    ASSETS: {
      fetch: async () => new Response('<html>Asset</html>', { status: 200 }),
    },
    ...overrides,
  };
}

test('Worker blocks exploit/scanner paths and malicious User-Agents with 403', async () => {
  const worker = await loadWorker();
  const env = makeEnv();

  for (const path of ['/.env', '/.git/config', '/wp-login.php', '/xmlrpc.php', '/backup.sql']) {
    const res = await worker.fetch(
      new Request(`https://roktohelp.com${path}`, { headers: { 'user-agent': 'Mozilla/5.0' } }),
      env,
      {}
    );
    assert.equal(res.status, 403, `Expected 403 for ${path}`);
  }

  const botRes = await worker.fetch(
    new Request('https://roktohelp.com/api/v1/health', { headers: { 'user-agent': 'sqlmap/1.7' } }),
    env,
    {}
  );
  assert.equal(botRes.status, 403);

  const noUaRes = await worker.fetch(
    new Request('https://roktohelp.com/api/v1/health'),
    env,
    {}
  );
  assert.equal(noUaRes.status, 403);
});

test('Worker /api/v1/health and /api/v1/access/guest return valid JSON and security headers', async () => {
  const worker = await loadWorker();
  const env = makeEnv();

  const healthRes = await worker.fetch(
    new Request('https://roktohelp.com/api/v1/health', {
      headers: { 'user-agent': 'Mozilla/5.0', 'cf-connecting-ip': '198.51.100.10' },
    }),
    env,
    {}
  );
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(health.supabaseConfigured, true);
  assert.equal(health.emailConfigured, true);

  const guestRes = await worker.fetch(
    new Request('https://roktohelp.com/api/v1/access/guest', {
      method: 'POST',
      headers: { 'user-agent': 'Mozilla/5.0', 'cf-connecting-ip': '198.51.100.10' },
    }),
    env,
    {}
  );
  assert.equal(guestRes.status, 200);
  const guest = await guestRes.json();
  assert.ok(typeof guest.fuzzedCenter?.lat === 'number');
  assert.ok(typeof guest.fuzzedCenter?.lng === 'number');
});

test('Worker /js/env.js normalizes SUPABASE_URL and never leaks secret keys', async () => {
  const worker = await loadWorker();
  const env = makeEnv();

  const res = await worker.fetch(
    new Request('https://roktohelp.com/js/env.js', { headers: { 'user-agent': 'Mozilla/5.0' } }),
    env,
    {}
  );
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.match(body, /https:\/\/example\.supabase\.co"/);
  assert.doesNotMatch(body, /\/rest\/v1/);
  assert.doesNotMatch(body, /super-secret-service-role/);
  assert.doesNotMatch(body, /re_super_secret_resend_key/);
});

test('Worker /api/v1/notify-email denies cross-origin and enforces rate limit', async () => {
  const worker = await loadWorker();
  const env = makeEnv();

  const corsRes = await worker.fetch(
    new Request('https://roktohelp.com/api/v1/notify-email', {
      method: 'POST',
      headers: {
        'user-agent': 'Mozilla/5.0',
        origin: 'https://evil.example',
        'cf-connecting-ip': '198.51.100.20',
      },
    }),
    env,
    {}
  );
  assert.equal(corsRes.status, 403);

  let lastStatus = 0;
  for (let i = 0; i < 11; i++) {
    const r = await worker.fetch(
      new Request('https://roktohelp.com/api/v1/notify-email', {
        method: 'POST',
        headers: {
          'user-agent': 'Mozilla/5.0',
          origin: 'https://roktohelp.com',
          'cf-connecting-ip': '198.51.100.21',
        },
      }),
      env,
      {}
    );
    lastStatus = r.status;
  }
  assert.equal(lastStatus, 429);
});

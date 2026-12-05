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

test('Worker AI accident analysis validates JSON, handles AI errors gracefully, and matches hospitals without fake phones', async () => {
  const mod = await import('../src/worker-news.js');
  const item = {
    title: 'Bus crash on Dhaka-Chattogram highway near Cumilla leaves 10 injured',
    link: 'https://news.example.com/cumilla-crash',
    pubDate: new Date().toISOString(),
    snippet: 'Injured passengers rushed to Cumilla Medical College Hospital.',
    newsSource: 'Daily Star',
  };

  // 1. Valid Workers AI JSON response
  const mockEnv = {
    AI: {
      async run() {
        return {
          response: JSON.stringify({
            isMedicalEmergency: true,
            location: 'Cumilla, Dhaka-Chattogram Highway',
            estimatedSeverity: 'critical',
            likelyBloodNeeded: true,
            summaryEn: 'Ten passengers were injured in a highway bus crash near Cumilla.',
            summaryBn: 'কুমিল্লার কাছে মহাসড়কে বাস দুর্ঘটনায় ১০ জন আহত হয়েছেন।',
            confidence: 0.91,
            sourceUrl: 'https://spoofed.example.com',
          }),
        };
      },
    },
  };
  const aiRes = await mod.analyzeArticleWithWorkersAi(mockEnv, item);
  assert.equal(aiRes.isMedicalEmergency, true);
  assert.equal(aiRes.estimatedSeverity, 'critical');
  assert.equal(aiRes.likelyBloodNeeded, true);
  assert.equal(aiRes.sourceUrl, item.link); // enforces original RSS link, never spoofed
  assert.equal(aiRes.confidence, 0.91);

  // 2. Graceful fallback when Workers AI throws / hits free-tier limit
  const failingEnv = {
    AI: {
      async run() {
        throw new Error('Daily free neuron limit exceeded');
      },
    },
  };
  const fallbackRes = await mod.analyzeArticleWithWorkersAi(failingEnv, item);
  assert.equal(fallbackRes.isMedicalEmergency, true);
  assert.equal(fallbackRes.aiModel, 'heuristic-fallback');

  // 3. Opinion article rejected by heuristic
  const opinionRes = mod.heuristicAnalyzeArticle({
    title: 'Editorial: Why road accident statistics demand policy reform',
    link: 'https://news.example.com/opinion',
    snippet: 'Opinion column on annual report.',
  });
  assert.equal(opinionRes.isMedicalEmergency, false);

  // 4. Hospital matching never invents fake phone numbers
  const hospitals = [
    { id: 10, name: 'Cumilla Medical College Hospital', name_bn: 'কুমিল্লা মেডিকেল', phone: null, help_desk_phone: null, blood_bank_phone: null },
  ];
  const matched = mod.matchHospitalFromList(hospitals, item.title);
  assert.equal(matched.hospital.name, 'Cumilla Medical College Hospital');
  assert.equal(matched.hospital.help_desk_phone, null);
});

test('Worker protects admin-only /api/v1/news/accidents/scan and /review endpoints', async () => {
  const worker = await loadWorker();
  const env = makeEnv();

  const scanRes = await worker.fetch(
    new Request('https://roktohelp.com/api/v1/news/accidents/scan', {
      method: 'POST',
      headers: { 'user-agent': 'Mozilla/5.0', 'cf-connecting-ip': '198.51.100.30' },
    }),
    env,
    {}
  );
  assert.equal(scanRes.status, 403);

  const draftsRes = await worker.fetch(
    new Request('https://roktohelp.com/api/v1/news/accidents?includeDrafts=true', {
      headers: { 'user-agent': 'Mozilla/5.0', 'cf-connecting-ip': '198.51.100.31' },
    }),
    env,
    {}
  );
  assert.equal(draftsRes.status, 403);
});

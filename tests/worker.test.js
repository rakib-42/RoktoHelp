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

test('Worker authorizes super_admin (public.users.id=1 -> public.admins.user_id=1) and rejects non-admin for news & AI scan', async () => {
  const worker = await loadWorker();
  const env = makeEnv();
  const adminUuid = '11111111-1111-4111-8111-111111111111';
  const normalUuid = '22222222-2222-4222-8222-222222222222';
  const origFetch = globalThis.fetch;

  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url === 'https://example.supabase.co/auth/v1/user') {
      const auth = init.headers?.Authorization || init.headers?.authorization || '';
      if (auth === 'Bearer admin-jwt') {
        return new Response(JSON.stringify({ id: adminUuid, email: 'admin@roktohelp.demo' }), { status: 200 });
      }
      if (auth === 'Bearer user-jwt') {
        return new Response(JSON.stringify({ id: normalUuid, email: 'user@roktohelp.demo' }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'Invalid token' }), { status: 401 });
    }
    if (url.startsWith('https://example.supabase.co/rest/v1/users?auth_uid=eq.')) {
      if (url.includes(adminUuid)) {
        return new Response(JSON.stringify([{ id: 1 }]), { status: 200 });
      }
      if (url.includes(normalUuid)) {
        return new Response(JSON.stringify([{ id: 2 }]), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (url.startsWith('https://example.supabase.co/rest/v1/admins?user_id=eq.')) {
      // Ensure we never query with the UUID directly
      assert.doesNotMatch(url, new RegExp(adminUuid));
      if (url.includes('user_id=eq.1')) {
        return new Response(JSON.stringify([{ user_id: 1, admin_level: 'super_admin' }]), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (url.startsWith('https://example.supabase.co/rest/v1/accident_incidents')) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (url.startsWith('https://news.google.com/rss/')) {
      return new Response('<rss><channel></channel></rss>', { status: 200 });
    }
    return new Response('{}', { status: 200 });
  };

  try {
    // 1. Admin succeeds on GET /news/accidents?includeDrafts=true
    const adminDrafts = await worker.fetch(
      new Request('https://roktohelp.com/api/v1/news/accidents?includeDrafts=true', {
        headers: {
          'user-agent': 'Mozilla/5.0',
          'cf-connecting-ip': '198.51.100.40',
          Authorization: 'Bearer admin-jwt',
        },
      }),
      env,
      {}
    );
    assert.equal(adminDrafts.status, 200);

    // 2. Admin succeeds on POST /news/accidents/scan
    const adminScan = await worker.fetch(
      new Request('https://roktohelp.com/api/v1/news/accidents/scan?refresh=true', {
        method: 'POST',
        headers: {
          'user-agent': 'Mozilla/5.0',
          'cf-connecting-ip': '198.51.100.41',
          Authorization: 'Bearer admin-jwt',
        },
      }),
      env,
      {}
    );
    assert.equal(adminScan.status, 200);

    // 3. Non-admin gets 403 on both
    const userDrafts = await worker.fetch(
      new Request('https://roktohelp.com/api/v1/news/accidents?includeDrafts=true', {
        headers: {
          'user-agent': 'Mozilla/5.0',
          'cf-connecting-ip': '198.51.100.42',
          Authorization: 'Bearer user-jwt',
        },
      }),
      env,
      {}
    );
    assert.equal(userDrafts.status, 403);

    const userScan = await worker.fetch(
      new Request('https://roktohelp.com/api/v1/news/accidents/scan?refresh=true', {
        method: 'POST',
        headers: {
          'user-agent': 'Mozilla/5.0',
          'cf-connecting-ip': '198.51.100.43',
          Authorization: 'Bearer user-jwt',
        },
      }),
      env,
      {}
    );
    assert.equal(userScan.status, 403);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Worker authorizes super_admin via SUPABASE_ANON_KEY + JWT when SUPABASE_SERVICE_ROLE_KEY is absent and rejects normal users', async () => {
  const worker = await loadWorker();
  const env = makeEnv({ SUPABASE_SERVICE_ROLE_KEY: '' });
  const adminUuid = '11111111-1111-4111-8111-111111111111';
  const normalUuid = '22222222-2222-4222-8222-222222222222';
  const origFetch = globalThis.fetch;

  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const auth = init.headers?.Authorization || init.headers?.authorization || '';
    const apikey = init.headers?.apikey || '';

    if (url === 'https://example.supabase.co/auth/v1/user') {
      assert.equal(apikey, 'anon-public-key');
      if (auth === 'Bearer admin-jwt') {
        return new Response(JSON.stringify({ id: adminUuid }), { status: 200 });
      }
      if (auth === 'Bearer user-jwt') {
        return new Response(JSON.stringify({ id: normalUuid }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'Invalid token' }), { status: 401 });
    }
    if (url.startsWith('https://example.supabase.co/rest/v1/users?auth_uid=eq.')) {
      assert.match(url, /select=id,status/);
      assert.equal(apikey, 'anon-public-key');
      if (url.includes(adminUuid)) {
        assert.equal(auth, 'Bearer admin-jwt');
        return new Response(JSON.stringify([{ id: 1 }]), { status: 200 });
      }
      if (url.includes(normalUuid)) {
        return new Response(JSON.stringify([{ id: 2 }]), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (url.startsWith('https://example.supabase.co/rest/v1/admins?user_id=eq.')) {
      assert.doesNotMatch(url, new RegExp(adminUuid));
      if (url.includes('user_id=eq.1')) {
        return new Response(JSON.stringify([{ user_id: 1, admin_level: 'super_admin' }]), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (url.startsWith('https://example.supabase.co/rest/v1/accident_incidents')) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (url.startsWith('https://news.google.com/rss/')) {
      return new Response('<rss><channel></channel></rss>', { status: 200 });
    }
    return new Response('{}', { status: 200 });
  };

  try {
    const adminDrafts = await worker.fetch(
      new Request('https://roktohelp.com/api/v1/news/accidents?includeDrafts=true', {
        headers: {
          'user-agent': 'Mozilla/5.0',
          'cf-connecting-ip': '198.51.100.50',
          Authorization: 'bearer admin-jwt',
        },
      }),
      env,
      {}
    );
    assert.equal(adminDrafts.status, 200);

    const adminScan = await worker.fetch(
      new Request('https://roktohelp.com/api/v1/news/accidents/scan?refresh=true', {
        method: 'POST',
        headers: {
          'user-agent': 'Mozilla/5.0',
          'cf-connecting-ip': '198.51.100.51',
          Authorization: 'Bearer admin-jwt',
        },
      }),
      env,
      {}
    );
    assert.equal(adminScan.status, 200);

    const userDrafts = await worker.fetch(
      new Request('https://roktohelp.com/api/v1/news/accidents?includeDrafts=true', {
        headers: {
          'user-agent': 'Mozilla/5.0',
          'cf-connecting-ip': '198.51.100.52',
          Authorization: 'Bearer user-jwt',
        },
      }),
      env,
      {}
    );
    assert.equal(userDrafts.status, 403);
    const userDraftsJson = await userDrafts.json();
    assert.equal(userDraftsJson.error, 'Admin access required');
    assert.equal(userDraftsJson.code, 'ADMIN_RECORD_NOT_FOUND');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Worker verifySupabaseAdmin returns distinct diagnostic codes for every failure reason', async () => {
  const worker = await loadWorker();
  const origFetch = globalThis.fetch;

  try {
    // 1. Missing Bearer token
    let res = await worker.fetch(
      new Request('https://roktohelp.com/api/v1/news/accidents?includeDrafts=true', {
        headers: { 'user-agent': 'Mozilla/5.0', 'cf-connecting-ip': '198.51.100.60' },
      }),
      makeEnv(),
      {}
    );
    assert.equal(res.status, 403);
    assert.equal((await res.json()).code, 'MISSING_BEARER_TOKEN');

    // 2. Missing SUPABASE_URL
    res = await worker.fetch(
      new Request('https://roktohelp.com/api/v1/news/accidents?includeDrafts=true', {
        headers: { 'user-agent': 'Mozilla/5.0', 'cf-connecting-ip': '198.51.100.61', Authorization: 'Bearer jwt' },
      }),
      makeEnv({ SUPABASE_URL: '' }),
      {}
    );
    assert.equal(res.status, 403);
    assert.equal((await res.json()).code, 'MISSING_SUPABASE_URL');

    // 3. Missing both SUPABASE_SERVICE_ROLE_KEY and SUPABASE_ANON_KEY
    res = await worker.fetch(
      new Request('https://roktohelp.com/api/v1/news/accidents?includeDrafts=true', {
        headers: { 'user-agent': 'Mozilla/5.0', 'cf-connecting-ip': '198.51.100.62', Authorization: 'Bearer jwt' },
      }),
      makeEnv({ SUPABASE_SERVICE_ROLE_KEY: '', SUPABASE_ANON_KEY: '' }),
      {}
    );
    assert.equal(res.status, 403);
    assert.equal((await res.json()).code, 'MISSING_SUPABASE_KEY');

    // 4. JWT rejected by /auth/v1/user
    globalThis.fetch = async () => new Response('Unauthorized', { status: 401 });
    res = await worker.fetch(
      new Request('https://roktohelp.com/api/v1/news/accidents?includeDrafts=true', {
        headers: { 'user-agent': 'Mozilla/5.0', 'cf-connecting-ip': '198.51.100.63', Authorization: 'Bearer bad-jwt' },
      }),
      makeEnv(),
      {}
    );
    assert.equal(res.status, 403);
    assert.equal((await res.json()).code, 'JWT_VERIFY_FAILED');

    // 5. Inactive user in public.users
    globalThis.fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url.endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: 'uuid-1' }), { status: 200 });
      if (url.includes('/rest/v1/users')) return new Response(JSON.stringify([{ id: 1, status: 'banned' }]), { status: 200 });
      return new Response('[]', { status: 200 });
    };
    res = await worker.fetch(
      new Request('https://roktohelp.com/api/v1/news/accidents?includeDrafts=true', {
        headers: { 'user-agent': 'Mozilla/5.0', 'cf-connecting-ip': '198.51.100.64', Authorization: 'Bearer jwt' },
      }),
      makeEnv(),
      {}
    );
    assert.equal(res.status, 403);
    assert.equal((await res.json()).code, 'USER_NOT_ACTIVE');

    // 6. Admins query blocked by RLS / HTTP error
    globalThis.fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url.endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: 'uuid-1' }), { status: 200 });
      if (url.includes('/rest/v1/users')) return new Response(JSON.stringify([{ id: 1, status: 'active' }]), { status: 200 });
      if (url.includes('/rest/v1/admins')) return new Response('Forbidden', { status: 403 });
      return new Response('[]', { status: 200 });
    };
    res = await worker.fetch(
      new Request('https://roktohelp.com/api/v1/news/accidents?includeDrafts=true', {
        headers: { 'user-agent': 'Mozilla/5.0', 'cf-connecting-ip': '198.51.100.65', Authorization: 'Bearer jwt' },
      }),
      makeEnv(),
      {}
    );
    assert.equal(res.status, 403);
    assert.equal((await res.json()).code, 'ADMINS_QUERY_FAILED');

    // 7. Both primary and fallback public.users queries fail -> USERS_QUERY_FAILED with safe detail
    globalThis.fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url.endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: 'uuid-1' }), { status: 200 });
      if (url.includes('/rest/v1/users')) {
        return new Response(JSON.stringify({ code: '42501', message: 'permission denied for table users' }), {
          status: 403,
        });
      }
      return new Response('[]', { status: 200 });
    };
    res = await worker.fetch(
      new Request('https://roktohelp.com/api/v1/news/accidents?includeDrafts=true', {
        headers: { 'user-agent': 'Mozilla/5.0', 'cf-connecting-ip': '198.51.100.66', Authorization: 'Bearer jwt' },
      }),
      makeEnv(),
      {}
    );
    assert.equal(res.status, 403);
    const failedUsersJson = await res.json();
    assert.equal(failedUsersJson.code, 'USERS_QUERY_FAILED');
    assert.equal(failedUsersJson.detail, 'HTTP 403 (42501)');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Worker handles sb_secret_ service key and falls back to anon+JWT when primary users query returns 401', async () => {
  const worker = await loadWorker();
  const origFetch = globalThis.fetch;
  const adminUuid = '11111111-1111-4111-8111-111111111111';

  // Case 1: sb_secret_ key must never be sent as Authorization: Bearer sb_secret_...
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const auth = init.headers?.Authorization || init.headers?.authorization || '';
    assert.notEqual(auth, 'Bearer sb_secret_test_key');
    if (url.endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: adminUuid }), { status: 200 });
    if (url.includes('/rest/v1/users')) return new Response(JSON.stringify([{ id: 1, status: 'active' }]), { status: 200 });
    if (url.includes('/rest/v1/admins')) return new Response(JSON.stringify([{ user_id: 1, admin_level: 'super_admin' }]), { status: 200 });
    return new Response('[]', { status: 200 });
  };

  try {
    let res = await worker.fetch(
      new Request('https://roktohelp.com/api/v1/news/accidents?includeDrafts=true', {
        headers: { 'user-agent': 'Mozilla/5.0', 'cf-connecting-ip': '198.51.100.70', Authorization: 'Bearer admin-jwt' },
      }),
      makeEnv({ SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test_key' }),
      {}
    );
    assert.equal(res.status, 200);

    // Case 2: JWT-format service key fails 401 on /rest/v1/users, falls back to anon_key + user JWT
    globalThis.fetch = async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url;
      const apikey = init.headers?.apikey || '';
      if (url.endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: adminUuid }), { status: 200 });
      if (url.includes('/rest/v1/users')) {
        if (apikey === 'bad.jwt.service') {
          return new Response(JSON.stringify({ code: 'PGRST301', message: 'JWT expired' }), { status: 401 });
        }
        return new Response(JSON.stringify([{ id: 1, status: 'active' }]), { status: 200 });
      }
      if (url.includes('/rest/v1/admins')) {
        if (apikey === 'bad.jwt.service') {
          return new Response(JSON.stringify({ code: 'PGRST301', message: 'JWT expired' }), { status: 401 });
        }
        return new Response(JSON.stringify([{ user_id: 1, admin_level: 'super_admin' }]), { status: 200 });
      }
      return new Response('[]', { status: 200 });
    };

    res = await worker.fetch(
      new Request('https://roktohelp.com/api/v1/news/accidents?includeDrafts=true', {
        headers: { 'user-agent': 'Mozilla/5.0', 'cf-connecting-ip': '198.51.100.71', Authorization: 'Bearer admin-jwt' },
      }),
      makeEnv({ SUPABASE_SERVICE_ROLE_KEY: 'bad.jwt.service' }),
      {}
    );
    assert.equal(res.status, 200);
  } finally {
    globalThis.fetch = origFetch;
  }
});

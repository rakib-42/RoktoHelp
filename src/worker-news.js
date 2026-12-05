// Cloudflare Worker AI-Powered Automatic Accident Detection & Hospital Matching

const RSS_FEEDS = [
  {
    lang: 'en',
    url: 'https://news.google.com/rss/search?q=road+accident+hospital+Bangladesh+when:2d&hl=en-BD&gl=BD&ceid=BD:en',
  },
  {
    lang: 'bn',
    url: 'https://news.google.com/rss/search?q=%E0%A6%B8%E0%A6%A1%E0%A6%BC%E0%A6%95+%E0%A6%A6%E0%A7%81%E0%A6%B0%E0%A7%8D%E0%A6%98%E0%A6%9F%E0%A6%A8%E0%A6%BE+%E0%A6%B9%E0%A6%BE%E0%A6%B8%E0%A6%AA%E0%A6%BE%E0%A6%A4%E0%A6%BE%E0%A6%B2+when:2d&hl=bn&gl=BD&ceid=BD:bn',
  },
];

const ACCIDENT_KEYWORDS =
  /accident|crash|collision|injured|trauma|fire|burn|collapse|highway|bus|truck|train|launch|দুর্ঘটনা|আহত|নিহত|সংঘর্ষ|অগ্নিদগ্ধ|দগ্ধ|হাসপাতাল|মেডিকেল|ট্রমা/i;
const OPINION_OR_NON_EMERGENCY_RE =
  /\b(opinion|editorial|column|analysis|anniversary|memorial|seminar|statistics|report says|annual report)\b|মতামত|সম্পাদকীয়|কলাম|বর্ষপূর্তি|সেমিনার/i;

const RSS_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_ARTICLE_AGE_MS = 48 * 60 * 60 * 1000;
const DEFAULT_AI_MODEL = '@cf/meta/llama-3.1-8b-instruct';

let memRssCache = { items: null, cachedAt: 0 };

export function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseRssItems(xml) {
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = itemRegex.exec(String(xml || ''))) !== null) {
    const block = match[1];
    const title = decodeXmlEntities((block.match(/<title>([\s\S]*?)<\/title>/i) || [])[1]);
    const link = decodeXmlEntities((block.match(/<link>([\s\S]*?)<\/link>/i) || [])[1]);
    const pubDate = decodeXmlEntities((block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1]);
    const description = decodeXmlEntities((block.match(/<description>([\s\S]*?)<\/description>/i) || [])[1]);
    const source = decodeXmlEntities((block.match(/<source[^>]*>([\s\S]*?)<\/source>/i) || [])[1]);
    if (title) {
      items.push({
        title,
        link,
        pubDate,
        snippet: description ? description.slice(0, 320) : '',
        newsSource: source || 'Bangladesh News',
      });
    }
  }
  return items;
}

export async function hashArticleKey(urlOrTitle) {
  const normalized = String(urlOrTitle || '').trim().toLowerCase();
  const data = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function matchHospitalFromList(hospitals, text) {
  if (!Array.isArray(hospitals) || !hospitals.length) {
    return { hospital: null, matchedBy: null };
  }

  const input = String(text || '');
  const lower = input.toLowerCase();

  const abbrRules = [
    { re: /\b(dmch|dhaka medical)\b|ঢামেক|ঢাকা মেডিকেল/i, match: 'Dhaka Medical' },
    { re: /\b(bsmmu|pg hospital)\b|পিজি|বিএসএমএমইউ/i, match: 'BSMMU' },
    { re: /\b(cmch|chattogram medical|chittagong medical)\b|চমেক|চট্টগ্রাম মেডিকেল/i, match: 'Chattogram Medical' },
    { re: /\b(rmch|rajshahi medical)\b|রামেক|রাজশাহী মেডিকেল/i, match: 'Rajshahi Medical' },
    { re: /\b(somch|osmani medical)\b|ওসমানী/i, match: 'Osmani' },
    { re: /\b(kmch|khulna medical)\b|খুমেক|খুলনা মেডিকেল/i, match: 'Khulna Medical' },
    { re: /\b(kurmitola)\b|কুর্মিটোলা/i, match: 'Kurmitola' },
    { re: /\b(mugda)\b|মুগদা/i, match: 'Mugda' },
    { re: /\b(mitford|salimullah)\b|মিটফোর্ড/i, match: 'Mitford' },
    { re: /\b(enam medical)\b|এনাম মেডিকেল/i, match: 'Enam' },
    { re: /\b(suhrawardy)\b|সোহরাওয়ার্দী/i, match: 'Suhrawardy' },
    { re: /\b(square hospital)\b|স্কয়ার/i, match: 'Square' },
    { re: /\b(evercare)\b|এভারকেয়ার/i, match: 'Evercare' },
  ];

  for (const rule of abbrRules) {
    if (rule.re.test(input)) {
      const found = hospitals.find((h) => String(h.name || '').includes(rule.match));
      if (found) return { hospital: found, matchedBy: 'hospital_mention' };
    }
  }

  for (const h of hospitals) {
    const hName = String(h.name || '').toLowerCase();
    if ((hName && lower.includes(hName)) || (h.name_bn && input.includes(h.name_bn))) {
      return { hospital: h, matchedBy: 'hospital_mention' };
    }
  }

  const regionMap = [
    { re: /savar|সাভার|ashulia|আশুলিয়া/i, match: 'Enam' },
    { re: /gazipur|গাজীপুর|tongi|টঙ্গী/i, match: 'Tajuddin' },
    { re: /narayanganj|নারায়ণগঞ্জ/i, match: 'Victoria General' },
    { re: /chattogram|chittagong|চট্টগ্রাম/i, match: 'Chattogram Medical' },
    { re: /cumilla|comilla|কুমিল্লা/i, match: 'Cumilla Medical' },
    { re: /sylhet|সিলেট/i, match: 'Osmani' },
    { re: /rajshahi|রাজশাহী/i, match: 'Rajshahi Medical' },
    { re: /khulna|খুলনা/i, match: 'Khulna Medical' },
    { re: /rangpur|রংপুর/i, match: 'Rangpur Medical' },
    { re: /barishal|বরিশাল/i, match: 'Sher-e-Bangla' },
    { re: /mymensingh|ময়মনসিংহ/i, match: 'Mymensingh Medical' },
    { re: /dhaka|ঢাকা|mirpur|uttara|jatrabari|mohakhali|dhanmondi/i, match: 'Dhaka Medical' },
  ];

  for (const reg of regionMap) {
    if (reg.re.test(input)) {
      const found = hospitals.find((h) => String(h.name || '').includes(reg.match));
      if (found) return { hospital: found, matchedBy: 'region_trauma_center' };
    }
  }

  const dmch = hospitals.find((h) => String(h.name || '').includes('Dhaka Medical')) || hospitals[0];
  return { hospital: dmch, matchedBy: 'national_standby' };
}

function sanitizeText(val, maxLen = 400) {
  return String(val || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function validateAiAnalysis(raw, item) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const sevRaw = String(obj.estimatedSeverity || '').toLowerCase().trim();
  const estimatedSeverity = ['critical', 'urgent', 'moderate'].includes(sevRaw) ? sevRaw : 'urgent';
  const confNum = Number(obj.confidence);
  const confidence = Number.isFinite(confNum) ? Math.max(0, Math.min(1, confNum)) : 0.6;

  return {
    isMedicalEmergency: Boolean(obj.isMedicalEmergency),
    location: sanitizeText(obj.location || 'Bangladesh', 120) || 'Bangladesh',
    estimatedSeverity,
    likelyBloodNeeded: Boolean(obj.likelyBloodNeeded),
    summaryEn: sanitizeText(obj.summaryEn || item.title, 280),
    summaryBn: sanitizeText(obj.summaryBn || item.title, 280),
    confidence,
    sourceUrl: item.link || null,
  };
}

function extractJsonFromText(text) {
  const str = String(text || '').trim();
  const fenced = str.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : str;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

export function heuristicAnalyzeArticle(item) {
  const combined = `${item.title} ${item.snippet || ''}`;
  const isOpinion = OPINION_OR_NON_EMERGENCY_RE.test(combined);
  const isEmergency = !isOpinion && ACCIDENT_KEYWORDS.test(combined);
  const isCritical = /death|dead|killed|fatal|critical|icu|mass|burn|নিহত|মৃত্যু|গুরুতর|অগ্নিদগ্ধ/i.test(combined);
  const bloodCue = /blood|bleeding|hemorrhage|critical|injured|trauma|রক্ত|আহত|দগ্ধ/i.test(combined);

  return validateAiAnalysis(
    {
      isMedicalEmergency: isEmergency,
      location: 'Bangladesh',
      estimatedSeverity: isCritical ? 'critical' : 'urgent',
      likelyBloodNeeded: bloodCue,
      summaryEn: item.title,
      summaryBn: item.title,
      confidence: isEmergency ? 0.58 : 0.2,
    },
    item
  );
}

export async function analyzeArticleWithWorkersAi(env, item) {
  if (!env?.AI || typeof env.AI.run !== 'function') {
    return { ...heuristicAnalyzeArticle(item), aiModel: 'heuristic-fallback' };
  }

  const model = env.WORKERS_AI_MODEL || DEFAULT_AI_MODEL;
  const prompt = [
    'You are a medical emergency triage classifier for Bangladesh road/fire/trauma news.',
    'Analyze the news headline and snippet below. Return ONLY valid JSON with these exact keys:',
    '{"isMedicalEmergency": boolean, "location": string, "estimatedSeverity": "critical"|"urgent"|"moderate", "likelyBloodNeeded": boolean, "summaryEn": string, "summaryBn": string, "confidence": number, "sourceUrl": string}',
    'Rules:',
    '- Set isMedicalEmergency=false for opinion columns, memorials, statistics, politics, or old/non-emergency stories.',
    '- Do NOT invent details or assume blood is needed unless injury/trauma/bleeding/emergency evidence exists.',
    '- summaryEn: 1 concise sentence in English. summaryBn: 1 concise sentence in Bangla.',
    '- confidence: 0.0 to 1.0.',
    `Headline: ${sanitizeText(item.title, 220)}`,
    `Snippet: ${sanitizeText(item.snippet || '', 300)}`,
    `Source: ${sanitizeText(item.newsSource || '', 80)}`,
    `URL: ${item.link || ''}`,
  ].join('\n');

  try {
    const response = await env.AI.run(model, {
      messages: [
        { role: 'system', content: 'Return strict JSON only. No markdown or commentary.' },
        { role: 'user', content: prompt },
      ],
      max_tokens: 320,
      temperature: 0.1,
    });
    const rawText = response?.response || response?.result?.response || (typeof response === 'string' ? response : '');
    const parsed = extractJsonFromText(rawText);
    if (parsed) {
      return { ...validateAiAnalysis(parsed, item), aiModel: model };
    }
  } catch (err) {
    console.error('[WorkerAI] Analysis failed, using heuristic fallback:', err?.message || err);
  }

  return { ...heuristicAnalyzeArticle(item), aiModel: 'heuristic-fallback' };
}

async function fetchRssFeedsCached(forceRefresh = false) {
  if (!forceRefresh && memRssCache.items && Date.now() - memRssCache.cachedAt < RSS_CACHE_TTL_MS) {
    return { items: memRssCache.items, cached: true };
  }

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request('https://roktohelp.internal/cache/google-news-accidents-v1');
  if (!forceRefresh && cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const data = await hit.json();
        memRssCache = { items: data.items || [], cachedAt: Date.now() };
        return { items: memRssCache.items, cached: true };
      }
    } catch {}
  }

  const fetched = await Promise.all(
    RSS_FEEDS.map(async (feed) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      try {
        const res = await fetch(feed.url, {
          signal: controller.signal,
          headers: { 'User-Agent': 'RoktoHelp-EmergencyMonitor/1.1' },
        });
        if (!res.ok) return [];
        const xml = await res.text();
        return parseRssItems(xml);
      } catch (err) {
        console.error('[RSS] Fetch failed:', feed.lang, err?.message || err);
        return [];
      } finally {
        clearTimeout(timer);
      }
    })
  );

  const items = fetched.flat();
  if (items.length > 0) {
    memRssCache = { items, cachedAt: Date.now() };
    if (cache) {
      try {
        await cache.put(
          cacheKey,
          new Response(JSON.stringify({ items }), {
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': 'public, max-age=600',
            },
          })
        );
      } catch {}
    }
  }

  return { items, cached: false };
}

function isJwtFormat(token) {
  return typeof token === 'string' && token.split('.').length === 3;
}

function supabaseHeaders(apiKey, extra = {}, authHeader = '') {
  const resolvedAuth = authHeader || (isJwtFormat(apiKey) ? `Bearer ${apiKey}` : '');
  return {
    apikey: apiKey,
    ...(resolvedAuth ? { Authorization: resolvedAuth } : {}),
    'Content-Type': 'application/json',
    ...extra,
  };
}

function getSupabaseRestAuth(env, userAuthHeader = '') {
  if (!env?.SUPABASE_URL) return null;
  if (env.SUPABASE_SERVICE_ROLE_KEY) {
    return {
      mode: isJwtFormat(env.SUPABASE_SERVICE_ROLE_KEY) ? 'service_role' : 'service_role_secret',
      apiKey: env.SUPABASE_SERVICE_ROLE_KEY,
      authHeader: isJwtFormat(env.SUPABASE_SERVICE_ROLE_KEY)
        ? `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
        : userAuthHeader || '',
    };
  }
  if (env.SUPABASE_ANON_KEY && userAuthHeader) {
    return { mode: 'anon_rls', apiKey: env.SUPABASE_ANON_KEY, authHeader: userAuthHeader };
  }
  return null;
}

async function parseSupabaseError(res) {
  const status = res?.status || 0;
  const raw = await res.text().catch(() => '');
  let parsed = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  return {
    status,
    supabaseCode: parsed?.code ? String(parsed.code) : null,
    supabaseMessage: parsed?.message
      ? String(parsed.message).slice(0, 200)
      : parsed?.error_description || parsed?.error || (raw ? raw.slice(0, 200) : null),
    supabaseDetails: parsed?.details ? String(parsed.details).slice(0, 200) : null,
    supabaseHint: parsed?.hint ? String(parsed.hint).slice(0, 200) : null,
  };
}

async function fetchVerifiedHospitalsFromSupabase(env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return [];
  try {
    const res = await fetch(
      `${env.SUPABASE_URL}/rest/v1/hospitals?is_verified=eq.true&select=id,name,name_bn,address,lat,lng,phone,help_desk_phone,blood_bank_phone,areas(name,name_bn)&limit=500`,
      { headers: supabaseHeaders(env.SUPABASE_SERVICE_ROLE_KEY) }
    );
    if (!res.ok) return [];
    const rows = await res.json();
    return (rows || []).map((h) => ({
      ...h,
      area_name: h.areas?.name || null,
      area_name_bn: h.areas?.name_bn || null,
    }));
  } catch {
    return [];
  }
}

async function fetchExistingHashesFromSupabase(env, hashes) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !hashes.length) return new Set();
  try {
    const inList = hashes.map((h) => encodeURIComponent(h)).join(',');
    const res = await fetch(
      `${env.SUPABASE_URL}/rest/v1/accident_incidents?article_url_hash=in.(${inList})&select=article_url_hash`,
      { headers: supabaseHeaders(env.SUPABASE_SERVICE_ROLE_KEY) }
    );
    if (!res.ok) return new Set();
    const rows = await res.json();
    return new Set((rows || []).map((r) => r.article_url_hash));
  } catch {
    return new Set();
  }
}

export function formatIncidentForUi(row) {
  const hasHospital = Boolean(row.matched_hospital_name || row.hospital?.name);
  const hospital = hasHospital
    ? row.hospital || {
        id: row.matched_hospital_id || null,
        name: row.matched_hospital_name,
        nameBn: row.matched_hospital_name_bn || null,
        address: row.matched_hospital_address || null,
        areaName: row.matched_hospital_area || null,
        lat: row.matched_hospital_lat ?? null,
        lng: row.matched_hospital_lng ?? null,
        helpDeskPhone: row.matched_hospital_help_desk_phone || null,
        bloodBankPhone: row.matched_hospital_blood_bank_phone || null,
      }
    : null;

  return {
    id: row.id,
    title: row.headline || row.title,
    link: row.article_url || row.link || null,
    pubDate: row.published_at || row.pubDate || row.created_at,
    newsSource: row.news_source || row.newsSource || 'Bangladesh News',
    location: row.accident_location || row.location || 'Bangladesh',
    severity: row.severity || 'urgent',
    likelyBloodNeeded: Boolean(row.likely_blood_needed),
    summaryEn: row.summary_en || row.headline || row.title,
    summaryBn: row.summary_bn || row.headline || row.title,
    aiConfidence: Number(row.ai_confidence ?? 0),
    aiModel: row.ai_model || null,
    detectionSource: row.detection_source || 'ai_news',
    verificationStatus: row.verification_status || 'unverified',
    broadcastStatus: row.broadcast_status || 'approved',
    matchedBy: row.matched_by || null,
    emergencyHotline: '999',
    hospital,
  };
}

export async function runAccidentDetectionPipeline(env, { forceRefresh = false, authHeader = '' } = {}) {
  const { items, cached } = await fetchRssFeedsCached(forceRefresh);
  const now = Date.now();
  const seenTitles = new Set();

  const candidateItems = items
    .filter((item) => {
      if (!ACCIDENT_KEYWORDS.test(item.title)) return false;
      if (OPINION_OR_NON_EMERGENCY_RE.test(item.title)) return false;
      if (item.pubDate) {
        const ts = Date.parse(item.pubDate);
        if (Number.isFinite(ts) && now - ts > MAX_ARTICLE_AGE_MS) return false;
      }
      const key = item.title.toLowerCase();
      if (seenTitles.has(key)) return false;
      seenTitles.add(key);
      return true;
    })
    .slice(0, 8);

  if (!candidateItems.length) {
    return { scanned: 0, inserted: 0, cached, incidents: [] };
  }

  const withHashes = await Promise.all(
    candidateItems.map(async (item) => ({
      item,
      hash: await hashArticleKey(item.link || `${item.title}|${item.newsSource}`),
    }))
  );

  const existingHashes = await fetchExistingHashesFromSupabase(
    env,
    withHashes.map((w) => w.hash)
  );
  const newEntries = withHashes.filter((w) => !existingHashes.has(w.hash)).slice(0, 5);
  const hospitals = await fetchVerifiedHospitalsFromSupabase(env);

  const insertedRows = [];
  for (const entry of newEntries) {
    const ai = await analyzeArticleWithWorkersAi(env, entry.item);
    if (!ai.isMedicalEmergency || ai.confidence < 0.45) continue;

    const { hospital, matchedBy } = matchHospitalFromList(
      hospitals,
      `${entry.item.title} ${ai.location} ${ai.summaryEn}`
    );

    const record = {
      article_url_hash: entry.hash,
      article_url: entry.item.link || null,
      headline: sanitizeText(entry.item.title, 300),
      news_source: sanitizeText(entry.item.newsSource, 120),
      published_at: entry.item.pubDate && Number.isFinite(Date.parse(entry.item.pubDate))
        ? new Date(entry.item.pubDate).toISOString()
        : new Date().toISOString(),
      accident_location: ai.location,
      severity: ai.estimatedSeverity,
      likely_blood_needed: ai.likelyBloodNeeded,
      is_medical_emergency: true,
      summary_en: ai.summaryEn,
      summary_bn: ai.summaryBn,
      matched_hospital_id: hospital?.id || null,
      matched_hospital_name: hospital?.name || null,
      matched_hospital_name_bn: hospital?.name_bn || null,
      matched_hospital_address: hospital?.address || null,
      matched_hospital_area: hospital?.area_name || null,
      matched_hospital_lat: hospital?.lat ?? null,
      matched_hospital_lng: hospital?.lng ?? null,
      matched_hospital_help_desk_phone: hospital?.help_desk_phone || hospital?.phone || null,
      matched_hospital_blood_bank_phone: hospital?.blood_bank_phone || hospital?.phone || null,
      matched_by: matchedBy,
      ai_confidence: ai.confidence,
      ai_model: ai.aiModel,
      detection_source: 'ai_news',
      verification_status: 'unverified',
      broadcast_status: 'draft',
    };

    const restAuth = getSupabaseRestAuth(env, authHeader);
    if (restAuth) {
      try {
        const res = await fetch(`${env.SUPABASE_URL}/rest/v1/accident_incidents`, {
          method: 'POST',
          headers: supabaseHeaders(
            restAuth.apiKey,
            { Prefer: 'resolution=ignore-duplicates,return=representation' },
            restAuth.authHeader
          ),
          body: JSON.stringify(record),
        });
        if (res.ok) {
          const created = await res.json();
          if (Array.isArray(created) && created[0]) insertedRows.push(created[0]);
        }
      } catch (err) {
        console.error('[Supabase] Failed to store accident incident:', err?.message || err);
      }
    } else {
      insertedRows.push(record);
    }
  }

  return {
    scanned: candidateItems.length,
    inserted: insertedRows.length,
    cached,
    incidents: insertedRows.map(formatIncidentForUi),
  };
}

export async function queryAccidentIncidents(env, { includeDrafts = false, authHeader = '' } = {}) {
  const restAuth = getSupabaseRestAuth(env, authHeader);
  if (!restAuth) {
    return null;
  }
  const filter = includeDrafts ? '' : '&broadcast_status=eq.approved';
  const res = await fetch(
    `${env.SUPABASE_URL}/rest/v1/accident_incidents?select=*${filter}&order=created_at.desc&limit=25`,
    { headers: supabaseHeaders(restAuth.apiKey, {}, restAuth.authHeader) }
  );
  if (!res.ok) return null;
  const rows = await res.json();
  return (rows || []).map(formatIncidentForUi);
}

function getSupabaseHost(supabaseUrl) {
  try {
    return new URL(supabaseUrl).hostname;
  } catch {
    return 'invalid-url';
  }
}

function adminAuthFail(reason, meta = {}, detail = null) {
  console.warn('[AdminAuth] Denied:', JSON.stringify({ reason, ...meta }));
  return { ok: false, reason, ...(detail ? { detail } : {}) };
}

export async function verifySupabaseAdmin(request, env) {
  const rawAuthHeader = String(request.headers.get('Authorization') || '').trim();
  const bearerMatch = rawAuthHeader.match(/^Bearer\s+(.+)$/i);
  if (!bearerMatch) {
    return adminAuthFail('MISSING_BEARER_TOKEN');
  }

  if (!env?.SUPABASE_URL) {
    return adminAuthFail('MISSING_SUPABASE_URL');
  }

  const hasServiceRole = Boolean(env.SUPABASE_SERVICE_ROLE_KEY);
  const hasAnonKey = Boolean(env.SUPABASE_ANON_KEY);
  // Prefer ANON_KEY for /auth/v1/user if service role is an opaque key or fallback; both work as apikey.
  const apiKey = env.SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!apiKey) {
    return adminAuthFail('MISSING_SUPABASE_KEY', {
      supabaseHost: getSupabaseHost(env.SUPABASE_URL),
    });
  }

  const supabaseHost = getSupabaseHost(env.SUPABASE_URL);
  const authHeader = `Bearer ${bearerMatch[1].trim()}`;

  // 1. Verify Supabase Auth JWT server-side to get the authenticated Auth UUID
  const userRes = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: {
      Authorization: authHeader,
      apikey: apiKey,
    },
  });
  if (!userRes.ok) {
    const errInfo = await parseSupabaseError(userRes);
    return adminAuthFail(
      'JWT_VERIFY_FAILED',
      { supabaseHost, ...errInfo },
      `HTTP ${errInfo.status}`
    );
  }
  const authUser = await userRes.json().catch(() => null);
  if (!authUser?.id) {
    return adminAuthFail('JWT_NO_USER_ID', { supabaseHost });
  }
  console.info('[AdminAuth] JWT verified:', JSON.stringify({ supabaseHost, authUid: authUser.id }));

  const primaryRestAuth = getSupabaseRestAuth(env, authHeader);
  if (!primaryRestAuth) {
    return adminAuthFail('MISSING_REST_AUTH', { supabaseHost, hasServiceRole, hasAnonKey });
  }

  async function restGetWithFallback(restPath) {
    const primaryRes = await fetch(`${env.SUPABASE_URL}${restPath}`, {
      headers: supabaseHeaders(primaryRestAuth.apiKey, {}, primaryRestAuth.authHeader),
    });
    if (primaryRes.ok) {
      return { ok: true, mode: primaryRestAuth.mode, data: await primaryRes.json().catch(() => []) };
    }
    const primaryErr = await parseSupabaseError(primaryRes);
    console.warn(
      '[AdminAuth] Primary REST query failed:',
      JSON.stringify({ supabaseHost, mode: primaryRestAuth.mode, restPath: restPath.split('?')[0], ...primaryErr })
    );

    if (primaryRestAuth.mode !== 'anon_rls' && env.SUPABASE_ANON_KEY && authHeader) {
      const fallbackRes = await fetch(`${env.SUPABASE_URL}${restPath}`, {
        headers: supabaseHeaders(env.SUPABASE_ANON_KEY, {}, authHeader),
      });
      if (fallbackRes.ok) {
        return { ok: true, mode: 'anon_rls_fallback', data: await fallbackRes.json().catch(() => []) };
      }
      const fallbackErr = await parseSupabaseError(fallbackRes);
      return { ok: false, mode: 'anon_rls_fallback', err: fallbackErr };
    }
    return { ok: false, mode: primaryRestAuth.mode, err: primaryErr };
  }

  // 2. Retrieve internal numeric user ID from public.users using Auth UUID
  const usersQuery = await restGetWithFallback(
    `/rest/v1/users?auth_uid=eq.${encodeURIComponent(authUser.id)}&select=id,status&limit=1`
  );
  if (!usersQuery.ok) {
    return adminAuthFail(
      'USERS_QUERY_FAILED',
      { supabaseHost, keyMode: usersQuery.mode, authUid: authUser.id, ...usersQuery.err },
      `HTTP ${usersQuery.err.status}${usersQuery.err.supabaseCode ? ` (${usersQuery.err.supabaseCode})` : ''}`
    );
  }
  const appUser = Array.isArray(usersQuery.data) ? usersQuery.data[0] : null;
  if (!appUser) {
    return adminAuthFail('USER_RECORD_NOT_FOUND', {
      supabaseHost,
      keyMode: usersQuery.mode,
      authUid: authUser.id,
    });
  }
  const internalUserId = Number(appUser.id);
  if (!Number.isFinite(internalUserId) || internalUserId <= 0) {
    return adminAuthFail('INVALID_INTERNAL_USER_ID', {
      supabaseHost,
      authUid: authUser.id,
    });
  }
  if (appUser.status && appUser.status !== 'active') {
    return adminAuthFail('USER_NOT_ACTIVE', {
      supabaseHost,
      authUid: authUser.id,
      internalUserId,
      userStatus: appUser.status,
    });
  }
  console.info(
    '[AdminAuth] public.users matched:',
    JSON.stringify({ keyMode: usersQuery.mode, authUid: authUser.id, internalUserId, userStatus: appUser.status || 'active' })
  );

  // 3. Check public.admins using the internal numeric user ID & require moderator or super_admin
  const adminsQuery = await restGetWithFallback(
    `/rest/v1/admins?user_id=eq.${encodeURIComponent(internalUserId)}&select=user_id,admin_level&limit=1`
  );
  if (!adminsQuery.ok) {
    return adminAuthFail(
      'ADMINS_QUERY_FAILED',
      { supabaseHost, keyMode: adminsQuery.mode, internalUserId, ...adminsQuery.err },
      `HTTP ${adminsQuery.err.status}${adminsQuery.err.supabaseCode ? ` (${adminsQuery.err.supabaseCode})` : ''}`
    );
  }
  const adminRow = Array.isArray(adminsQuery.data) ? adminsQuery.data[0] : null;
  if (!adminRow) {
    return adminAuthFail('ADMIN_RECORD_NOT_FOUND', {
      supabaseHost,
      keyMode: adminsQuery.mode,
      internalUserId,
    });
  }
  const adminLevel = String(adminRow.admin_level || '').trim().toLowerCase();
  if (!['moderator', 'super_admin'].includes(adminLevel)) {
    return adminAuthFail('INVALID_ADMIN_LEVEL', {
      supabaseHost,
      internalUserId,
      adminLevel: adminLevel || null,
    });
  }

  console.info(
    '[AdminAuth] Authorized:',
    JSON.stringify({ supabaseHost, keyMode: adminsQuery.mode, internalUserId, adminLevel })
  );

  return {
    ok: true,
    userId: internalUserId,
    authUid: authUser.id,
    adminLevel,
    authHeader,
  };
}

export async function reviewAccidentIncidentInSupabase(env, { id, decision, adminUserId, authHeader = '' }) {
  if (!['approve', 'verify', 'reject'].includes(decision)) {
    return { error: 'Invalid decision', status: 400 };
  }
  const restAuth = getSupabaseRestAuth(env, authHeader);
  if (!restAuth) {
    return { error: 'Supabase configuration missing', status: 500 };
  }
  const patch =
    decision === 'reject'
      ? { verification_status: 'rejected', broadcast_status: 'rejected' }
      : {
          verification_status: decision === 'verify' ? 'verified' : 'unverified',
          broadcast_status: 'approved',
        };
  patch.reviewed_by = adminUserId || null;
  patch.reviewed_at = new Date().toISOString();
  patch.updated_at = new Date().toISOString();

  const res = await fetch(
    `${env.SUPABASE_URL}/rest/v1/accident_incidents?id=eq.${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: supabaseHeaders(restAuth.apiKey, { Prefer: 'return=representation' }, restAuth.authHeader),
      body: JSON.stringify(patch),
    }
  );
  if (!res.ok) {
    return { error: 'Failed to update incident', status: 500 };
  }
  const rows = await res.json();
  if (!rows?.length) return { error: 'Incident not found', status: 404 };
  return { incident: formatIncidentForUi(rows[0]), status: 200 };
}

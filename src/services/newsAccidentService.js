const crypto = require('node:crypto');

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

const CACHE_TTL_MS = 10 * 60 * 1000;
let cachedResult = null;
let cachedAt = 0;

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function parseRssItems(xml) {
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    const title = decodeXmlEntities((block.match(/<title>([\s\S]*?)<\/title>/i) || [])[1]);
    const link = decodeXmlEntities((block.match(/<link>([\s\S]*?)<\/link>/i) || [])[1]);
    const pubDate = decodeXmlEntities((block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1]);
    const source = decodeXmlEntities((block.match(/<source[^>]*>([\s\S]*?)<\/source>/i) || [])[1]);
    if (title) {
      items.push({ title, link, pubDate, newsSource: source || 'Bangladesh News' });
    }
  }
  return items;
}

function matchHospitalForAccident(db, text) {
  const hospitals = db
    .prepare(
      `SELECT h.id, h.name, h.name_bn, h.phone,
              COALESCE(h.help_desk_phone, h.phone) AS help_desk_phone,
              COALESCE(h.blood_bank_phone, h.phone) AS blood_bank_phone,
              a.name AS area_name, a.name_bn AS area_name_bn
       FROM hospitals h
       JOIN areas a ON a.id = h.area_id
       WHERE h.is_verified = 1`
    )
    .all();

  if (!hospitals.length) return { hospital: null, matchedBy: null };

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
      const found = hospitals.find((h) => h.name.includes(rule.match));
      if (found) return { hospital: found, matchedBy: 'hospital_mention' };
    }
  }

  for (const h of hospitals) {
    if (lower.includes(h.name.toLowerCase()) || (h.name_bn && input.includes(h.name_bn))) {
      return { hospital: h, matchedBy: 'hospital_mention' };
    }
  }

  // Regional trauma center fallback based on city/district mentioned in the news report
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
      const found = hospitals.find((h) => h.name.includes(reg.match));
      if (found) return { hospital: found, matchedBy: 'region_trauma_center' };
    }
  }

  // Default national trauma center (Dhaka Medical College Hospital)
  const dmch = hospitals.find((h) => h.name.includes('Dhaka Medical')) || hospitals[0];
  return { hospital: dmch, matchedBy: 'national_standby' };
}

function hashArticleKey(urlOrTitle) {
  return crypto
    .createHash('sha256')
    .update(String(urlOrTitle || '').trim().toLowerCase())
    .digest('hex');
}

function formatIncidentRow(row) {
  const hasHospital = Boolean(row.matched_hospital_name);
  return {
    id: row.id,
    title: row.headline,
    link: row.article_url || null,
    pubDate: row.published_at || row.created_at,
    newsSource: row.news_source || 'Bangladesh News',
    location: row.accident_location || 'Bangladesh',
    severity: row.severity || 'urgent',
    likelyBloodNeeded: Boolean(row.likely_blood_needed),
    summaryEn: row.summary_en || row.headline,
    summaryBn: row.summary_bn || row.headline,
    aiConfidence: Number(row.ai_confidence ?? 0.55),
    aiModel: row.ai_model || null,
    detectionSource: row.detection_source || 'ai_news',
    verificationStatus: row.verification_status || 'unverified',
    broadcastStatus: row.broadcast_status || 'draft',
    matchedBy: row.matched_by || null,
    emergencyHotline: '999',
    hospital: hasHospital
      ? {
          id: row.matched_hospital_id || null,
          name: row.matched_hospital_name,
          nameBn: row.matched_hospital_name_bn || null,
          address: row.matched_hospital_address || null,
          areaName: row.matched_hospital_area || null,
          helpDeskPhone: row.matched_hospital_help_desk_phone || null,
          bloodBankPhone: row.matched_hospital_blood_bank_phone || null,
        }
      : null,
  };
}

function buildEmergencyAlertFromItem(db, item, idx = 0) {
  const { hospital, matchedBy } = matchHospitalForAccident(db, item.title);
  const isCritical = /death|dead|killed|fatal|critical|icu|burn|নিহত|মৃত্যু|গুরুতর|অগ্নিদগ্ধ/i.test(item.title);
  return {
    id: `news-${idx + 1}`,
    title: item.title,
    link: item.link || null,
    pubDate: item.pubDate || new Date().toISOString(),
    newsSource: item.newsSource || 'Bangladesh News',
    location: 'Bangladesh',
    severity: isCritical ? 'critical' : 'urgent',
    likelyBloodNeeded: /blood|injured|critical|trauma|রক্ত|আহত/i.test(item.title),
    summaryEn: item.title,
    summaryBn: item.title,
    aiConfidence: 0.58,
    detectionSource: 'ai_news',
    verificationStatus: 'unverified',
    broadcastStatus: 'approved',
    matchedBy,
    emergencyHotline: '999',
    hospital: hospital
      ? {
          id: hospital.id,
          name: hospital.name,
          nameBn: hospital.name_bn,
          areaName: hospital.area_name,
          helpDeskPhone: hospital.help_desk_phone || hospital.phone || null,
          bloodBankPhone: hospital.blood_bank_phone || hospital.phone || null,
        }
      : null,
  };
}

function ingestAccidentItems(db, items = []) {
  const inserted = [];
  const checkStmt = db.prepare('SELECT id FROM accident_incidents WHERE article_url_hash = ? LIMIT 1');
  const insertStmt = db.prepare(`
    INSERT INTO accident_incidents (
      article_url_hash, article_url, headline, news_source, published_at,
      accident_location, severity, likely_blood_needed, is_medical_emergency,
      summary_en, summary_bn, matched_hospital_id, matched_hospital_name,
      matched_hospital_name_bn, matched_hospital_area, matched_hospital_help_desk_phone,
      matched_hospital_blood_bank_phone, matched_by, ai_confidence, ai_model,
      detection_source, verification_status, broadcast_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ai_news', 'unverified', 'draft')
  `);

  for (const item of items) {
    if (!item?.title || !ACCIDENT_KEYWORDS.test(item.title)) continue;
    const hash = hashArticleKey(item.link || `${item.title}|${item.newsSource || ''}`);
    if (checkStmt.get(hash)) continue;
    const alert = buildEmergencyAlertFromItem(db, item);
    const info = insertStmt.run(
      hash,
      alert.link,
      alert.title,
      alert.newsSource,
      alert.pubDate,
      alert.location,
      alert.severity,
      alert.likelyBloodNeeded ? 1 : 0,
      alert.summaryEn,
      alert.summaryBn,
      alert.hospital?.id || null,
      alert.hospital?.name || null,
      alert.hospital?.nameBn || null,
      alert.hospital?.areaName || null,
      alert.hospital?.helpDeskPhone || null,
      alert.hospital?.bloodBankPhone || null,
      alert.matchedBy,
      alert.aiConfidence,
      'heuristic-local'
    );
    const created = db.prepare('SELECT * FROM accident_incidents WHERE id = ?').get(info.lastInsertRowid);
    if (created) inserted.push(formatIncidentRow(created));
  }
  return inserted;
}

function listAccidentIncidents(db, { includeDrafts = false } = {}) {
  const sql = includeDrafts
    ? 'SELECT * FROM accident_incidents ORDER BY created_at DESC, id DESC LIMIT 25'
    : "SELECT * FROM accident_incidents WHERE broadcast_status = 'approved' ORDER BY created_at DESC, id DESC LIMIT 25";
  return db.prepare(sql).all().map(formatIncidentRow);
}

function reviewAccidentIncident(db, { id, decision, adminId }) {
  if (!['approve', 'verify', 'reject'].includes(decision)) {
    const err = new Error('Invalid decision');
    err.status = 400;
    throw err;
  }
  const verificationStatus = decision === 'reject' ? 'rejected' : decision === 'verify' ? 'verified' : 'unverified';
  const broadcastStatus = decision === 'reject' ? 'rejected' : 'approved';
  const res = db
    .prepare(
      `UPDATE accident_incidents
       SET verification_status = ?, broadcast_status = ?, reviewed_by = ?, reviewed_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`
    )
    .run(verificationStatus, broadcastStatus, adminId || null, Number(id));
  if (!res.changes) {
    const err = new Error('Incident not found');
    err.status = 404;
    throw err;
  }
  return formatIncidentRow(db.prepare('SELECT * FROM accident_incidents WHERE id = ?').get(Number(id)));
}

async function fetchRssWithTimeout(url, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'RoktoHelp-EmergencyMonitor/1.1' },
    });
    if (!res.ok) return '';
    return await res.text();
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

async function scanAccidentNews(db, { forceRefresh = false, skipNetwork = false } = {}) {
  if (!forceRefresh && !skipNetwork && cachedResult && Date.now() - cachedAt < CACHE_TTL_MS) {
    return { ...cachedResult, cached: true };
  }

  let rawItems = [];
  if (!skipNetwork) {
    const xmlList = await Promise.all(RSS_FEEDS.map((f) => fetchRssWithTimeout(f.url)));
    rawItems = xmlList.flatMap((xml) => (xml ? parseRssItems(xml) : []));
  }

  const seenTitles = new Set();
  const accidentItems = rawItems
    .filter((item) => {
      if (!ACCIDENT_KEYWORDS.test(item.title)) return false;
      const key = item.title.toLowerCase();
      if (seenTitles.has(key)) return false;
      seenTitles.add(key);
      return true;
    })
    .slice(0, 6);

  if (accidentItems.length > 0) {
    const alerts = accidentItems.map((item, idx) => buildEmergencyAlertFromItem(db, item, idx));
    const payload = {
      source: 'live_rss',
      scannedAt: new Date().toISOString(),
      count: alerts.length,
      alerts,
    };
    cachedResult = payload;
    cachedAt = Date.now();
    return { ...payload, cached: false };
  }

  // Graceful offline / no-new-incident standby broadcast with top trauma hospitals' Help Desk & Blood Bank numbers
  const dmch = db
    .prepare(
      `SELECT id, name, name_bn, phone,
              COALESCE(help_desk_phone, phone) AS help_desk_phone,
              COALESCE(blood_bank_phone, phone) AS blood_bank_phone
       FROM hospitals WHERE name LIKE '%Dhaka Medical%' LIMIT 1`
    )
    .get();

  const standbyAlerts = dmch
    ? [
        {
          id: 'standby-1',
          title: '24/7 Trauma & Accident Blood Readiness — National Emergency Dispatch Active',
          link: null,
          pubDate: new Date().toISOString(),
          newsSource: 'RoktoHelp Dispatch',
          matchedBy: 'national_standby',
          emergencyHotline: '999',
          hospital: {
            id: dmch.id,
            name: dmch.name,
            nameBn: dmch.name_bn,
            areaName: 'Shahbagh, Dhaka',
            helpDeskPhone: dmch.help_desk_phone,
            bloodBankPhone: dmch.blood_bank_phone,
          },
        },
      ]
    : [];

  return {
    source: skipNetwork ? 'offline_standby' : 'standby',
    scannedAt: new Date().toISOString(),
    count: standbyAlerts.length,
    alerts: standbyAlerts,
    cached: false,
  };
}

module.exports = {
  parseRssItems,
  hashArticleKey,
  matchHospitalForAccident,
  buildEmergencyAlertFromItem,
  ingestAccidentItems,
  listAccidentIncidents,
  reviewAccidentIncident,
  scanAccidentNews,
};

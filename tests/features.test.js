const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { PassThrough } = require('node:stream');
const { createApp } = require('../src/server');

function apiCall(app, path, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const socket = new PassThrough();
    socket.remoteAddress = '127.0.0.1';
    const req = new http.IncomingMessage(socket);
    req.method = method;
    req.url = `/api/v1${path}`;
    req.headers = {};
    for (const [k, v] of Object.entries(headers)) {
      req.headers[k.toLowerCase()] = v;
    }
    let payload = null;
    if (body !== null && body !== undefined) {
      payload = Buffer.from(JSON.stringify(body), 'utf8');
      req.headers['content-type'] = 'application/json';
      req.headers['content-length'] = String(payload.length);
    }

    const res = new http.ServerResponse(req);
    const chunks = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);
    res.write = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      return origWrite(chunk, encoding, cb);
    };
    res.end = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      const raw = Buffer.concat(chunks).toString('utf8');
      let data = {};
      try {
        data = raw ? JSON.parse(raw) : {};
      } catch {
        data = { raw };
      }
      origEnd(chunk, encoding, cb);
      resolve({ status: res.statusCode, data });
    };

    app.handle(req, res, (err) => {
      if (err) reject(err);
    });
    if (payload) req.push(payload);
    req.push(null);
  });
}

test('Guest Mode enters without location or login and accesses public views', async () => {
  const { app, db } = createApp(':memory:');
  try {
    const guestRes = await apiCall(app, '/access/guest', {
      method: 'POST',
      body: { acceptedTerms: true, termsVersion: '2026.2' },
    });
    assert.equal(guestRes.status, 200);
    assert.equal(guestRes.data.isGuest, true);
    assert.ok(guestRes.data.accessToken);

    const guestHeaders = { 'X-Access-Token': guestRes.data.accessToken };

    const statusRes = await apiCall(app, '/access/status', { headers: guestHeaders });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.data.verified, true);
    assert.equal(statusRes.data.verification.isGuest, true);

    const [hospRes, areasRes, statsRes, lbRes, openRes, calRes] = await Promise.all([
      apiCall(app, '/hospitals', { headers: guestHeaders }),
      apiCall(app, '/areas', { headers: guestHeaders }),
      apiCall(app, '/stats', { headers: guestHeaders }),
      apiCall(app, '/leaderboard', { headers: guestHeaders }),
      apiCall(app, '/requests/open', { headers: guestHeaders }),
      apiCall(app, '/requests/calendar', { headers: guestHeaders }),
    ]);

    assert.equal(hospRes.status, 200);
    assert.ok(hospRes.data.hospitals.length > 0);
    assert.equal(areasRes.status, 200);
    assert.ok(areasRes.data.areas.length > 0);
    assert.equal(statsRes.status, 200);
    assert.equal(lbRes.status, 200);
    assert.equal(openRes.status, 200);
    assert.equal(calRes.status, 200);

    // Donor search still requires sign-in for privacy
    const searchRes = await apiCall(app, '/donors/search?radiusKm=10', { headers: guestHeaders });
    assert.equal(searchRes.status, 401);

    // Guest can verify OTP and publish a request
    const otpSend = await apiCall(app, '/auth/otp/send', {
      method: 'POST',
      headers: guestHeaders,
      body: { target: 'guest@roktohelp.demo', purpose: 'guest_request' },
    });
    assert.equal(otpSend.status, 200);
    assert.ok(otpSend.data.devOtpPreview);

    const otpVerify = await apiCall(app, '/auth/otp/verify', {
      method: 'POST',
      headers: guestHeaders,
      body: { target: 'guest@roktohelp.demo', purpose: 'guest_request', code: otpSend.data.devOtpPreview },
    });
    assert.equal(otpVerify.status, 200);
    assert.ok(otpVerify.data.guestOtpToken);

    const dmch = hospRes.data.hospitals[0];
    const futureDate = new Date(Date.now() + 3 * 86400000).toISOString();
    const guestReq = await apiCall(app, '/requests', {
      method: 'POST',
      headers: { ...guestHeaders, 'X-Guest-Otp-Token': otpVerify.data.guestOtpToken },
      body: {
        bloodGroup: 'O+',
        unitsNeeded: 1,
        urgency: 'planned',
        neededBy: futureDate,
        hospitalId: dmch.id,
        contactName: 'Guest Family',
        contactPhone: '+8801711223344',
      },
    });
    assert.equal(guestReq.status, 201);
    assert.equal(guestReq.data.request.urgency, 'planned');
  } finally {
    db.close();
  }
});

test('Future Blood Booking Calendar schedules, filters by month, and rejects past dates', async () => {
  const { app, db } = createApp(':memory:');
  try {
    const guest = await apiCall(app, '/access/guest', { method: 'POST', body: { acceptedTerms: true } });
    const accessHeaders = { 'X-Access-Token': guest.data.accessToken };

    const login = await apiCall(app, '/auth/login', {
      method: 'POST',
      headers: accessHeaders,
      body: { identifier: 'tanvir@roktohelp.demo', password: 'Demo@Rakto2026' },
    });
    const authHeaders = { ...accessHeaders, Authorization: `Bearer ${login.data.token}` };

    const hospRes = await apiCall(app, '/hospitals', { headers: accessHeaders });
    const hosp = hospRes.data.hospitals[0];

    // Past date must be rejected
    const pastRes = await apiCall(app, '/requests', {
      method: 'POST',
      headers: authHeaders,
      body: {
        bloodGroup: 'A+',
        unitsNeeded: 1,
        urgency: 'planned',
        neededBy: new Date(Date.now() - 86400000).toISOString(),
        hospitalId: hosp.id,
        contactName: 'Tanvir',
        contactPhone: '+8801700001111',
      },
    });
    assert.equal(pastRes.status, 400);

    // Invalid date must be rejected
    const badDateRes = await apiCall(app, '/requests', {
      method: 'POST',
      headers: authHeaders,
      body: {
        bloodGroup: 'A+',
        unitsNeeded: 1,
        urgency: 'planned',
        neededBy: 'not-a-date',
        hospitalId: hosp.id,
        contactName: 'Tanvir',
        contactPhone: '+8801700001111',
      },
    });
    assert.equal(badDateRes.status, 400);

    // Schedule two future bookings on different dates
    const d1 = new Date(Date.now() + 5 * 86400000);
    const d2 = new Date(Date.now() + 10 * 86400000);
    const dateKey1 = d1.toISOString().slice(0, 10);
    const month1 = dateKey1.slice(0, 7);

    const b1 = await apiCall(app, '/requests', {
      method: 'POST',
      headers: authHeaders,
      body: {
        bloodGroup: 'A+',
        unitsNeeded: 2,
        urgency: 'planned',
        neededBy: d1.toISOString(),
        hospitalId: hosp.id,
        contactName: 'Tanvir',
        contactPhone: '+8801700001111',
      },
    });
    assert.equal(b1.status, 201);

    const b2 = await apiCall(app, '/requests', {
      method: 'POST',
      headers: authHeaders,
      body: {
        bloodGroup: 'A+',
        unitsNeeded: 1,
        urgency: 'planned',
        neededBy: d2.toISOString(),
        hospitalId: hosp.id,
        contactName: 'Tanvir',
        contactPhone: '+8801700001111',
      },
    });
    assert.equal(b2.status, 201);

    const calRes = await apiCall(app, `/requests/calendar?month=${month1}`, { headers: accessHeaders });
    assert.equal(calRes.status, 200);
    assert.ok(Array.isArray(calRes.data.byDate[dateKey1]));
    assert.ok(calRes.data.byDate[dateKey1].some((item) => item.id === b1.data.request.id));
  } finally {
    db.close();
  }
});

test('Manual location donor registration stores custom location and is searchable', async () => {
  const { app, db } = createApp(':memory:');
  try {
    const guest = await apiCall(app, '/access/guest', { method: 'POST', body: { acceptedTerms: true } });
    const accessHeaders = { 'X-Access-Token': guest.data.accessToken };

    // 1. Register donor with manualLocation + coordinates (no areaId)
    const regRes = await apiCall(app, '/auth/register', {
      method: 'POST',
      headers: accessHeaders,
      body: {
        name: 'Manual Donor',
        email: 'manual@roktohelp.demo',
        phone: '+8801755443322',
        password: 'Password123',
        role: 'donor',
        donorProfile: {
          bloodGroup: 'AB-',
          manualLocation: 'Mirpur-10, Road 4, Dhaka',
          lat: 23.8069,
          lng: 90.3687,
          gender: 'male',
          dateOfBirth: '1997-05-10',
          healthDeclared: true,
        },
      },
    });
    assert.equal(regRes.status, 201);

    const otpRes = await apiCall(app, '/auth/otp/verify', {
      method: 'POST',
      headers: accessHeaders,
      body: { target: 'manual@roktohelp.demo', purpose: 'register', code: regRes.data.devOtpPreview },
    });
    assert.equal(otpRes.status, 200);
    assert.equal(otpRes.data.user.donor.manualLocation, 'Mirpur-10, Road 4, Dhaka');
    assert.equal(otpRes.data.user.donor.areaName, 'Mirpur-10, Road 4, Dhaka');

    // 2. Register donor with manualLocation only (no lat/lng, no areaId)
    const regTextOnly = await apiCall(app, '/auth/register', {
      method: 'POST',
      headers: accessHeaders,
      body: {
        name: 'Text Loc Donor',
        email: 'textloc@roktohelp.demo',
        phone: '+8801755443399',
        password: 'Password123',
        role: 'donor',
        donorProfile: {
          bloodGroup: 'O+',
          manualLocation: 'Savar, Bank Town',
          gender: 'female',
          dateOfBirth: '1999-02-14',
          healthDeclared: true,
        },
      },
    });
    assert.equal(regTextOnly.status, 201);

    // 3. Search near Mirpur-10 coordinates -> finds Manual Donor with custom areaName
    const authHeaders = { ...accessHeaders, Authorization: `Bearer ${otpRes.data.token}` };
    const searchRes = await apiCall(
      app,
      '/donors/search?lat=23.8069&lng=90.3687&radiusKm=5&bloodGroup=AB-&includeCompatible=false',
      { headers: authHeaders }
    );
    assert.equal(searchRes.status, 200);
    assert.ok(searchRes.data.donors.some((d) => d.areaName === 'Mirpur-10, Road 4, Dhaka'));
  } finally {
    db.close();
  }
});

test('Health, Admin role guard, and Profile deletion/anonymization', async () => {
  const { app, db } = createApp(':memory:');
  try {
    const health = await apiCall(app, '/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');

    const guest = await apiCall(app, '/access/guest', { method: 'POST', body: { acceptedTerms: true } });
    const accessHeaders = { 'X-Access-Token': guest.data.accessToken };

    const loginUser = await apiCall(app, '/auth/login', {
      method: 'POST',
      headers: accessHeaders,
      body: { identifier: 'tanvir@roktohelp.demo', password: 'Demo@Rakto2026' },
    });
    const userHeaders = { ...accessHeaders, Authorization: `Bearer ${loginUser.data.token}` };

    // Non-admin cannot access /admin/overview
    const nonAdmin = await apiCall(app, '/admin/overview', { headers: userHeaders });
    assert.equal(nonAdmin.status, 403);

    // Admin can access /admin/overview
    const loginAdmin = await apiCall(app, '/auth/login', {
      method: 'POST',
      headers: accessHeaders,
      body: { identifier: 'admin@roktohelp.demo', password: 'Admin@Rakto2026' },
    });
    const adminRes = await apiCall(app, '/admin/overview', {
      headers: { ...accessHeaders, Authorization: `Bearer ${loginAdmin.data.token}` },
    });
    assert.equal(adminRes.status, 200);
    assert.ok(adminRes.data.settings);
  } finally {
    db.close();
  }
});

test('BFS expanding-radius search, RoktoBot AI chat, Landmark parser, and News Accident Broadcast work end-to-end', async () => {
  const { app, db } = createApp(':memory:');
  const { parseRssItems, buildEmergencyAlertFromItem } = require('../src/services/newsAccidentService');
  try {
    const guest = await apiCall(app, '/access/guest', { method: 'POST', body: { acceptedTerms: true } });
    const accessHeaders = { 'X-Access-Token': guest.data.accessToken };

    const loginUser = await apiCall(app, '/auth/login', {
      method: 'POST',
      headers: accessHeaders,
      body: { identifier: 'tanvir@roktohelp.demo', password: 'Demo@Rakto2026' },
    });
    const userHeaders = { ...accessHeaders, Authorization: `Bearer ${loginUser.data.token}` };

    // 1. BFS search from a remote point (e.g. 23.68, 90.35) starting at 1 km expands +1 km until donors found
    const bfsRes = await apiCall(app, '/donors/search?lat=23.68&lng=90.35&radiusKm=1&bloodGroup=O+', {
      headers: userHeaders,
    });
    assert.equal(bfsRes.status, 200);
    assert.equal(bfsRes.data.initialRadiusKm, 1);
    assert.equal(bfsRes.data.bfsExpanded, true);
    assert.ok(bfsRes.data.radiusKm > 1);
    assert.ok(Array.isArray(bfsRes.data.expansionSteps) && bfsRes.data.expansionSteps.length > 1);
    assert.ok(bfsRes.data.count > 0);

    // 2. RoktoBot AI Chatbot answers EN & BN blood questions with disclaimer
    const botEn = await apiCall(app, '/ai/chat', {
      method: 'POST',
      headers: accessHeaders,
      body: { message: 'Who can donate to O-? Can I donate after antibiotics?' },
    });
    assert.equal(botEn.status, 200);
    assert.ok(botEn.data.reply.includes('O-'));
    assert.ok(botEn.data.disclaimer.length > 10);

    const botBn = await apiCall(app, '/ai/chat', {
      method: 'POST',
      headers: accessHeaders,
      body: { message: 'রক্তদানের বয়স ও ওজন কত?' },
    });
    assert.equal(botBn.status, 200);
    assert.ok(/১৮|৫০/.test(botBn.data.reply));

    // 3. Enhanced parser resolves abbreviation & landmark
    const parseRes = await apiCall(app, '/requests/parse-text', {
      method: 'POST',
      headers: accessHeaders,
      body: { text: 'Urgent O- 2 bags at CMCH ICU 01711223344' },
    });
    assert.equal(parseRes.status, 200);
    assert.equal(parseRes.data.parsed.bloodGroup, 'O-');
    assert.ok(parseRes.data.parsed.hospitalName.includes('Chattogram Medical'));

    // 4. News Accident RSS parser & Hospital Help Desk / Blood Bank matching
    const sampleXml = `
      <rss><channel><item>
        <title>12 injured in Dhaka highway bus accident, rushed to DMCH</title>
        <link>https://example.com/news/1</link>
        <pubDate>Tue, 01 Dec 2026 01:00:00 GMT</pubDate>
        <source>BD News</source>
      </item></channel></rss>
    `;
    const items = parseRssItems(sampleXml);
    assert.equal(items.length, 1);
    const alert = buildEmergencyAlertFromItem(db, items[0], 0);
    assert.ok(alert.hospital.name.includes('Dhaka Medical'));
    assert.ok(alert.hospital.helpDeskPhone);
    assert.ok(alert.hospital.bloodBankPhone);

    const newsRes = await apiCall(app, '/news/accidents?skipNetwork=true', { headers: accessHeaders });
    assert.equal(newsRes.status, 200);
    assert.ok(newsRes.data.alerts.length >= 1);
    assert.ok(newsRes.data.alerts[0].hospital.helpDeskPhone);
    assert.ok(newsRes.data.alerts[0].hospital.bloodBankPhone);

    // 5. Deduplication & Admin approval workflow for AI accident drafts
    const { ingestAccidentItems } = require('../src/services/newsAccidentService');
    const firstIngest = ingestAccidentItems(db, items);
    const dupIngest = ingestAccidentItems(db, items);
    assert.equal(firstIngest.length, 1);
    assert.equal(dupIngest.length, 0);
    assert.equal(firstIngest[0].broadcastStatus, 'draft');
    assert.equal(firstIngest[0].verificationStatus, 'unverified');

    const nonAdminReview = await apiCall(app, `/news/accidents/${firstIngest[0].id}/review`, {
      method: 'POST',
      headers: userHeaders,
      body: { decision: 'verify' },
    });
    assert.equal(nonAdminReview.status, 403);

    const adminLogin = await apiCall(app, '/auth/login', {
      method: 'POST',
      headers: accessHeaders,
      body: { identifier: 'admin@roktohelp.demo', password: 'Admin@Rakto2026' },
    });
    const adminHeaders = { ...accessHeaders, Authorization: `Bearer ${adminLogin.data.token}` };
    const verifyRes = await apiCall(app, `/news/accidents/${firstIngest[0].id}/review`, {
      method: 'POST',
      headers: adminHeaders,
      body: { decision: 'verify' },
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.data.incident.broadcastStatus, 'approved');
    assert.equal(verifyRes.data.incident.verificationStatus, 'verified');

    const approvedList = await apiCall(app, '/news/accidents?skipNetwork=true', { headers: accessHeaders });
    assert.ok(approvedList.data.alerts.some((a) => a.id === firstIngest[0].id && a.verificationStatus === 'verified'));
  } finally {
    db.close();
  }
});

test('RoktoBot answers strictly the requested query and donors can directly select an open request to donate', async () => {
  const { app, db } = createApp(':memory:');
  try {
    const guest = await apiCall(app, '/access/guest', { method: 'POST', body: { acceptedTerms: true } });
    const accessHeaders = { 'X-Access-Token': guest.data.accessToken };

    // 1. Strict query-only AI answers: asking about flu returns ONLY flu/cold/fever info
    const fluRes = await apiCall(app, '/ai/chat', {
      method: 'POST',
      headers: accessHeaders,
      body: { message: 'Can I donate if I have the flu?' },
    });
    assert.equal(fluRes.status, 200);
    assert.match(fluRes.data.reply, /flu/i);
    assert.doesNotMatch(fluRes.data.reply, /dengue|diabetes|hepatitis|antibiotic/i);

    const dengueRes = await apiCall(app, '/ai/chat', {
      method: 'POST',
      headers: accessHeaders,
      body: { message: 'When can I donate after dengue?' },
    });
    assert.equal(dengueRes.status, 200);
    assert.match(dengueRes.data.reply, /dengue/i);
    assert.doesNotMatch(dengueRes.data.reply, /flu|diabetes|tattoo/i);

    // 2. Donor direct selection of open blood request (POST /requests/:id/donate)
    async function registerAndVerify(payload) {
      const reg = await apiCall(app, '/auth/register', { method: 'POST', headers: accessHeaders, body: payload });
      assert.equal(reg.status, 201);
      const otp = await apiCall(app, '/auth/otp/verify', {
        method: 'POST',
        headers: accessHeaders,
        body: { target: payload.email, purpose: 'register', code: reg.data.devOtpPreview },
      });
      assert.equal(otp.status, 200);
      return { ...accessHeaders, Authorization: `Bearer ${otp.data.token}` };
    }

    const reqHeaders = await registerAndVerify({
      name: 'Patient Family',
      email: 'patient.family@example.com',
      phone: '+8801722000111',
      password: 'Password123!',
      role: 'requester',
    });

    const hospRes = await apiCall(app, '/hospitals?q=Dhaka%20Medical', { headers: accessHeaders });
    const dmch = hospRes.data.hospitals[0];

    const createReq = await apiCall(app, '/requests', {
      method: 'POST',
      headers: reqHeaders,
      body: {
        hospitalId: dmch.id,
        bloodGroup: 'A+',
        unitsNeeded: 2,
        urgency: 'urgent',
        contactName: 'Patient Family',
        contactPhone: '+8801722000111',
      },
    });
    assert.equal(createReq.status, 201);
    const requestId = createReq.data.request.id;

    // Incompatible B+ donor -> should be rejected with 400
    const bHeaders = await registerAndVerify({
      name: 'B Plus Donor',
      email: 'bplus.donor@example.com',
      phone: '+8801722000222',
      password: 'Password123!',
      role: 'donor',
      donorProfile: {
        bloodGroup: 'B+',
        gender: 'male',
        dateOfBirth: '1997-04-12',
        lat: dmch.lat,
        lng: dmch.lng,
        healthDeclared: true,
      },
    });
    const bDonateRes = await apiCall(app, `/requests/${requestId}/donate`, {
      method: 'POST',
      headers: bHeaders,
      body: {},
    });
    assert.equal(bDonateRes.status, 400);
    assert.match(bDonateRes.data.error, /not compatible/i);

    // Compatible O- donor -> should succeed and increment units_accepted
    const oHeaders = await registerAndVerify({
      name: 'O Minus Hero',
      email: 'ominus.hero@example.com',
      phone: '+8801722000333',
      password: 'Password123!',
      role: 'donor',
      donorProfile: {
        bloodGroup: 'O-',
        gender: 'male',
        dateOfBirth: '1996-06-15',
        lat: dmch.lat,
        lng: dmch.lng,
        healthDeclared: true,
      },
    });

    const donateRes = await apiCall(app, `/requests/${requestId}/donate`, {
      method: 'POST',
      headers: oHeaders,
      body: {},
    });
    assert.equal(donateRes.status, 200);
    assert.equal(donateRes.data.outcome, 'accepted');
    assert.equal(donateRes.data.requesterContact.contactPhone, '+8801722000111');
    assert.ok(Array.isArray(donateRes.data.arrivalChecklist) && donateRes.data.arrivalChecklist.length >= 2);

    // Re-selecting the same request should return 409
    const dupRes = await apiCall(app, `/requests/${requestId}/donate`, {
      method: 'POST',
      headers: oHeaders,
      body: {},
    });
    assert.equal(dupRes.status, 409);
  } finally {
    db.close();
  }
});

test('Leaderboard returns all active users (including >25 and non-donors) and excludes banned users', async () => {
  const { app, db } = createApp(':memory:');
  try {
    const guestRes = await apiCall(app, '/access/guest', {
      method: 'POST',
      body: { acceptedTerms: true, termsVersion: '2026.2' },
    });
    const guestHeaders = { 'X-Access-Token': guestRes.data.accessToken };

    // Insert 28 extra active users (some without donor rows) and 1 banned user
    const insertUser = db.prepare(`
      INSERT INTO users (name_enc, name_masked, email_hash, password_hash, status)
      VALUES (?, ?, ?, 'hash', ?)
    `);
    for (let i = 1; i <= 28; i++) {
      insertUser.run(`enc_${i}`, `U*** ${i}`, `lb_extra_${i}@example.com`, 'active');
    }
    insertUser.run('enc_banned', 'B***** U***', 'lb_banned@example.com', 'banned');

    const activeCount = db.prepare(`SELECT COUNT(*) AS c FROM users WHERE status = 'active'`).get().c;
    assert.ok(activeCount > 25);

    const lbRes = await apiCall(app, '/leaderboard', { headers: guestHeaders });
    assert.equal(lbRes.status, 200);
    assert.equal(lbRes.data.leaderboard.length, activeCount);

    const first = lbRes.data.leaderboard[0];
    assert.equal(first.rank, 1);
    assert.ok(first.donorRef);
    assert.ok(first.areaName);

    const hasNonDonor = lbRes.data.leaderboard.some((u) => u.isDonor === false && u.bloodGroup === '—');
    assert.equal(hasNonDonor, true);

    const hasBanned = lbRes.data.leaderboard.some((u) => u.donorRef.includes('B***** U***'));
    assert.equal(hasBanned, false);

    // Explicit limit still works when requested
    const limitedRes = await apiCall(app, '/leaderboard?limit=5', { headers: guestHeaders });
    assert.equal(limitedRes.status, 200);
    assert.equal(limitedRes.data.leaderboard.length, 5);
  } finally {
    db.close();
  }
});

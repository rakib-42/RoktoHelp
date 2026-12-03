const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { PassThrough } = require('node:stream');
const { createApp } = require('../src/server');
const { encryptField, decryptField, maskPhone, maskEmail } = require('../src/utils/crypto');
const { fuzzLocation, haversineKm } = require('../src/utils/geo');
const { COMPATIBLE_DONORS_FOR_RECIPIENT } = require('../src/config/roktohelp');

/**
 * In-process Express dispatcher (no TCP sockets needed).
 */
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

test('Crypto & Privacy helpers encrypt PII and fuzz coordinates', () => {
  const secretPhone = '+8801712345678';
  const enc = encryptField(secretPhone);
  assert.notEqual(enc, secretPhone);
  assert.equal(decryptField(enc), secretPhone);

  assert.equal(maskPhone(secretPhone), '+880****78');
  assert.equal(maskEmail('tanvir@roktohelp.demo'), 'ta***@roktohelp.demo');

  const fuzzed = fuzzLocation(23.7259, 90.3976);
  const offsetKm = haversineKm(23.7259, 90.3976, fuzzed.lat, fuzzed.lng);
  assert.ok(offsetKm >= 0.25 && offsetKm <= 1.0, `Expected fuzz offset ~0.35-0.75km, got ${offsetKm}`);
});

test('Blood compatibility rules match all ABO/Rh expectations', () => {
  assert.deepEqual(COMPATIBLE_DONORS_FOR_RECIPIENT['O-'], ['O-']);
  assert.equal(COMPATIBLE_DONORS_FOR_RECIPIENT['AB+'].length, 8);
  assert.ok(COMPATIBLE_DONORS_FOR_RECIPIENT['A+'].includes('O-'));
  assert.ok(!COMPATIBLE_DONORS_FOR_RECIPIENT['A+'].includes('B+'));
});

test('End-to-end Gate, Privacy-safe Hospital Search, Request, One-Tap Accept & Two-Sided Confirmation', async () => {
  const { app, db } = createApp(':memory:');
  try {
    // 1. Unverified access must be blocked by Location + Terms gate
    const blocked = await apiCall(app, '/hospitals');
    assert.equal(blocked.status, 403);
    assert.equal(blocked.data.code, 'ACCESS_GATE_REQUIRED');

    // 2. Verify GPS location + accept Terms & Conditions
    const gate = await apiCall(app, '/access/verify-location', {
      method: 'POST',
      body: {
        lat: 23.7392,
        lng: 90.3948,
        acceptedTerms: true,
        termsVersion: '2026.2',
      },
    });
    assert.equal(gate.status, 200);
    assert.ok(gate.data.accessToken);
    const accessHeaders = { 'X-Access-Token': gate.data.accessToken };

    // 3. List all hospitals & verify sign-in is required for donor search
    const hospRes = await apiCall(app, '/hospitals', { headers: accessHeaders });
    assert.equal(hospRes.status, 200);
    assert.ok(hospRes.data.hospitals.length >= 45);
    const dmch = hospRes.data.hospitals.find((h) => h.name.includes('Dhaka Medical'));
    assert.ok(dmch);

    const unauthSearch = await apiCall(
      app,
      `/donors/search?hospitalId=${dmch.id}&radiusKm=15&bloodGroup=A%2B&eligibleOnly=true`,
      { headers: accessHeaders }
    );
    assert.equal(unauthSearch.status, 401);

    // Sign in as Nusrat before searching donors
    const loginReq = await apiCall(app, '/auth/login', {
      method: 'POST',
      headers: accessHeaders,
      body: { identifier: 'nusrat@roktohelp.demo', password: 'Demo@Rakto2026' },
    });
    assert.ok(loginReq.data.token);
    const authHeaders = { ...accessHeaders, Authorization: `Bearer ${loginReq.data.token}` };

    const searchRes = await apiCall(
      app,
      `/donors/search?hospitalId=${dmch.id}&radiusKm=15&bloodGroup=A%2B&eligibleOnly=true`,
      { headers: authHeaders }
    );
    assert.equal(searchRes.status, 200);
    assert.ok(searchRes.data.count > 0);
    for (const d of searchRes.data.donors) {
      assert.equal(d.contactHidden, true);
      assert.equal(d.phone, undefined);
      assert.equal(d.email, undefined);
      assert.equal(d.name, undefined);
      assert.equal(d.eligible, true);
    }

    // 4. Parse Bangla/English free-text request
    const parseRes = await apiCall(app, '/requests/parse-text', {
      method: 'POST',
      headers: accessHeaders,
      body: { text: 'Urgent O- 1 bag needed at Dhaka Medical College Hospital, call 01799887766' },
    });
    assert.equal(parseRes.data.parsed.bloodGroup, 'O-');
    assert.equal(parseRes.data.parsed.urgency, 'urgent');

    // 5. Publish request as signed-in requester -> alerts dispatched
    const createReqRes = await apiCall(app, '/requests', {
      method: 'POST',
      headers: authHeaders,
      body: {
        bloodGroup: 'O-',
        unitsNeeded: 1,
        urgency: 'critical',
        hospitalId: dmch.id,
        contactName: 'Nusrat Family',
        contactPhone: '+8801799887766',
        alertMode: 'best_n',
      },
    });
    assert.equal(createReqRes.status, 201);
    assert.ok(createReqRes.data.alertsDispatched.length > 0);
    const firstAlert = createReqRes.data.alertsDispatched[0];
    assert.ok(firstAlert.oneTapToken);

    // 6. Before accepting: requester tracking has NO accepted donor contact
    assert.equal(createReqRes.data.request.acceptedDonors.length, 0);

    // 7. Donor taps one-tap Accept link
    const acceptRes = await apiCall(app, `/alerts/token/${firstAlert.oneTapToken}/respond`, {
      method: 'POST',
      body: { decision: 'accept' },
    });
    assert.equal(acceptRes.status, 200);
    assert.equal(acceptRes.data.outcome, 'accepted');
    assert.equal(acceptRes.data.requesterContact.contactPhone, '+8801799887766');

    // 8. After accepting: requester tracking reveals ONLY accepted donor's contact
    const trackRes = await apiCall(app, `/requests/${createReqRes.data.request.id}/tracking`, {
      headers: { ...accessHeaders, Authorization: `Bearer ${loginReq.data.token}` },
    });
    assert.equal(trackRes.data.acceptedDonors.length, 1);
    assert.equal(trackRes.data.acceptedDonors[0].contactRevealed, true);
    assert.ok(trackRes.data.acceptedDonors[0].donorPhone);
    const donationId = trackRes.data.acceptedDonors[0].donationId;

    // 9. Duplicate request is blocked (FR-3.4)
    const dupRes = await apiCall(app, '/requests', {
      method: 'POST',
      headers: { ...accessHeaders, Authorization: `Bearer ${loginReq.data.token}` },
      body: {
        bloodGroup: 'O-',
        unitsNeeded: 1,
        urgency: 'critical',
        hospitalId: dmch.id,
        contactName: 'Nusrat Family',
        contactPhone: '+8801799887766',
      },
    });
    assert.equal(dupRes.status, 409);

    // 10. Two-sided confirmation completes donation
    const reqConfRes = await apiCall(app, `/donations/${donationId}/confirm`, {
      method: 'POST',
      headers: { ...accessHeaders, Authorization: `Bearer ${loginReq.data.token}` },
      body: { side: 'requester' },
    });
    assert.equal(reqConfRes.status, 200);
    assert.equal(reqConfRes.data.donation.status, 'pending');

    const donorToken = require('jsonwebtoken').sign(
      { typ: 'auth', sub: String(firstAlert.donorId), tv: 1 },
      process.env.JWT_SECRET || 'roktohelp-dev-jwt-secret-change-in-production'
    );
    const donorConfRes = await apiCall(app, `/donations/${donationId}/confirm`, {
      method: 'POST',
      headers: { ...accessHeaders, Authorization: `Bearer ${donorToken}` },
      body: { side: 'donor' },
    });
    assert.equal(donorConfRes.status, 200);
    assert.equal(donorConfRes.data.donation.status, 'confirmed');
  } finally {
    db.close();
  }
});

test('Email/Phone Registration, Email OTP, Privacy Toggles, Girls Shield, Notify, Leaderboard & 2-Warning Auto-Ban', async () => {
  const { app, db } = createApp(':memory:');
  try {
    const gate = await apiCall(app, '/access/verify-location', {
      method: 'POST',
      body: { lat: 23.7392, lng: 90.3948, acceptedTerms: true, termsVersion: '2026.2' },
    });
    const accessHeaders = { 'X-Access-Token': gate.data.accessToken };

    // 1. Registration without email must fail; registration with email only (no phone) must succeed
    const badReg = await apiCall(app, '/auth/register', {
      method: 'POST',
      headers: accessHeaders,
      body: { name: 'Test User', phone: '+8801712345601', password: 'Password123' },
    });
    assert.equal(badReg.status, 400);

    const emailOnlyReg = await apiCall(app, '/auth/register', {
      method: 'POST',
      headers: accessHeaders,
      body: { name: 'Email Only User', email: 'emailonly@bd.demo', password: 'Password123' },
    });
    assert.equal(emailOnlyReg.status, 201);
    assert.equal(emailOnlyReg.data.otpSentTo, 'email');

    // 2. Register female donor with email and phone -> Email OTP
    const femaleReg = await apiCall(app, '/auth/register', {
      method: 'POST',
      headers: accessHeaders,
      body: {
        name: 'Ayesha Siddika',
        email: 'ayesha@bd.demo',
        phone: '+8801712345602',
        password: 'Password123',
        donorProfile: { bloodGroup: 'O+', areaId: 10, gender: 'female', dateOfBirth: '1998-05-01', healthDeclared: true },
      },
    });
    assert.equal(femaleReg.status, 201);
    assert.equal(femaleReg.data.otpSentTo, 'email');
    assert.ok(femaleReg.data.devOtpPreview);

    const femaleVerify = await apiCall(app, '/auth/otp/verify', {
      method: 'POST',
      headers: accessHeaders,
      body: { target: 'ayesha@bd.demo', purpose: 'register', code: femaleReg.data.devOtpPreview },
    });
    assert.equal(femaleVerify.status, 200);
    assert.equal(femaleVerify.data.user.isVerifiedUser, true);

    // Female donor enables showPhone=true, but Girls' Privacy Shield still protects phone in search
    const femaleHeaders = { ...accessHeaders, Authorization: `Bearer ${femaleVerify.data.token}` };
    await apiCall(app, '/me/profile', {
      method: 'PATCH',
      headers: femaleHeaders,
      body: { showPhone: true, showEmail: true },
    });

    // 3. Male donor login & enable showPhone=true
    const maleLogin = await apiCall(app, '/auth/login', {
      method: 'POST',
      headers: accessHeaders,
      body: { identifier: 'tanvir@roktohelp.demo', password: 'Demo@Rakto2026' },
    });
    const maleHeaders = { ...accessHeaders, Authorization: `Bearer ${maleLogin.data.token}` };
    await apiCall(app, '/me/profile', {
      method: 'PATCH',
      headers: maleHeaders,
      body: { showPhone: true },
    });

    // Search as female user -> Tanvir's directPhone is visible, while as male searching Ayesha, Ayesha's phone is shielded
    const searchAsFemale = await apiCall(app, '/donors/search?lat=23.739&lng=90.395&radiusKm=25', { headers: femaleHeaders });
    const tanvir = searchAsFemale.data.donors.find((d) => d.donorId === maleLogin.data.user.id);
    assert.ok(tanvir);
    assert.equal(tanvir.directPhone, '+8801711000101');

    const searchAsMale = await apiCall(app, '/donors/search?lat=23.739&lng=90.395&radiusKm=50', { headers: maleHeaders });
    const ayesha = searchAsMale.data.donors.find((d) => d.donorId === femaleVerify.data.user.id);
    assert.ok(ayesha);
    assert.equal(ayesha.girlsPrivacyShield, true);
    assert.equal(ayesha.directPhone, undefined);

    // 4. Notify donor (Email + SMS)
    const notifyRes = await apiCall(app, `/donors/${ayesha.donorId}/notify`, {
      method: 'POST',
      headers: maleHeaders,
      body: { bloodGroup: 'O+' },
    });
    assert.equal(notifyRes.status, 200);
    assert.equal(notifyRes.data.notified, true);
    assert.deepEqual(notifyRes.data.channels, ['email', 'sms']);

    // 5. Leaderboard
    const lbRes = await apiCall(app, '/leaderboard', { headers: accessHeaders });
    assert.equal(lbRes.status, 200);
    assert.ok(lbRes.data.leaderboard.length > 0);

    // 6. Untrust 2-Warning Auto-Ban
    const warn1 = await apiCall(app, `/donors/${ayesha.donorId}/untrust`, {
      method: 'POST',
      headers: maleHeaders,
      body: { reason: 'No show' },
    });
    assert.equal(warn1.status, 200);
    assert.equal(warn1.data.warningsCount, 1);
    assert.equal(warn1.data.banned, false);

    // Second reporter (Nusrat) issues 2nd warning -> Auto-Ban
    const nusratLogin = await apiCall(app, '/auth/login', {
      method: 'POST',
      headers: accessHeaders,
      body: { identifier: 'nusrat@roktohelp.demo', password: 'Demo@Rakto2026' },
    });
    const warn2 = await apiCall(app, `/donors/${ayesha.donorId}/untrust`, {
      method: 'POST',
      headers: { ...accessHeaders, Authorization: `Bearer ${nusratLogin.data.token}` },
      body: { reason: 'No show again' },
    });
    assert.equal(warn2.status, 200);
    assert.equal(warn2.data.warningsCount, 2);
    assert.equal(warn2.data.banned, true);

    // Banned user cannot login
    const bannedLogin = await apiCall(app, '/auth/login', {
      method: 'POST',
      headers: accessHeaders,
      body: { identifier: 'ayesha@bd.demo', password: 'Password123' },
    });
    assert.equal(bannedLogin.status, 403);
  } finally {
    db.close();
  }
});

test('Direct Notify Cooldown (max 2 / 5 min), Encrypted Chat, Post-Donation Health Advice & SSE Auth', async () => {
  const { app, db } = createApp(':memory:');
  try {
    // 1. SSE /stream requires valid access token
    const noAuthStream = await apiCall(app, '/stream');
    assert.equal(noAuthStream.status, 401);

    const gate = await apiCall(app, '/access/verify-location', {
      method: 'POST',
      body: { lat: 23.7392, lng: 90.3948, acceptedTerms: true, termsVersion: '2026.2' },
    });
    const accessHeaders = { 'X-Access-Token': gate.data.accessToken };

    const reqLogin = await apiCall(app, '/auth/login', {
      method: 'POST',
      headers: accessHeaders,
      body: { identifier: 'farhana@roktohelp.demo', password: 'Demo@Rakto2026' },
    });
    const reqHeaders = { ...accessHeaders, Authorization: `Bearer ${reqLogin.data.token}` };

    const donorLogin = await apiCall(app, '/auth/login', {
      method: 'POST',
      headers: accessHeaders,
      body: { identifier: 'tanvir@roktohelp.demo', password: 'Demo@Rakto2026' },
    });
    const donorHeaders = { ...accessHeaders, Authorization: `Bearer ${donorLogin.data.token}` };

    const thirdLogin = await apiCall(app, '/auth/login', {
      method: 'POST',
      headers: accessHeaders,
      body: { identifier: 'nusrat@roktohelp.demo', password: 'Demo@Rakto2026' },
    });
    const thirdHeaders = { ...accessHeaders, Authorization: `Bearer ${thirdLogin.data.token}` };

    // 2. Direct notify cooldown: immediate 2nd attempt blocked (5 min cooldown); after 6m, 2nd succeeds; 3rd hits max 2/2
    const n1 = await apiCall(app, `/donors/${donorLogin.data.user.id}/notify`, {
      method: 'POST',
      headers: reqHeaders,
      body: { bloodGroup: 'O+' },
    });
    assert.equal(n1.status, 200);
    assert.equal(n1.data.attemptsUsed, 1);

    const nCooldown = await apiCall(app, `/donors/${donorLogin.data.user.id}/notify`, {
      method: 'POST',
      headers: reqHeaders,
      body: { bloodGroup: 'O+' },
    });
    assert.equal(nCooldown.status, 429);

    db.prepare("UPDATE direct_notify_logs SET created_at = datetime('now', '-6 minutes') WHERE requester_id = ?").run(
      reqLogin.data.user.id
    );

    const n2 = await apiCall(app, `/donors/${donorLogin.data.user.id}/notify`, {
      method: 'POST',
      headers: reqHeaders,
      body: { bloodGroup: 'O+' },
    });
    assert.equal(n2.status, 200);
    assert.equal(n2.data.attemptsUsed, 2);

    db.prepare("UPDATE direct_notify_logs SET created_at = datetime('now', '-6 minutes') WHERE requester_id = ?").run(
      reqLogin.data.user.id
    );

    const n3 = await apiCall(app, `/donors/${donorLogin.data.user.id}/notify`, {
      method: 'POST',
      headers: reqHeaders,
      body: { bloodGroup: 'O+' },
    });
    assert.equal(n3.status, 429);

    // 3. Create request & test Encrypted Chat before vs after accept
    const createRes = await apiCall(app, '/requests', {
      method: 'POST',
      headers: reqHeaders,
      body: {
        bloodGroup: 'O+',
        unitsNeeded: 1,
        urgency: 'urgent',
        hospitalId: 1,
        contactName: 'Farhana Family',
        contactPhone: '+8801711000202',
        selectedDonorIds: [donorLogin.data.user.id],
      },
    });
    assert.equal(createRes.status, 201);
    const alertId = createRes.data.alertsDispatched[0].alertId;

    // Chat blocked (403) before acceptance
    const chatBefore = await apiCall(app, `/chats/${alertId}/messages`, { headers: reqHeaders });
    assert.equal(chatBefore.status, 403);

    // Donor accepts alert
    const acceptRes = await apiCall(app, `/donor/alerts/${alertId}/respond`, {
      method: 'POST',
      headers: donorHeaders,
      body: { decision: 'accept' },
    });
    assert.equal(acceptRes.status, 200);

    const trackRes = await apiCall(app, `/requests/${createRes.data.request.id}/tracking`, { headers: reqHeaders });
    assert.equal(trackRes.status, 200);
    const donationId = trackRes.data.acceptedDonors[0].donationId;
    assert.ok(donationId);

    // Requester sends encrypted message
    const send1 = await apiCall(app, `/chats/${alertId}/messages`, {
      method: 'POST',
      headers: reqHeaders,
      body: { message: 'Please meet at DMCH Ward 4.' },
    });
    assert.equal(send1.status, 201);
    assert.equal(send1.data.message.senderRole, 'requester');

    // Stored ciphertext in SQLite must NOT contain plaintext
    const rawChat = db.prepare('SELECT ciphertext FROM chat_messages WHERE alert_id = ?').get(alertId);
    assert.ok(rawChat.ciphertext);
    assert.ok(!rawChat.ciphertext.includes('DMCH Ward 4'));

    // Donor reads decrypted message & replies
    const donorRead = await apiCall(app, `/chats/${alertId}/messages`, { headers: donorHeaders });
    assert.equal(donorRead.status, 200);
    assert.equal(donorRead.data.encryption, 'AES-256-GCM');
    assert.equal(donorRead.data.messages[0].text, 'Please meet at DMCH Ward 4.');
    assert.equal(donorRead.data.messages[0].isMine, false);

    // Unrelated user cannot access chat
    const thirdRead = await apiCall(app, `/chats/${alertId}/messages`, { headers: thirdHeaders });
    assert.equal(thirdRead.status, 403);

    // 4. Two-sided confirmation triggers Post-Donation Health & Recovery Advice email notification
    const c1 = await apiCall(app, `/donations/${donationId}/confirm`, {
      method: 'POST',
      headers: reqHeaders,
      body: { side: 'requester' },
    });
    assert.equal(c1.status, 200);

    const c2 = await apiCall(app, `/donations/${donationId}/confirm`, {
      method: 'POST',
      headers: donorHeaders,
      body: { side: 'donor' },
    });
    assert.equal(c2.status, 200);
    assert.equal(c2.data.donation.status, 'confirmed');

    const notifsRes = await apiCall(app, '/donor/notifications', { headers: donorHeaders });
    assert.equal(notifsRes.status, 200);
    const advice = notifsRes.data.notifications.find((n) => n.channel === 'email' && /Health/i.test(n.title));
    assert.ok(advice);
    assert.match(advice.body, /Hydration|Next Eligible Date/);
  } finally {
    db.close();
  }
});

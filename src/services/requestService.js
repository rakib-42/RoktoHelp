const jwt = require('jsonwebtoken');
const { BLOOD_GROUPS } = require('../config/raktolink');
const { encryptField, decryptField, hmacHash, sha256Hex, maskPhone } = require('../utils/crypto');
const { isValidCoord } = require('../utils/geo');
const { getJwtSecret } = require('../middleware/auth');
const { getSetting } = require('./settingsService');
const { logAudit } = require('./auditService');

/**
 * Free-text request parser (FR-9.3): supports optional external LLM API,
 * with deterministic Bangla/English/mixed fallback parser so it always works offline/free.
 */
async function parseFreeTextRequest(db, text) {
  const input = String(text || '').trim();
  if (!input) {
    return { parsed: {}, source: 'empty' };
  }

  // Optional LLM API path if user configures LLM_API_URL & LLM_API_KEY
  if (process.env.LLM_API_URL && process.env.LLM_API_KEY) {
    try {
      const resp = await fetch(process.env.LLM_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.LLM_API_KEY}`,
        },
        body: JSON.stringify({
          model: process.env.LLM_MODEL || 'gpt-4o-mini',
          messages: [
            {
              role: 'system',
              content:
                'Extract blood request fields as JSON: bloodGroup (A+,A-,B+,B-,AB+,AB-,O+,O-), unitsNeeded (number), urgency (critical|urgent|planned), hospitalQuery (string), contactName (string), contactPhone (string), note (string).',
            },
            { role: 'user', content: input },
          ],
          response_format: { type: 'json_object' },
        }),
      });
      if (resp.ok) {
        const json = await resp.json();
        const content = json.choices?.[0]?.message?.content;
        if (content) {
          return { parsed: JSON.parse(content), source: 'llm' };
        }
      }
    } catch {
      // Fall back cleanly to rule-based parser
    }
  }

  // Rule-based Bangla + English parser
  const upper = input.toUpperCase();
  let bloodGroup = null;
  const bgMatch = upper.match(/(?:^|[\s,(])(AB|A|B|O)\s*(POSITIVE|NEGATIVE|VE\+|VE-|[+-])(?=$|[\s,.)!])/);
  if (bgMatch) {
    const sign = bgMatch[2].includes('NEG') || bgMatch[2] === '-' ? '-' : '+';
    const candidate = `${bgMatch[1]}${sign}`;
    if (BLOOD_GROUPS.includes(candidate)) bloodGroup = candidate;
  } else if (/ও\s*নেগেটিভ|O\s*নেগেটিভ/i.test(input)) bloodGroup = 'O-';
  else if (/ও\s*পজিটিভ|O\s*পজিটিভ/i.test(input)) bloodGroup = 'O+';
  else if (/বি\s*পজিটিভ|B\s*পজিটিভ/i.test(input)) bloodGroup = 'B+';
  else if (/এ\s*পজিটিভ|A\s*পজিটিভ/i.test(input)) bloodGroup = 'A+';
  else if (/এবি\s*পজিটিভ|AB\s*পজিটিভ/i.test(input)) bloodGroup = 'AB+';

  const unitsMatch = input.match(/(\d+)\s*(bag|bags|unit|units|ব্যাগ|ইউনিট)/i);
  const unitsNeeded = unitsMatch ? Math.min(10, Math.max(1, Number(unitsMatch[1]))) : 1;

  let urgency = 'urgent';
  if (/critical|emergency|icu|ot|operation|জরুরি|অপারেশন|আইসিইউ|এক্ষুনি/i.test(input)) {
    urgency = 'critical';
  } else if (/planned|scheduled|tomorrow|আগামীকাল|নিয়মিত/i.test(input)) {
    urgency = 'planned';
  }

  const phoneMatch = input.match(/(\+?8801[3-9]\d{8}|01[3-9]\d{8})/);
  const contactPhone = phoneMatch ? phoneMatch[1] : '';

  const hospitals = db
    .prepare(
      `SELECT h.id, h.name, h.name_bn, a.name AS area_name, a.name_bn AS area_name_bn
       FROM hospitals h
       JOIN areas a ON a.id = h.area_id`
    )
    .all();

  let matchedHospital = null;
  let matchedBy = null;
  const lower = input.toLowerCase();

  const abbrRules = [
    { re: /\b(dmch|dhaka medical)\b|ঢামেক/i, match: 'Dhaka Medical' },
    { re: /\b(bsmmu|pg hospital)\b|পিজি/i, match: 'BSMMU' },
    { re: /\b(cmch|chattogram medical|chittagong medical)\b|চমেক/i, match: 'Chattogram Medical' },
    { re: /\b(rmch|rajshahi medical)\b|রামেক/i, match: 'Rajshahi Medical' },
    { re: /\b(somch|sylhet osmani|osmani medical)\b|ওসমানী/i, match: 'Osmani' },
    { re: /\b(kmch|khulna medical)\b|খুমেক/i, match: 'Khulna Medical' },
    { re: /\b(nicvd)\b|হৃদরোগ/i, match: 'NICVD' },
    { re: /\b(birdem)\b|বারডেম/i, match: 'BIRDEM' },
    { re: /\b(cmh)\b|সিএমএইচ/i, match: 'CMH' },
    { re: /\b(mitford|ssmc)\b|মিটফোর্ড/i, match: 'Mitford' },
  ];

  for (const rule of abbrRules) {
    if (rule.re.test(input)) {
      matchedHospital = hospitals.find((h) => h.name.includes(rule.match)) || null;
      if (matchedHospital) {
        matchedBy = 'abbreviation';
        break;
      }
    }
  }

  if (!matchedHospital) {
    for (const h of hospitals) {
      const tokens = h.name
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 3 && !['hospital', 'medical', 'college', 'limited', 'dhaka', 'general'].includes(w));
      if (lower.includes(h.name.toLowerCase()) || (h.name_bn && input.includes(h.name_bn)) || tokens.some((t) => lower.includes(t))) {
        matchedHospital = h;
        matchedBy = 'hospital_name';
        break;
      }
    }
  }

  // Landmark / Area fallback resolver when an unlisted clinic or neighborhood is mentioned
  if (!matchedHospital) {
    for (const h of hospitals) {
      const areaLower = (h.area_name || '').toLowerCase();
      if ((areaLower.length > 3 && lower.includes(areaLower)) || (h.area_name_bn && input.includes(h.area_name_bn))) {
        matchedHospital = h;
        matchedBy = 'landmark';
        break;
      }
    }
  }

  return {
    source: 'rule_fallback',
    parsed: {
      bloodGroup,
      unitsNeeded,
      urgency,
      hospitalId: matchedHospital ? matchedHospital.id : null,
      hospitalName: matchedHospital ? matchedHospital.name : null,
      matchedBy,
      contactPhone,
      note: input.slice(0, 240),
    },
  };
}

function resolveRequesterId(db, { user, guestOtpToken, contactName, contactPhone }) {
  if (user) {
    db.prepare('INSERT OR IGNORE INTO requesters (user_id) VALUES (?)').run(user.id);
    return user.id;
  }
  if (!guestOtpToken) {
    const err = new Error('Please log in or verify your phone/email via OTP before publishing a request (FR-1.4).');
    err.status = 401;
    throw err;
  }
  let decoded;
  try {
    decoded = jwt.verify(guestOtpToken, getJwtSecret());
  } catch {
    const err = new Error('Guest OTP verification expired. Please verify again.');
    err.status = 401;
    throw err;
  }
  if (decoded.typ !== 'guest_otp') {
    const err = new Error('Invalid guest verification token.');
    err.status = 401;
    throw err;
  }

  // Create or reuse lightweight verified guest requester account (PDF Section 4.1)
  const col = decoded.isEmail ? 'email_hash' : 'phone_hash';
  let guestUser = db.prepare(`SELECT id FROM users WHERE ${col} = ?`).get(decoded.targetHash);
  if (!guestUser) {
    const res = db
      .prepare(
        `INSERT INTO users (name_enc, name_masked, ${decoded.isEmail ? 'email_hash, email_enc, email_verified_at' : 'phone_hash, phone_enc, phone_verified_at'})
         VALUES (?, 'Guest Requester', ?, ?, datetime('now'))`
      )
      .run(
        encryptField(contactName || 'Guest Requester'),
        decoded.targetHash,
        encryptField(contactPhone || 'verified-guest')
      );
    guestUser = { id: Number(res.lastInsertRowid) };
    db.prepare('INSERT INTO requesters (user_id) VALUES (?)').run(guestUser.id);
  }
  return guestUser.id;
}

function createBloodRequest(db, { user, guestOtpToken, payload, ip }) {
  const {
    bloodGroup,
    unitsNeeded = 1,
    urgency = 'urgent',
    neededBy,
    hospitalId = null,
    lat,
    lng,
    locationLabel = null,
    contactName,
    contactPhone,
    note = '',
    alertMode = 'best_n',
    radiusKm = 5,
    maxRadiusKm = 50,
  } = payload;

  if (!BLOOD_GROUPS.includes(bloodGroup)) {
    const err = new Error('Valid blood group is required.');
    err.status = 400;
    throw err;
  }
  if (!contactName || !contactPhone) {
    const err = new Error('Contact person name and phone number are required.');
    err.status = 400;
    throw err;
  }

  let targetLat = Number(lat);
  let targetLng = Number(lng);
  let resolvedLabel = locationLabel;
  let resolvedHospitalId = hospitalId ? Number(hospitalId) : null;

  if (resolvedHospitalId) {
    const hosp = db.prepare('SELECT id, name, lat, lng FROM hospitals WHERE id = ?').get(resolvedHospitalId);
    if (!hosp) {
      const err = new Error('Selected hospital not found.');
      err.status = 404;
      throw err;
    }
    targetLat = hosp.lat;
    targetLng = hosp.lng;
    resolvedLabel = hosp.name;
  } else if (!isValidCoord(targetLat, targetLng)) {
    const err = new Error('Select a hospital or drop a valid pin on the map.');
    err.status = 400;
    throw err;
  }

  const requesterId = resolveRequesterId(db, { user, guestOtpToken, contactName, contactPhone });

  // Active request limit check (FR-3.5)
  const reqProfile = db.prepare('SELECT active_request_limit FROM requesters WHERE user_id = ?').get(requesterId);
  const limit = reqProfile ? reqProfile.active_request_limit : 3;
  const activeCount = db
    .prepare("SELECT COUNT(*) AS cnt FROM blood_requests WHERE requester_id = ? AND status = 'open'")
    .get(requesterId).cnt;
  if (activeCount >= limit) {
    const err = new Error(`Active request limit reached (${limit} open requests max).`);
    err.status = 429;
    throw err;
  }

  const responseWindows = getSetting(db, 'response_window_minutes') || { critical: 10, urgent: 30, planned: 120 };
  const windowMins = Number(responseWindows[urgency] || 30);
  const nextEsc = new Date(Date.now() + windowMins * 60000).toISOString();

  let neededByIso;
  if (neededBy) {
    const parsedDate = new Date(neededBy);
    if (Number.isNaN(parsedDate.getTime())) {
      const err = new Error('Please provide a valid scheduled date and time.');
      err.status = 400;
      throw err;
    }
    if (parsedDate.getTime() < Date.now() - 15 * 60000) {
      const err = new Error('Scheduled booking date cannot be in the past.');
      err.status = 400;
      throw err;
    }
    neededByIso = parsedDate.toISOString();
  } else {
    neededByIso = new Date(Date.now() + 8 * 3600000).toISOString();
  }

  // Duplicate detection (FR-3.4): same phone + hospital/location + blood group + date within 2 hours
  const fingerprint = sha256Hex(`${contactPhone.trim()}|${resolvedHospitalId || resolvedLabel || targetLat.toFixed(2)}|${bloodGroup}|${neededByIso.slice(0, 10)}`);
  const duplicate = db
    .prepare(
      `SELECT id FROM blood_requests
       WHERE request_fingerprint = ? AND status IN ('open', 'filled')
         AND created_at >= datetime('now', '-2 hours')
       LIMIT 1`
    )
    .get(fingerprint);

  if (duplicate) {
    const err = new Error(`Duplicate blood request detected (matches Request #${duplicate.id}).`);
    err.status = 409;
    err.existingRequestId = duplicate.id;
    throw err;
  }

  // Flag suspicious requests (FR-9.4): duplicate burst, high unit volume, or spammy text/URLs
  const recentSamePhone = db
    .prepare("SELECT COUNT(*) AS cnt FROM blood_requests WHERE request_fingerprint = ? AND created_at >= datetime('now', '-24 hours')")
    .get(fingerprint).cnt;
  const riskFlags = [];
  if (recentSamePhone >= 2) riskFlags.push('high_frequency_fingerprint');
  if (Number(unitsNeeded) >= 6) riskFlags.push('high_unit_volume');
  if (/https?:\/\/|bit\.ly|t\.me/i.test(String(note || ''))) riskFlags.push('suspicious_url');
  if (/(.)\1{6,}/.test(String(note || ''))) riskFlags.push('repeated_characters');

  const flagged = riskFlags.length > 0 ? 1 : 0;
  const flagReason = flagged ? `Flagged (${riskFlags.join(', ')})` : null;

  const res = db
    .prepare(`
      INSERT INTO blood_requests (
        requester_id, hospital_id, lat, lng, location_label, blood_group,
        units_needed, units_accepted, urgency, needed_by, contact_name, contact_phone_enc,
        note, alert_mode, current_radius_km, max_radius_km, escalation_step, next_escalation_at,
        status, flagged, flag_reason, request_fingerprint, published_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'open', ?, ?, ?, datetime('now'))
    `)
    .run(
      requesterId,
      resolvedHospitalId,
      targetLat,
      targetLng,
      resolvedLabel || 'Dropped Map Pin',
      bloodGroup,
      Math.max(1, Math.min(10, Number(unitsNeeded))),
      ['critical', 'urgent', 'planned'].includes(urgency) ? urgency : 'urgent',
      neededByIso,
      contactName.trim(),
      encryptField(contactPhone.trim()),
      String(note || '').slice(0, 500),
      ['best_n', 'selected', 'all_eligible'].includes(alertMode) ? alertMode : 'best_n',
      Math.max(1, Math.min(50, Number(radiusKm) || 5)),
      Math.max(5, Math.min(50, Number(maxRadiusKm) || 50)),
      nextEsc,
      flagged,
      flagReason,
      fingerprint
    );

  const requestId = Number(res.lastInsertRowid);
  logAudit(db, {
    actorId: requesterId,
    action: 'request.created',
    entityType: 'blood_requests',
    entityId: requestId,
    newValues: { bloodGroup, unitsNeeded, urgency, phoneMasked: maskPhone(contactPhone) },
    ip,
  });

  return db.prepare('SELECT * FROM blood_requests WHERE id = ?').get(requestId);
}

function getPublicOpenRequests(db) {
  return db
    .prepare(`
      SELECT r.id, r.hospital_id, r.lat, r.lng, r.location_label, r.blood_group,
             r.units_needed, r.units_accepted, r.urgency, r.needed_by,
             r.current_radius_km, r.status, r.published_at,
             h.name AS hospital_name, h.name_bn AS hospital_name_bn
      FROM blood_requests r
      LEFT JOIN hospitals h ON h.id = r.hospital_id
      WHERE r.status IN ('open', 'filled')
      ORDER BY CASE r.urgency WHEN 'critical' THEN 1 WHEN 'urgent' THEN 2 ELSE 3 END, r.id DESC
      LIMIT 25
    `)
    .all();
}

function getCalendarBookings(db, { month = null } = {}) {
  const validMonth = month && /^\d{4}-\d{2}$/.test(month) ? month : null;
  const rows = db
    .prepare(`
      SELECT r.id, r.hospital_id, r.location_label, r.blood_group,
             r.units_needed, r.units_accepted, r.urgency, r.needed_by, r.status,
             h.name AS hospital_name, h.name_bn AS hospital_name_bn
      FROM blood_requests r
      LEFT JOIN hospitals h ON h.id = r.hospital_id
      WHERE r.status IN ('open', 'filled')
        ${validMonth ? "AND substr(r.needed_by, 1, 7) = ?" : ''}
      ORDER BY r.needed_by ASC, r.id DESC
      LIMIT 200
    `)
    .all(...(validMonth ? [validMonth] : []));

  const byDate = {};
  const bookings = rows.map((r) => {
    const dateKey = String(r.needed_by || '').slice(0, 10);
    const item = {
      id: r.id,
      bloodGroup: r.blood_group,
      unitsNeeded: r.units_needed,
      unitsAccepted: r.units_accepted,
      urgency: r.urgency,
      neededBy: r.needed_by,
      date: dateKey,
      locationLabel: r.hospital_name || r.location_label,
      status: r.status,
    };
    if (dateKey) {
      if (!byDate[dateKey]) byDate[dateKey] = [];
      byDate[dateKey].push(item);
    }
    return item;
  });

  return { month: validMonth, bookings, byDate };
}

function getRequestTracking(db, requestId, user) {
  const reqRow = db
    .prepare(`
      SELECT r.*, h.name AS hospital_name, h.name_bn AS hospital_name_bn
      FROM blood_requests r
      LEFT JOIN hospitals h ON h.id = r.hospital_id
      WHERE r.id = ?
    `)
    .get(requestId);

  if (!reqRow) {
    const err = new Error('Blood request not found.');
    err.status = 404;
    throw err;
  }

  const isOwner = user && (user.id === reqRow.requester_id || user.roles.admin);
  const alerts = db
    .prepare(`
      SELECT ra.id AS alert_id, ra.donor_id, ra.batch_no, ra.radius_km, ra.status,
             ra.sent_at, ra.viewed_at, ra.responded_at,
             d.blood_group, d.verification_level,
             u.name_enc, u.phone_enc,
             don.id AS donation_id, don.status AS donation_status,
             don.donor_confirmed_at, don.requester_confirmed_at
      FROM request_alerts ra
      JOIN donors d ON d.user_id = ra.donor_id
      JOIN users u ON u.id = ra.donor_id
      LEFT JOIN donations don ON don.alert_id = ra.id
      WHERE ra.request_id = ?
      ORDER BY ra.batch_no ASC, ra.rank_position ASC
    `)
    .all(requestId);

  const summary = {
    alerted: alerts.length,
    viewed: alerts.filter((a) => ['viewed', 'accepted', 'declined'].includes(a.status)).length,
    accepted: alerts.filter((a) => a.status === 'accepted').length,
    declined: alerts.filter((a) => a.status === 'declined').length,
    waiting: alerts.filter((a) => ['queued', 'sent', 'viewed'].includes(a.status)).length,
  };

  // FR-6.5 Contact Reveal Gate: donor name & phone revealed ONLY after acceptance AND ONLY to owner
  const acceptedDonors = alerts
    .filter((a) => a.status === 'accepted')
    .map((a) => ({
      alertId: a.alert_id,
      donorRef: `Donor #${1000 + a.donor_id}`,
      bloodGroup: a.blood_group,
      verificationLevel: a.verification_level,
      respondedAt: a.responded_at,
      donationId: a.donation_id,
      donationStatus: a.donation_status,
      donorConfirmedAt: a.donor_confirmed_at,
      requesterConfirmedAt: a.requester_confirmed_at,
      ...(isOwner
        ? {
            contactRevealed: true,
            donorName: decryptField(a.name_enc),
            donorPhone: decryptField(a.phone_enc),
          }
        : {
            contactRevealed: false,
          }),
    }));

  return {
    id: reqRow.id,
    bloodGroup: reqRow.blood_group,
    unitsNeeded: reqRow.units_needed,
    unitsAccepted: reqRow.units_accepted,
    urgency: reqRow.urgency,
    neededBy: reqRow.needed_by,
    locationLabel: reqRow.hospital_name || reqRow.location_label,
    lat: reqRow.lat,
    lng: reqRow.lng,
    currentRadiusKm: reqRow.current_radius_km,
    maxRadiusKm: reqRow.max_radius_km,
    nextEscalationAt: reqRow.next_escalation_at,
    status: reqRow.status,
    alertMode: reqRow.alert_mode,
    isOwner,
    summary,
    acceptedDonors,
  };
}

function updateRequestLifecycle(db, requestId, userId, action, updates = {}, ip = null) {
  const row = db.prepare('SELECT * FROM blood_requests WHERE id = ?').get(requestId);
  if (!row) {
    const err = new Error('Blood request not found.');
    err.status = 404;
    throw err;
  }
  if (row.requester_id !== userId) {
    const err = new Error('Only the requester can modify this request.');
    err.status = 403;
    throw err;
  }

  if (action === 'cancel') {
    db.prepare("UPDATE blood_requests SET status = 'cancelled', closed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(requestId);
    db.prepare("UPDATE request_alerts SET status = 'closed' WHERE request_id = ? AND status IN ('queued','sent','viewed')").run(requestId);
  } else if (action === 'extend') {
    const extraHours = Math.max(1, Math.min(48, Number(updates.extraHours) || 4));
    const base = new Date(Math.max(Date.now(), new Date(row.needed_by).getTime()));
    const nextNeededBy = new Date(base.getTime() + extraHours * 3600000).toISOString();
    db.prepare("UPDATE blood_requests SET needed_by = ?, status = CASE WHEN status = 'expired' THEN 'open' ELSE status END, updated_at = datetime('now') WHERE id = ?").run(nextNeededBy, requestId);
  } else if (action === 'fulfill') {
    db.prepare("UPDATE blood_requests SET status = 'completed', closed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(requestId);
    db.prepare("UPDATE request_alerts SET status = 'closed' WHERE request_id = ? AND status IN ('queued','sent','viewed')").run(requestId);
  }

  logAudit(db, { actorId: userId, action: `request.${action}`, entityType: 'blood_requests', entityId: requestId, ip });
  return db.prepare('SELECT * FROM blood_requests WHERE id = ?').get(requestId);
}

module.exports = {
  parseFreeTextRequest,
  createBloodRequest,
  getPublicOpenRequests,
  getCalendarBookings,
  getRequestTracking,
  updateRequestLifecycle,
};

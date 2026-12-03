const { COMPATIBLE_DONORS_FOR_RECIPIENT } = require('../config/roktohelp');
const { withTransaction } = require('../db');
const { generateSecureToken, hmacRawToken, decryptField } = require('../utils/crypto');
const { haversineKm } = require('../utils/geo');
const { getSetting } = require('./settingsService');
const { evaluateDonorEligibility } = require('./eligibilityService');
const { searchDonors, selectSmartBatch } = require('./matchingService');
const { logAudit } = require('./auditService');

function appendAlertEvent(db, alertId, eventType, channel = 'in_app', detail = null) {
  const row = db.prepare('SELECT COALESCE(MAX(seq_no), 0) AS max_seq FROM alert_events WHERE alert_id = ?').get(alertId);
  db.prepare(`
    INSERT INTO alert_events (alert_id, seq_no, event_type, channel, detail)
    VALUES (?, ?, ?, ?, ?)
  `).run(alertId, Number(row.max_seq) + 1, eventType, channel, detail);
}

function dispatchAlertsForRequest(db, requestRow, { batchNo = 1, selectedDonorIds = null } = {}) {
  const responseWindows = getSetting(db, 'response_window_minutes') || { critical: 10, urgent: 30, planned: 120 };
  const windowMins = Number(responseWindows[requestRow.urgency] || 30);
  const dailyLimit = Number(getSetting(db, 'per_donor_daily_alert_limit') || 3);
  const selectAllCap = Number(getSetting(db, 'select_all_cap') || 30);

  const candidates = searchDonors(db, {
    lat: requestRow.lat,
    lng: requestRow.lng,
    radiusKm: requestRow.current_radius_km,
    bloodGroup: requestRow.blood_group,
    includeCompatible: true,
    eligibleOnly: true,
    urgency: requestRow.urgency,
    excludeRequestId: requestRow.id,
  });

  // Enforce per-donor daily alert limit to avoid donor fatigue
  const filtered = candidates.filter((c) => {
    const countToday = db
      .prepare("SELECT COUNT(*) AS cnt FROM request_alerts WHERE donor_id = ? AND sent_at >= datetime('now', '-24 hours')")
      .get(c.donorId).cnt;
    return countToday < dailyLimit;
  });

  let batch = [];
  if (requestRow.alert_mode === 'selected' && Array.isArray(selectedDonorIds) && selectedDonorIds.length > 0) {
    const wanted = new Set(selectedDonorIds.map(Number));
    batch = filtered.filter((c) => wanted.has(c.donorId)).slice(0, selectAllCap);
  } else {
    const remainingNeeded = Math.max(1, requestRow.units_needed - requestRow.units_accepted);
    batch = selectSmartBatch(filtered, remainingNeeded, requestRow.alert_mode, selectAllCap);
  }

  const deadlineIso = new Date(Date.now() + windowMins * 60000).toISOString();
  const tokenExpiresIso = new Date(Math.max(Date.now() + 2 * 3600000, new Date(requestRow.needed_by).getTime())).toISOString();
  const createdAlerts = [];

  withTransaction(db, () => {
    batch.forEach((donor, idx) => {
      const rawToken = generateSecureToken(24);
      const tokenHash = hmacRawToken(rawToken);
      const ins = db
        .prepare(`
          INSERT OR IGNORE INTO request_alerts (
            request_id, donor_id, batch_no, radius_km, rank_position,
            predicted_probability, status, sent_at, response_deadline, token_hash, token_expires_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'sent', datetime('now'), ?, ?, ?)
        `)
        .run(
          requestRow.id,
          donor.donorId,
          batchNo,
          requestRow.current_radius_km,
          idx + 1,
          donor.predictedProbability,
          deadlineIso,
          tokenHash,
          tokenExpiresIso
        );

      if (ins.changes > 0) {
        const alertId = Number(ins.lastInsertRowid);
        appendAlertEvent(db, alertId, 'sent', 'in_app', `Batch ${batchNo}, radius ${requestRow.current_radius_km} km`);
        db.prepare('UPDATE donors SET alerts_received = alerts_received + 1 WHERE user_id = ?').run(donor.donorId);
        db.prepare(`
          INSERT INTO notifications (user_id, type, channel, request_id, alert_id, title, body)
          VALUES (?, 'alert', 'in_app', ?, ?, ?, ?)
        `).run(
          donor.donorId,
          requestRow.id,
          alertId,
          `${requestRow.urgency.toUpperCase()}: ${requestRow.blood_group} blood needed`,
          `${requestRow.location_label || 'Hospital'} (${donor.distanceKm} km away). One-tap link token: ${rawToken}`
        );
        createdAlerts.push({
          alertId,
          donorId: donor.donorId,
          donorRef: donor.donorRef,
          distanceKm: donor.distanceKm,
          ...(process.env.NODE_ENV !== 'production' ? { oneTapToken: rawToken } : {}),
        });
      }
    });
  });

  return createdAlerts;
}

function getAlertContextByToken(db, rawToken) {
  const tokenHash = hmacRawToken(rawToken);
  const alert = db
    .prepare(`
      SELECT ra.*, r.blood_group, r.units_needed, r.units_accepted, r.urgency, r.needed_by,
             r.location_label, r.lat, r.lng, r.status AS request_status, r.note,
             r.contact_name, r.contact_phone_enc,
             h.name AS hospital_name, h.name_bn AS hospital_name_bn, h.address AS hospital_address,
             d.lat_fuzzed, d.lng_fuzzed
      FROM request_alerts ra
      JOIN blood_requests r ON r.id = ra.request_id
      JOIN donors d ON d.user_id = ra.donor_id
      LEFT JOIN hospitals h ON h.id = r.hospital_id
      WHERE ra.token_hash = ?
    `)
    .get(tokenHash);

  if (!alert) {
    const err = new Error('Alert link is invalid.');
    err.status = 404;
    throw err;
  }
  if (new Date(alert.token_expires_at).getTime() < Date.now()) {
    const err = new Error('This alert link has expired.');
    err.status = 410;
    throw err;
  }

  if (alert.status === 'sent') {
    db.prepare("UPDATE request_alerts SET status = 'viewed', viewed_at = datetime('now') WHERE id = ?").run(alert.id);
    appendAlertEvent(db, alert.id, 'viewed', 'in_app');
    alert.status = 'viewed';
  }

  const distanceKm = Number(haversineKm(alert.lat_fuzzed, alert.lng_fuzzed, alert.lat, alert.lng).toFixed(1));
  const isAccepted = alert.status === 'accepted';

  return {
    alertId: alert.id,
    requestId: alert.request_id,
    status: alert.status,
    requestStatus: alert.request_status,
    bloodGroup: alert.blood_group,
    urgency: alert.urgency,
    unitsNeeded: alert.units_needed,
    unitsAccepted: alert.units_accepted,
    unitsRemaining: Math.max(0, alert.units_needed - alert.units_accepted),
    neededBy: alert.needed_by,
    hospitalName: alert.hospital_name || alert.location_label,
    hospitalNameBn: alert.hospital_name_bn,
    hospitalAddress: isAccepted ? alert.hospital_address : null,
    distanceKm,
    note: alert.note,
    // Contact details revealed ONLY after donor accepts (FR-6.5)
    requesterContact: isAccepted
      ? {
          contactName: alert.contact_name,
          contactPhone: decryptField(alert.contact_phone_enc),
        }
      : null,
  };
}

function respondToAlert(db, { rawToken = null, alertId = null, donorId = null, decision, ip = null }) {
  if (!['accept', 'decline'].includes(decision)) {
    const err = new Error('Decision must be accept or decline.');
    err.status = 400;
    throw err;
  }

  let alert;
  if (rawToken) {
    alert = db.prepare('SELECT * FROM request_alerts WHERE token_hash = ?').get(hmacRawToken(rawToken));
  } else if (alertId && donorId) {
    alert = db.prepare('SELECT * FROM request_alerts WHERE id = ? AND donor_id = ?').get(alertId, donorId);
  }

  if (!alert) {
    const err = new Error('Alert not found.');
    err.status = 404;
    throw err;
  }
  if (rawToken && new Date(alert.token_expires_at).getTime() < Date.now()) {
    const err = new Error('Alert token expired.');
    err.status = 410;
    throw err;
  }
  if (!['queued', 'sent', 'viewed'].includes(alert.status)) {
    const err = new Error(`This alert was already marked "${alert.status}".`);
    err.status = 409;
    throw err;
  }

  const result = withTransaction(db, () => {
    const reqRow = db.prepare('SELECT * FROM blood_requests WHERE id = ?').get(alert.request_id);
    if (!reqRow || reqRow.status !== 'open' || reqRow.units_accepted >= reqRow.units_needed) {
      db.prepare("UPDATE request_alerts SET status = 'closed', responded_at = datetime('now') WHERE id = ?").run(alert.id);
      return { outcome: 'already_filled', message: 'This blood request is already filled or closed. Thank you for responding.' };
    }

    if (decision === 'decline') {
      db.prepare("UPDATE request_alerts SET status = 'declined', responded_at = datetime('now') WHERE id = ?").run(alert.id);
      appendAlertEvent(db, alert.id, 'declined', 'in_app', 'Explicit decline (no penalty)');
      db.prepare('UPDATE donors SET alerts_responded = alerts_responded + 1 WHERE user_id = ?').run(alert.donor_id);
      logAudit(db, { actorId: alert.donor_id, action: 'alert.declined', entityType: 'request_alerts', entityId: alert.id, ip });
      return { outcome: 'declined', message: 'You declined this alert. There is zero penalty for declining.' };
    }

    // Accept path — atomic inside BEGIN IMMEDIATE transaction (prevents double-filling last slot)
    return completeAlertAcceptance(db, {
      alertId: alert.id,
      reqRow,
      donorId: alert.donor_id,
      ip,
      eventDetail: 'Donor accepted; contact revealed',
    });
  });

  return result;
}

/**
 * Shared atomic acceptance helper for both alert-response and direct home-page request selection.
 * Must be called inside `withTransaction`.
 */
function completeAlertAcceptance(db, { alertId, reqRow, donorId, ip = null, eventDetail = 'Donor accepted; contact revealed' }) {
  db.prepare("UPDATE request_alerts SET status = 'accepted', responded_at = datetime('now') WHERE id = ?").run(alertId);
  appendAlertEvent(db, alertId, 'accepted', 'in_app', eventDetail);
  db.prepare('UPDATE donors SET alerts_responded = alerts_responded + 1 WHERE user_id = ?').run(donorId);

  const newAccepted = reqRow.units_accepted + 1;
  const isNowFilled = newAccepted >= reqRow.units_needed;
  db.prepare(
    `UPDATE blood_requests
     SET units_accepted = ?, status = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(newAccepted, isNowFilled ? 'filled' : 'open', reqRow.id);

  db.prepare(`
    INSERT OR IGNORE INTO donations (alert_id, request_id, donor_id, status)
    VALUES (?, ?, ?, 'pending')
  `).run(alertId, reqRow.id, donorId);

  if (isNowFilled) {
    db.prepare(
      "UPDATE request_alerts SET status = 'closed' WHERE request_id = ? AND id != ? AND status IN ('queued','sent','viewed')"
    ).run(reqRow.id, alertId);
  }

  logAudit(db, { actorId: donorId, action: 'alert.accepted', entityType: 'request_alerts', entityId: alertId, ip });

  const hosp = reqRow.hospital_id
    ? db.prepare('SELECT name, address, phone, help_desk_phone, blood_bank_phone FROM hospitals WHERE id = ?').get(reqRow.hospital_id)
    : null;

  return {
    outcome: 'accepted',
    alertId,
    requestId: reqRow.id,
    filled: isNowFilled,
    hospitalName: hosp?.name || reqRow.location_label,
    requesterContact: {
      contactName: reqRow.contact_name,
      contactPhone: decryptField(reqRow.contact_phone_enc),
    },
    arrivalChecklist: [
      `Destination: ${hosp?.name || reqRow.location_label}${hosp?.address ? ` (${hosp.address})` : ''}`,
      hosp?.blood_bank_phone ? `Hospital Blood Bank: ${hosp.blood_bank_phone}` : null,
      reqRow.note ? `Ward / Patient Note: ${reqRow.note}` : null,
      'Drink 2 glasses of water and eat a light meal before leaving.',
      'Carry a valid photo ID and confirm cross-matching at the hospital blood bank.',
    ].filter(Boolean),
  };
}

/**
 * Allows a signed-in donor to directly select an open blood request on the home page to donate.
 */
function acceptOpenRequestAsDonor(db, { requestId, donorId, ip = null }) {
  const donor = db.prepare('SELECT * FROM donors WHERE user_id = ?').get(donorId);
  if (!donor) {
    const err = new Error('Donor profile is required to donate.');
    err.status = 403;
    throw err;
  }

  const reqCheck = db.prepare('SELECT * FROM blood_requests WHERE id = ?').get(requestId);
  if (!reqCheck) {
    const err = new Error('Blood request not found.');
    err.status = 404;
    throw err;
  }
  if (reqCheck.requester_id === donorId) {
    const err = new Error('You cannot donate to your own blood request.');
    err.status = 400;
    throw err;
  }

  const compatibleDonors = COMPATIBLE_DONORS_FOR_RECIPIENT[reqCheck.blood_group] || [];
  if (!compatibleDonors.includes(donor.blood_group)) {
    const err = new Error(
      `Your blood group (${donor.blood_group}) is not compatible with ${reqCheck.blood_group}. Compatible donor groups: ${compatibleDonors.join(', ')}.`
    );
    err.status = 400;
    throw err;
  }

  const elig = evaluateDonorEligibility(db, donor);
  if (!elig.eligible) {
    const err = new Error(`You are currently not eligible to donate: ${elig.reasons.join('; ')}.`);
    err.status = 400;
    throw err;
  }

  return withTransaction(db, () => {
    const reqRow = db.prepare('SELECT * FROM blood_requests WHERE id = ?').get(requestId);
    if (!reqRow || reqRow.status !== 'open' || reqRow.units_accepted >= reqRow.units_needed) {
      return {
        outcome: 'already_filled',
        message: 'This blood request is already filled or closed. Thank you for offering to donate.',
      };
    }

    let alert = db.prepare('SELECT * FROM request_alerts WHERE request_id = ? AND donor_id = ?').get(requestId, donorId);
    if (alert) {
      if (alert.status === 'accepted') {
        const err = new Error('You have already accepted this blood request.');
        err.status = 409;
        throw err;
      }
    } else {
      const rawToken = generateSecureToken(24);
      const tokenHash = hmacRawToken(rawToken);
      const insertInfo = db
        .prepare(
          `INSERT INTO request_alerts (
             request_id, donor_id, batch_no, radius_km, rank_position,
             status, sent_at, response_deadline, token_hash, token_expires_at
           ) VALUES (?, ?, 1, ?, 1, 'sent', datetime('now'), datetime('now', '+2 hours'), ?, datetime('now', '+2 hours'))`
        )
        .run(requestId, donorId, reqRow.current_radius_km || 5, tokenHash);
      alert = { id: Number(insertInfo.lastInsertRowid) };
      appendAlertEvent(db, alert.id, 'sent', 'in_app', 'Donor selected open request from home page');
    }

    return completeAlertAcceptance(db, {
      alertId: alert.id,
      reqRow,
      donorId,
      ip,
      eventDetail: 'Donor selected blood request on home page; contact revealed',
    });
  });
}

function getDonorAlertsInbox(db, donorId) {
  return db
    .prepare(`
      SELECT ra.id AS alert_id, ra.request_id, ra.batch_no, ra.radius_km, ra.status,
             ra.sent_at, ra.response_deadline, ra.responded_at,
             r.blood_group, r.urgency, r.units_needed, r.units_accepted, r.needed_by,
             r.location_label, r.note, r.contact_name, r.contact_phone_enc,
             h.name AS hospital_name, h.name_bn AS hospital_name_bn,
             don.id AS donation_id, don.status AS donation_status,
             don.donor_confirmed_at, don.requester_confirmed_at
      FROM request_alerts ra
      JOIN blood_requests r ON r.id = ra.request_id
      LEFT JOIN hospitals h ON h.id = r.hospital_id
      LEFT JOIN donations don ON don.alert_id = ra.id
      WHERE ra.donor_id = ?
      ORDER BY ra.id DESC
      LIMIT 30
    `)
    .all(donorId)
    .map((a) => ({
      alertId: a.alert_id,
      requestId: a.request_id,
      batchNo: a.batch_no,
      radiusKm: a.radius_km,
      status: a.status,
      sentAt: a.sent_at,
      responseDeadline: a.response_deadline,
      bloodGroup: a.blood_group,
      urgency: a.urgency,
      unitsNeeded: a.units_needed,
      unitsAccepted: a.units_accepted,
      neededBy: a.needed_by,
      hospitalName: a.hospital_name || a.location_label,
      hospitalNameBn: a.hospital_name_bn,
      note: a.note,
      donationId: a.donation_id,
      donationStatus: a.donation_status,
      donorConfirmedAt: a.donor_confirmed_at,
      requesterConfirmedAt: a.requester_confirmed_at,
      requesterContact:
        a.status === 'accepted'
          ? { contactName: a.contact_name, contactPhone: decryptField(a.contact_phone_enc) }
          : null,
    }));
}

/**
 * Escalation & Expiry scheduler sweep (FR-6.4 & Section 3.4).
 */
function processEscalationsAndExpiries(db) {
  // 1. Expire requests past needed_by
  const expired = db
    .prepare(
      `UPDATE blood_requests
       SET status = 'expired', closed_at = datetime('now'), updated_at = datetime('now')
       WHERE status = 'open' AND needed_by < datetime('now')`
    )
    .run();

  if (expired.changes > 0) {
    db.prepare(
      `UPDATE request_alerts SET status = 'closed'
       WHERE status IN ('queued','sent','viewed')
         AND request_id IN (SELECT id FROM blood_requests WHERE status = 'expired')`
    ).run();
  }

  // 2. Escalate open requests whose window elapsed
  const steps = getSetting(db, 'escalation_steps_km') || [5, 10, 20, 35, 50];
  const responseWindows = getSetting(db, 'response_window_minutes') || { critical: 10, urgent: 30, planned: 120 };
  const dueRequests = db
    .prepare(
      `SELECT * FROM blood_requests
       WHERE status = 'open' AND units_accepted < units_needed
         AND next_escalation_at IS NOT NULL AND next_escalation_at <= datetime('now')`
    )
    .all();

  let escalatedCount = 0;
  for (const r of dueRequests) {
    const nextRadius = steps.find((s) => s > r.current_radius_km && s <= r.max_radius_km);
    if (!nextRadius) continue;

    const nextStep = r.escalation_step + 1;
    const windowMins = Number(responseWindows[r.urgency] || 30);
    const nextEscAt = new Date(Date.now() + windowMins * 60000).toISOString();

    db.prepare(
      `UPDATE blood_requests
       SET current_radius_km = ?, escalation_step = ?, next_escalation_at = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextRadius, nextStep, nextEscAt, r.id);

    const updated = db.prepare('SELECT * FROM blood_requests WHERE id = ?').get(r.id);
    dispatchAlertsForRequest(db, updated, { batchNo: nextStep + 1 });
    logAudit(db, {
      actorId: null,
      action: 'request.escalated',
      entityType: 'blood_requests',
      entityId: r.id,
      newValues: { radiusKm: nextRadius, batchNo: nextStep + 1 },
    });
    escalatedCount += 1;
  }

  return { expiredCount: expired.changes, escalatedCount };
}

/**
 * Direct notification to a nearby donor when a signed-in blood finder clicks "Notify"
 * Sends Email + SMS notification stubs and records in notifications table.
 */
function notifySingleDonor(db, { requesterUserId, donorId, hospitalId = null, bloodGroup = null, message = null, ip = null }) {
  const donor = db
    .prepare(`
      SELECT d.user_id, d.blood_group, u.status, u.email_enc, u.phone_enc
      FROM donors d JOIN users u ON u.id = d.user_id
      WHERE d.user_id = ?
    `)
    .get(donorId);
  if (!donor || donor.status !== 'active') {
    const err = new Error('Donor not found or inactive.');
    err.status = 404;
    throw err;
  }

  // Enforce 5-minute cooldown & 2 max times per requester-donor pair
  const recentLogs = db
    .prepare(`
      SELECT id, created_at
      FROM direct_notify_logs
      WHERE requester_id = ? AND donor_id = ?
      ORDER BY id DESC
    `)
    .all(requesterUserId, donorId);

  if (recentLogs.length >= 2) {
    const err = new Error('Maximum notification limit reached (2/2) for this donor.');
    err.status = 429;
    throw err;
  }

  if (recentLogs.length > 0) {
    const lastMs = new Date(`${recentLogs[0].created_at.replace(' ', 'T')}Z`).getTime();
    const cooldownMs = 5 * 60 * 1000;
    const elapsedMs = Date.now() - lastMs;
    if (Number.isFinite(lastMs) && elapsedMs < cooldownMs) {
      const remainSec = Math.ceil((cooldownMs - elapsedMs) / 1000);
      const mins = Math.floor(remainSec / 60);
      const secs = remainSec % 60;
      const err = new Error(`Cooldown active: please wait ${mins}m ${secs}s before sending another SMS/Email (5 min cooldown, max 2 times).`);
      err.status = 429;
      throw err;
    }
  }

  let hospitalName = 'Nearby Hospital';
  if (hospitalId) {
    const h = db.prepare('SELECT name FROM hospitals WHERE id = ?').get(Number(hospitalId));
    if (h) hospitalName = h.name;
  }

  const requester = db.prepare('SELECT name_masked FROM users WHERE id = ?').get(requesterUserId);
  const bgLabel = bloodGroup || donor.blood_group;
  const title = `Urgent ${bgLabel} Blood Need near ${hospitalName}`;
  const body = message
    ? String(message).slice(0, 300)
    : `${requester ? requester.name_masked : 'A verified user'} is looking for ${bgLabel} blood near ${hospitalName}. Please check your Donor Hub to respond.`;

  withTransaction(db, () => {
    db.prepare(`
      INSERT INTO direct_notify_logs (requester_id, donor_id, hospital_id, blood_group)
      VALUES (?, ?, ?, ?)
    `).run(requesterUserId, donorId, hospitalId ? Number(hospitalId) : null, bgLabel);

    db.prepare(`
      INSERT INTO notifications (user_id, type, channel, title, body)
      VALUES (?, 'alert', 'email', ?, ?)
    `).run(donorId, title, body);

    db.prepare(`
      INSERT INTO notifications (user_id, type, channel, title, body)
      VALUES (?, 'alert', 'sms', ?, ?)
    `).run(donorId, title, body);

    db.prepare('UPDATE donors SET alerts_received = alerts_received + 1 WHERE user_id = ?').run(donorId);
  });

  const attemptsUsed = recentLogs.length + 1;

  logAudit(db, {
    actorId: requesterUserId,
    action: 'donor.notified_direct',
    entityType: 'donors',
    entityId: donorId,
    newValues: { hospitalName, bloodGroup: bgLabel, channels: ['email', 'sms'], attemptsUsed },
    ip,
  });

  return {
    notified: true,
    donorId,
    donorRef: `Donor #${1000 + donorId}`,
    channels: ['email', 'sms'],
    hospitalName,
    attemptsUsed,
    maxAttempts: 2,
    cooldownMinutes: 5,
    message: `Email & SMS notification queued for Donor #${1000 + donorId} (${attemptsUsed}/2 used, 5 min cooldown).`,
  };
}

module.exports = {
  dispatchAlertsForRequest,
  getAlertContextByToken,
  respondToAlert,
  acceptOpenRequestAsDonor,
  getDonorAlertsInbox,
  processEscalationsAndExpiries,
  notifySingleDonor,
};

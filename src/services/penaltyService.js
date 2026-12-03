const { withTransaction } = require('../db');
const { getSetting } = require('./settingsService');
const { logAudit } = require('./auditService');

/**
 * Scheduled sweep for unanswered alerts on open requests (FR-7.1..FR-7.3).
 * Explicit declines are NEVER penalized.
 */
function sweepNoResponses(db) {
  const marked = db
    .prepare(`
      UPDATE request_alerts
      SET status = 'no_response'
      WHERE status IN ('sent', 'viewed')
        AND response_deadline < datetime('now')
        AND request_id IN (SELECT id FROM blood_requests WHERE status = 'open')
    `)
    .run();

  const thresholds = getSetting(db, 'no_response_thresholds') || {
    warning: 3,
    timeout_7d: 5,
    timeout_30d: 8,
    no_show_weight: 2,
  };

  if (marked.changes > 0) {
    const donors = db
      .prepare(`
        SELECT d.user_id, d.no_shows,
               (SELECT COUNT(*) FROM request_alerts ra WHERE ra.donor_id = d.user_id AND ra.status = 'no_response') AS missed
        FROM donors d
      `)
      .all();

    for (const d of donors) {
      const score = d.missed + d.no_shows * Number(thresholds.no_show_weight || 2);
      const hasActive = db
        .prepare("SELECT id FROM penalties WHERE donor_id = ? AND (ends_at IS NULL OR ends_at > datetime('now'))")
        .get(d.user_id);
      if (hasActive) continue;

      if (score >= thresholds.timeout_30d) {
        db.prepare(
          "INSERT INTO penalties (donor_id, type, reason, starts_at, ends_at) VALUES (?, 'timeout_30d', 'no_response', datetime('now'), datetime('now', '+30 days'))"
        ).run(d.user_id);
      } else if (score >= thresholds.timeout_7d) {
        db.prepare(
          "INSERT INTO penalties (donor_id, type, reason, starts_at, ends_at) VALUES (?, 'timeout_7d', 'no_response', datetime('now'), datetime('now', '+7 days'))"
        ).run(d.user_id);
      } else if (score >= thresholds.warning) {
        db.prepare(
          "INSERT INTO penalties (donor_id, type, reason, starts_at, ends_at) VALUES (?, 'warning', 'no_response', datetime('now'), datetime('now', '+7 days'))"
        ).run(d.user_id);
      }
    }
  }

  return { markedNoResponse: marked.changes };
}

function getDonorPenalties(db, donorId) {
  return db
    .prepare('SELECT * FROM penalties WHERE donor_id = ? ORDER BY id DESC LIMIT 20')
    .all(donorId);
}

function appealPenalty(db, penaltyId, donorId, appealNote, ip = null) {
  const p = db.prepare('SELECT * FROM penalties WHERE id = ? AND donor_id = ?').get(penaltyId, donorId);
  if (!p) {
    const err = new Error('Penalty record not found.');
    err.status = 404;
    throw err;
  }
  db.prepare("UPDATE penalties SET appeal_status = 'pending', appeal_note = ? WHERE id = ?").run(
    String(appealNote || '').slice(0, 500),
    penaltyId
  );
  logAudit(db, { actorId: donorId, action: 'penalty.appealed', entityType: 'penalties', entityId: penaltyId, ip });
  return db.prepare('SELECT * FROM penalties WHERE id = ?').get(penaltyId);
}

/**
 * Untrust / No-Show reporting:
 * If a donor promised to come donate and didn't show up, issue a warning.
 * After 2 warnings (warnings_count >= 2), the account is automatically banned.
 */
function untrustDonor(db, { reporterId, donorId, requestId = null, reason = 'Did not show up after promising to donate', ip = null }) {
  if (Number(reporterId) === Number(donorId)) {
    const err = new Error('You cannot untrust yourself.');
    err.status = 400;
    throw err;
  }

  const user = db.prepare('SELECT id, status, warnings_count FROM users WHERE id = ?').get(donorId);
  const donor = db.prepare('SELECT user_id FROM donors WHERE user_id = ?').get(donorId);
  if (!user || !donor) {
    const err = new Error('Donor not found.');
    err.status = 404;
    throw err;
  }
  if (user.status === 'banned') {
    return { donorId, warningsCount: user.warnings_count, banned: true, message: 'This user is already banned.' };
  }

  const recentDup = db
    .prepare("SELECT id FROM untrust_reports WHERE reporter_id = ? AND donor_id = ? AND created_at >= datetime('now', '-24 hours')")
    .get(reporterId, donorId);
  if (recentDup) {
    const err = new Error('You already reported this donor within the last 24 hours.');
    err.status = 409;
    throw err;
  }

  return withTransaction(db, () => {
    db.prepare(
      'INSERT INTO untrust_reports (reporter_id, donor_id, request_id, reason) VALUES (?, ?, ?, ?)'
    ).run(reporterId, donorId, requestId ? Number(requestId) : null, String(reason).slice(0, 300));

    const newWarnings = (user.warnings_count || 0) + 1;
    const shouldBan = newWarnings >= 2;

    db.prepare('UPDATE users SET warnings_count = ?, status = ?, updated_at = datetime(\'now\') WHERE id = ?')
      .run(newWarnings, shouldBan ? 'banned' : user.status, donorId);

    db.prepare('UPDATE donors SET no_shows = no_shows + 1, hidden_from_search = CASE WHEN ? THEN 1 ELSE hidden_from_search END WHERE user_id = ?')
      .run(shouldBan ? 1 : 0, donorId);

    db.prepare(
      `INSERT INTO penalties (donor_id, type, reason, starts_at, ends_at)
       VALUES (?, ?, 'no_show', datetime('now'), ?)`
    ).run(donorId, shouldBan ? 'ban' : 'warning', shouldBan ? null : new Date(Date.now() + 30 * 86400000).toISOString());

    db.prepare(
      `INSERT INTO notifications (user_id, type, channel, title, body)
       VALUES (?, 'system', 'in_app', ?, ?)`
    ).run(
      donorId,
      shouldBan ? 'Account Banned (2 Warnings Reached)' : `Warning ${newWarnings}/2: No-Show Reported`,
      shouldBan
        ? 'Your account has been permanently banned after 2 warnings for failing to show up after promising to donate.'
        : `You received warning ${newWarnings} of 2 for not showing up after promising to donate. A 2nd warning will result in an automatic ban.`
    );

    logAudit(db, {
      actorId: reporterId,
      action: shouldBan ? 'donor.banned_after_2_warnings' : 'donor.untrust_warning',
      entityType: 'users',
      entityId: donorId,
      newValues: { warningsCount: newWarnings, banned: shouldBan, reason },
      ip,
    });

    return {
      donorId,
      warningsCount: newWarnings,
      banned: shouldBan,
      message: shouldBan
        ? `Donor #${1000 + Number(donorId)} reached 2 warnings and has been automatically banned.`
        : `Warning ${newWarnings}/2 issued to Donor #${1000 + Number(donorId)}. Next warning will ban the account.`,
    };
  });
}

module.exports = {
  sweepNoResponses,
  getDonorPenalties,
  appealPenalty,
  untrustDonor,
};

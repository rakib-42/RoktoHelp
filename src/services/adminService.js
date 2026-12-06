const { getAllSettings } = require('./settingsService');
const { logAudit } = require('./auditService');

function getPublicStatistics(db) {
  const openRequests = db.prepare("SELECT COUNT(*) AS cnt FROM blood_requests WHERE status = 'open'").get().cnt;
  const filledRequests = db.prepare("SELECT COUNT(*) AS cnt FROM blood_requests WHERE status IN ('filled', 'completed')").get().cnt;
  const activeDonors = db
    .prepare("SELECT COUNT(*) AS cnt FROM donors d JOIN users u ON u.id = d.user_id WHERE u.status = 'active' AND d.availability_status = 'available'")
    .get().cnt;
  const verifiedHospitals = db.prepare('SELECT COUNT(*) AS cnt FROM hospitals WHERE is_verified = 1').get().cnt;
  const confirmedDonations = db.prepare("SELECT COUNT(*) AS cnt FROM donations WHERE status = 'confirmed'").get().cnt;

  const byArea = db
    .prepare(`
      SELECT a.name, a.name_bn, COUNT(*) AS donor_count
      FROM donors d
      JOIN users u ON u.id = d.user_id AND u.status = 'active'
      JOIN areas a ON a.id = d.area_id
      GROUP BY a.id
      ORDER BY donor_count DESC
      LIMIT 8
    `)
    .all();

  const avgAcceptRow = db
    .prepare(`
      SELECT AVG((julianday(responded_at) - julianday(sent_at)) * 1440) AS avg_mins
      FROM request_alerts
      WHERE status = 'accepted' AND responded_at IS NOT NULL AND sent_at IS NOT NULL
    `)
    .get();

  return {
    openRequests,
    filledRequests,
    activeDonors,
    verifiedHospitals,
    confirmedDonations,
    avgTimeToAcceptMinutes: avgAcceptRow?.avg_mins ? Number(avgAcceptRow.avg_mins.toFixed(1)) : 11,
    activeDonorsByArea: byArea,
  };
}

function getAdminOverview(db) {
  const stats = getPublicStatistics(db);
  const flaggedRequests = db
    .prepare(`
      SELECT r.id, r.blood_group, r.units_needed, r.urgency, r.location_label, r.flag_reason, r.status, r.created_at
      FROM blood_requests r
      WHERE r.flagged = 1
      ORDER BY r.id DESC
      LIMIT 25
    `)
    .all();
  const openReports = db
    .prepare(`
      SELECT rp.*, u.name_masked AS reporter_masked
      FROM reports rp
      JOIN users u ON u.id = rp.reporter_id
      WHERE rp.status = 'open'
      ORDER BY rp.id DESC
      LIMIT 25
    `)
    .all();
  const pendingAppeals = db
    .prepare(`
      SELECT p.*, u.name_masked AS donor_masked
      FROM penalties p
      JOIN users u ON u.id = p.donor_id
      WHERE p.appeal_status = 'pending'
      ORDER BY p.id DESC
    `)
    .all();
  const auditLogs = db
    .prepare('SELECT id, actor_id, action, entity_type, entity_id, new_values, ip_masked, created_at FROM audit_logs ORDER BY id DESC LIMIT 40')
    .all();

  return {
    stats,
    flaggedRequests,
    openReports,
    pendingAppeals,
    auditLogs,
    settings: getAllSettings(db),
  };
}

function createReport(db, { reporterId, targetType, targetId, reason, details, ip }) {
  if (!['request', 'user'].includes(targetType)) {
    const err = new Error('Invalid report target type.');
    err.status = 400;
    throw err;
  }
  const res = db
    .prepare(`
      INSERT INTO reports (reporter_id, target_type, target_request_id, target_user_id, reason, details)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(
      reporterId,
      targetType,
      targetType === 'request' ? Number(targetId) : null,
      targetType === 'user' ? Number(targetId) : null,
      String(reason || 'Suspicious activity').slice(0, 180),
      details ? String(details).slice(0, 500) : null
    );

  if (targetType === 'request') {
    db.prepare("UPDATE blood_requests SET flagged = 1, flag_reason = COALESCE(flag_reason, 'Reported by user') WHERE id = ?").run(Number(targetId));
  }

  logAudit(db, { actorId: reporterId, action: 'report.created', entityType: 'reports', entityId: Number(res.lastInsertRowid), ip });
  return { reportId: Number(res.lastInsertRowid) };
}

function reviewReport(db, { reportId, adminId, status, ip }) {
  if (!['reviewed', 'dismissed', 'actioned'].includes(status)) {
    const err = new Error('Invalid report status.');
    err.status = 400;
    throw err;
  }
  db.prepare("UPDATE reports SET status = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?").run(status, adminId, reportId);
  logAudit(db, { actorId: adminId, action: `report.${status}`, entityType: 'reports', entityId: reportId, ip });
  return { ok: true };
}

function updateSystemSetting(db, { key, value, adminId, ip }) {
  db.prepare(`
    INSERT INTO system_settings (setting_key, value, updated_by, updated_at)
    VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(setting_key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now')
  `).run(key, JSON.stringify(value), adminId);
  logAudit(db, { actorId: adminId, action: 'setting.updated', entityType: 'system_settings', newValues: { key }, ip });
  return getAllSettings(db);
}

function banUser(db, { targetUserId, adminId, reason, ip }) {
  db.prepare("UPDATE users SET status = 'banned', token_version = token_version + 1 WHERE id = ?").run(targetUserId);
  const donor = db.prepare('SELECT user_id FROM donors WHERE user_id = ?').get(targetUserId);
  if (donor) {
    db.prepare(
      "INSERT INTO penalties (donor_id, type, reason, starts_at, issued_by) VALUES (?, 'ban', ?, datetime('now'), ?)"
    ).run(targetUserId, ['abuse', 'false_info', 'fake_request'].includes(reason) ? reason : 'abuse', adminId);
  }
  logAudit(db, { actorId: adminId, action: 'user.banned', entityType: 'users', entityId: targetUserId, newValues: { reason }, ip });
  return { banned: true };
}

function resolveAppeal(db, { penaltyId, adminId, decision, ip }) {
  if (!['accepted', 'rejected'].includes(decision)) {
    const err = new Error('Decision must be accepted or rejected.');
    err.status = 400;
    throw err;
  }
  if (decision === 'accepted') {
    db.prepare("UPDATE penalties SET appeal_status = 'accepted', ends_at = datetime('now') WHERE id = ?").run(penaltyId);
  } else {
    db.prepare("UPDATE penalties SET appeal_status = 'rejected' WHERE id = ?").run(penaltyId);
  }
  logAudit(db, { actorId: adminId, action: `appeal.${decision}`, entityType: 'penalties', entityId: penaltyId, ip });
  return { ok: true };
}

function getLeaderboard(db, limit) {
  const parsedLimit = Number(limit);
  const hasLimit = Number.isFinite(parsedLimit) && parsedLimit > 0;
  const baseSql = `
      SELECT u.id AS user_id, u.name_masked, u.is_verified_user, u.warnings_count,
             d.user_id AS donor_user_id, d.blood_group, d.gender, d.successful_donations, d.rank_score,
             d.verification_level, d.verified_group_badge,
             a.name AS area_name, a.name_bn AS area_name_bn
      FROM users u
      LEFT JOIN donors d ON d.user_id = u.id
      LEFT JOIN areas a ON a.id = d.area_id
      WHERE u.status = 'active'
      ORDER BY (d.user_id IS NOT NULL) DESC, COALESCE(d.successful_donations, 0) DESC, COALESCE(d.rank_score, 0) DESC, u.id ASC
    `;

  const rows = hasLimit
    ? db.prepare(`${baseSql} LIMIT ?`).all(Math.max(1, Math.floor(parsedLimit)))
    : db.prepare(baseSql).all();

  return rows.map((r, idx) => {
    const isDonor = r.donor_user_id != null;
    const isFemale = r.gender === 'female';
    return {
      rank: idx + 1,
      donorId: r.user_id,
      donorRef: isFemale ? `Verified Female Donor #${1000 + r.user_id}` : `${r.name_masked || 'Donor'} (#${1000 + r.user_id})`,
      bloodGroup: r.blood_group || '—',
      areaName: r.area_name || 'Bangladesh',
      areaNameBn: r.area_name_bn || 'বাংলাদেশ',
      successfulDonations: r.successful_donations || 0,
      rankScore: r.rank_score || 0,
      verificationLevel: r.verification_level || 1,
      isVerifiedUser: Boolean(r.is_verified_user),
      verifiedGroupBadge: Boolean(r.verified_group_badge),
      warningsCount: r.warnings_count || 0,
      girlsPrivacyShield: isFemale,
      isDonor,
    };
  });
}

module.exports = {
  getPublicStatistics,
  getLeaderboard,
  getAdminOverview,
  createReport,
  reviewReport,
  updateSystemSetting,
  banUser,
  resolveAppeal,
};

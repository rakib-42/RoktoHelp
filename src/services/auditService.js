const { maskIp } = require('../utils/crypto');

function logAudit(db, { actorId = null, action, entityType, entityId = null, oldValues = null, newValues = null, ip = null }) {
  db.prepare(`
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, old_values, new_values, ip_masked)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    actorId,
    action,
    entityType,
    entityId,
    oldValues ? JSON.stringify(oldValues) : null,
    newValues ? JSON.stringify(newValues) : null,
    maskIp(ip)
  );
}

module.exports = { logAudit };

const { encryptField, decryptField } = require('../utils/crypto');
const { logAudit } = require('./auditService');

function assertChatAccess(db, alertId, userId) {
  const row = db
    .prepare(`
      SELECT ra.id AS alert_id, ra.request_id, ra.donor_id, ra.status,
             r.requester_id, r.blood_group, r.location_label,
             h.name AS hospital_name
      FROM request_alerts ra
      JOIN blood_requests r ON r.id = ra.request_id
      LEFT JOIN hospitals h ON h.id = r.hospital_id
      WHERE ra.id = ?
    `)
    .get(Number(alertId));

  if (!row) {
    const err = new Error('Chat channel not found.');
    err.status = 404;
    throw err;
  }
  if (row.status !== 'accepted') {
    const err = new Error('Encrypted chat opens only after the donor accepts the request.');
    err.status = 403;
    throw err;
  }

  let senderRole = null;
  if (row.donor_id === userId) senderRole = 'donor';
  else if (row.requester_id === userId) senderRole = 'requester';
  else {
    const err = new Error('You are not authorized to access this encrypted chat.');
    err.status = 403;
    throw err;
  }

  return { row, senderRole };
}

function getChatMessages(db, { alertId, userId }) {
  const { row, senderRole } = assertChatAccess(db, alertId, userId);

  const messages = db
    .prepare(`
      SELECT id, alert_id, request_id, sender_id, sender_role, ciphertext, created_at
      FROM chat_messages
      WHERE alert_id = ?
      ORDER BY id ASC
      LIMIT 200
    `)
    .all(row.alert_id)
    .map((m) => ({
      id: m.id,
      alertId: m.alert_id,
      requestId: m.request_id,
      senderRole: m.sender_role,
      isMine: m.sender_id === userId,
      text: decryptField(m.ciphertext),
      createdAt: m.created_at,
    }));

  return {
    alertId: row.alert_id,
    requestId: row.request_id,
    bloodGroup: row.blood_group,
    hospitalName: row.hospital_name || row.location_label,
    myRole: senderRole,
    encryption: 'AES-256-GCM',
    messages,
  };
}

function sendChatMessage(db, { alertId, userId, text, ip = null }) {
  const clean = String(text || '').trim();
  if (!clean) {
    const err = new Error('Message cannot be empty.');
    err.status = 400;
    throw err;
  }
  if (clean.length > 1000) {
    const err = new Error('Message must be 1000 characters or fewer.');
    err.status = 400;
    throw err;
  }

  const { row, senderRole } = assertChatAccess(db, alertId, userId);
  const ciphertext = encryptField(clean);

  const res = db
    .prepare(`
      INSERT INTO chat_messages (alert_id, request_id, sender_id, sender_role, ciphertext)
      VALUES (?, ?, ?, ?, ?)
    `)
    .run(row.alert_id, row.request_id, userId, senderRole, ciphertext);

  const messageId = Number(res.lastInsertRowid);
  const saved = db.prepare('SELECT id, alert_id, request_id, sender_id, sender_role, created_at FROM chat_messages WHERE id = ?').get(messageId);

  logAudit(db, {
    actorId: userId,
    action: 'chat.message_sent',
    entityType: 'chat_messages',
    entityId: messageId,
    newValues: { alertId: row.alert_id, senderRole },
    ip,
  });

  return {
    id: saved.id,
    alertId: saved.alert_id,
    requestId: saved.request_id,
    senderRole: saved.sender_role,
    isMine: true,
    text: clean,
    createdAt: saved.created_at,
  };
}

module.exports = {
  getChatMessages,
  sendChatMessage,
};

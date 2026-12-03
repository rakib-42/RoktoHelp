const crypto = require('node:crypto');

function getEncryptionKey() {
  const hex = process.env.ENCRYPTION_KEY || '';
  if (/^[0-9a-fA-F]{64}$/.test(hex)) {
    return Buffer.from(hex, 'hex');
  }
  // Deterministic dev fallback derived from JWT_SECRET or fixed dev seed; production MUST set ENCRYPTION_KEY
  const seed = process.env.JWT_SECRET || 'raktolink-dev-only-key-change-in-production';
  return crypto.createHash('sha256').update(seed).digest();
}

function getHmacSecret() {
  return process.env.TOKEN_HMAC_SECRET || process.env.JWT_SECRET || 'raktolink-dev-hmac-secret-change-in-production';
}

/**
 * AES-256-GCM authenticated encryption for PII (phone, email, health details) at rest.
 */
function encryptField(plaintext) {
  if (plaintext === null || plaintext === undefined || plaintext === '') return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64');
}

function decryptField(payload) {
  if (!payload) return null;
  const buf = Buffer.from(payload, 'base64');
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const encrypted = buf.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

/**
 * Keyed HMAC-SHA256 for lookup indexes (email_hash, phone_hash) and single-use OTP/alert tokens.
 */
function hmacHash(value) {
  if (value === null || value === undefined) return null;
  return crypto
    .createHmac('sha256', getHmacSecret())
    .update(String(value).trim().toLowerCase())
    .digest('hex');
}

function hmacRawToken(token) {
  return crypto.createHmac('sha256', getHmacSecret()).update(String(token)).digest('hex');
}

function generateNumericOtp(digits = 6) {
  const min = 10 ** (digits - 1);
  const max = 10 ** digits;
  return String(crypto.randomInt(min, max));
}

function generateSecureToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

/**
 * Mask sensitive identifiers for logs, exports, and unrevealed UI previews.
 */
function maskPhone(phone) {
  if (!phone) return null;
  const str = String(phone).trim();
  if (str.length <= 5) return '****';
  return `${str.slice(0, 4)}****${str.slice(-2)}`;
}

function maskEmail(email) {
  if (!email) return null;
  const [local, domain] = String(email).trim().split('@');
  if (!domain) return '***';
  const head = local.slice(0, Math.min(2, local.length));
  return `${head}***@${domain}`;
}

function maskName(name) {
  if (!name) return 'Donor';
  const parts = String(name).trim().split(/\s+/);
  return parts.map((p) => `${p[0]}***`).join(' ');
}

function maskIp(ip) {
  if (!ip) return null;
  const s = String(ip);
  if (s.includes('.')) {
    const segs = s.split('.');
    return `${segs[0]}.${segs[1]}.x.x`;
  }
  if (s.includes(':')) {
    return `${s.split(':').slice(0, 3).join(':')}::xxxx`;
  }
  return 'x.x.x.x';
}

module.exports = {
  encryptField,
  decryptField,
  hmacHash,
  hmacRawToken,
  generateNumericOtp,
  generateSecureToken,
  sha256Hex,
  maskPhone,
  maskEmail,
  maskName,
  maskIp,
};

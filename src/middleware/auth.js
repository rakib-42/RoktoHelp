const jwt = require('jsonwebtoken');
const { validateAccessToken } = require('../services/accessService');

function getJwtSecret() {
  return process.env.JWT_SECRET || 'roktohelp-dev-jwt-secret-change-in-production';
}

function loadUserContext(db, userId, tokenVersion) {
  const user = db
    .prepare('SELECT id, name_masked, status, preferred_language, token_version, email_verified_at, phone_verified_at FROM users WHERE id = ?')
    .get(userId);
  if (!user || user.status !== 'active') return null;
  if (typeof tokenVersion === 'number' && user.token_version !== tokenVersion) return null;

  const donor = db.prepare('SELECT user_id, blood_group, verification_level, availability_status FROM donors WHERE user_id = ?').get(userId);
  const requester = db.prepare('SELECT user_id, active_request_limit, trust_flag FROM requesters WHERE user_id = ?').get(userId);
  const admin = db.prepare('SELECT user_id, admin_level FROM admins WHERE user_id = ?').get(userId);

  return {
    id: user.id,
    nameMasked: user.name_masked,
    preferredLanguage: user.preferred_language,
    emailVerified: Boolean(user.email_verified_at),
    phoneVerified: Boolean(user.phone_verified_at),
    roles: {
      donor: Boolean(donor),
      requester: Boolean(requester),
      admin: Boolean(admin),
    },
    adminLevel: admin ? admin.admin_level : null,
    donorSummary: donor || null,
  };
}

function optionalAuth(db) {
  return (req, _res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    if (token) {
      try {
        const decoded = jwt.verify(token, getJwtSecret());
        if (decoded.typ === 'auth' && decoded.sub) {
          req.user = loadUserContext(db, Number(decoded.sub), decoded.tv);
        }
      } catch {
        req.user = null;
      }
    }
    next();
  };
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }
  return next();
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!req.user.roles[role]) {
      return res.status(403).json({ error: `This action requires the ${role} role.` });
    }
    return next();
  };
}

function requireAccessVerified(db) {
  return (req, res, next) => {
    const token = req.headers['x-access-token'];
    const verified = validateAccessToken(db, token);
    if (!verified) {
      return res.status(403).json({
        code: 'ACCESS_GATE_REQUIRED',
        error: 'Location verification and Terms & Conditions acceptance are required before accessing RoktoHelp.',
      });
    }
    req.accessVerification = verified;
    return next();
  };
}

module.exports = {
  optionalAuth,
  requireAuth,
  requireRole,
  requireAccessVerified,
  getJwtSecret,
};

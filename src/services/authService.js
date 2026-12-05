const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const {
  encryptField,
  decryptField,
  hmacHash,
  hmacRawToken,
  generateNumericOtp,
  maskName,
  maskEmail,
  maskPhone,
} = require('../utils/crypto');
const { fuzzLocation, isValidCoord } = require('../utils/geo');
const { BLOOD_GROUPS } = require('../config/roktohelp');
const { getJwtSecret } = require('../middleware/auth');
const { evaluateDonorEligibility } = require('./eligibilityService');
const { logAudit } = require('./auditService');

function issueAuthToken(userRow) {
  return jwt.sign(
    { typ: 'auth', sub: String(userRow.id), tv: userRow.token_version },
    getJwtSecret(),
    { expiresIn: '7d' }
  );
}

function createOtp(db, { userId = null, target, purpose }) {
  const normalized = String(target || '').trim().toLowerCase();
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);
  const phoneOtpEnabled = process.env.ENABLE_PHONE_OTP === 'true';
  if (!isEmail && !phoneOtpEnabled) {
    const err = new Error('Phone number verification is currently disabled. Please verify using your email address.');
    err.status = 400;
    throw err;
  }
  const targetHash = hmacHash(normalized);
  const targetMasked = isEmail ? maskEmail(normalized) : maskPhone(normalized);
  const code = generateNumericOtp(6);
  const codeHash = hmacRawToken(code);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO otp_codes (user_id, target_hash, target_masked, purpose, code_hash, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(userId, targetHash, targetMasked, purpose, codeHash, expiresAt);

  if (userId) {
    db.prepare(`
      INSERT INTO notifications (user_id, type, channel, title, body)
      VALUES (?, 'otp', ?, 'Verification Code', ?)
    `).run(
      userId,
      isEmail ? 'email' : 'sms',
      `Your RoktoHelp OTP code expires in 10 minutes.`
    );
  }

  return {
    targetMasked,
    expiresAt,
    _plainCode: code,
    _targetEmail: isEmail ? normalized : null,
    // Provided in non-production for live local/demo verification without paid SMS/SMTP
    ...(process.env.NODE_ENV !== 'production' ? { devOtpPreview: code } : {}),
  };
}

function verifyOtp(db, { target, purpose, code, ip }) {
  const normalized = String(target).trim().toLowerCase();
  const targetHash = hmacHash(normalized);
  const otp = db
    .prepare(
      `SELECT * FROM otp_codes
       WHERE target_hash = ? AND purpose = ? AND consumed_at IS NULL
       ORDER BY id DESC LIMIT 1`
    )
    .get(targetHash, purpose);

  if (!otp) {
    const err = new Error('No active verification code found. Please request a new OTP.');
    err.status = 400;
    throw err;
  }
  if (new Date(otp.expires_at).getTime() < Date.now()) {
    const err = new Error('OTP code has expired. Please request a new code.');
    err.status = 400;
    throw err;
  }
  if (otp.attempts >= 5) {
    const err = new Error('Maximum OTP attempts exceeded. Please request a new code.');
    err.status = 429;
    throw err;
  }

  const submittedHash = hmacRawToken(String(code).trim());
  if (submittedHash !== otp.code_hash) {
    db.prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?').run(otp.id);
    const err = new Error('Invalid OTP code.');
    err.status = 400;
    throw err;
  }

  db.prepare("UPDATE otp_codes SET consumed_at = datetime('now') WHERE id = ?").run(otp.id);

  const isEmail = normalized.includes('@');
  let user = otp.user_id
    ? db.prepare('SELECT * FROM users WHERE id = ?').get(otp.user_id)
    : db
        .prepare(isEmail ? 'SELECT * FROM users WHERE email_hash = ?' : 'SELECT * FROM users WHERE phone_hash = ?')
        .get(targetHash);

  if (user) {
    db.prepare(
      isEmail
        ? "UPDATE users SET email_verified_at = COALESCE(email_verified_at, datetime('now')), is_verified_user = 1, last_login_at = datetime('now'), updated_at = datetime('now') WHERE id = ?"
        : "UPDATE users SET phone_verified_at = COALESCE(phone_verified_at, datetime('now')), is_verified_user = 1, last_login_at = datetime('now'), updated_at = datetime('now') WHERE id = ?"
    ).run(user.id);
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  }

  logAudit(db, {
    actorId: user ? user.id : null,
    action: 'auth.otp_verified',
    entityType: 'otp_codes',
    entityId: otp.id,
    newValues: { purpose, targetMasked: otp.target_masked },
    ip,
  });

  if (purpose === 'guest_request') {
    const guestOtpToken = jwt.sign(
      { typ: 'guest_otp', targetHash, isEmail },
      getJwtSecret(),
      { expiresIn: '30m' }
    );
    return { verified: true, guestOtpToken, user: null };
  }

  return {
    verified: true,
    token: user ? issueAuthToken(user) : null,
    user: user ? getPrivateProfile(db, user.id) : null,
  };
}

function normalizeBangladeshPhone(raw) {
  const digits = String(raw || '').trim().replace(/[\s\-()]/g, '');
  let normalized = digits;
  if (normalized.startsWith('+880')) normalized = '0' + normalized.slice(4);
  else if (normalized.startsWith('880')) normalized = '0' + normalized.slice(3);
  if (!/^01[3-9]\d{8}$/.test(normalized)) return null;
  return normalized;
}

function registerUser(db, { name, email, phone, password, role = 'donor', donorProfile = null, preferredLanguage = 'en', ip }) {
  if (!name || String(name).trim().length < 2) {
    const err = new Error('Full name is required.');
    err.status = 400;
    throw err;
  }
  const cleanEmail = email ? String(email).trim().toLowerCase() : null;
  const cleanPhone = normalizeBangladeshPhone(phone);
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    const err = new Error('A valid email address is mandatory for registration and OTP verification.');
    err.status = 400;
    throw err;
  }
  if (!cleanPhone) {
    const err = new Error('A valid Bangladeshi phone number (01XXXXXXXXX) is required.');
    err.status = 400;
    throw err;
  }
  if (!password || String(password).length < 8) {
    const err = new Error('Password must be at least 8 characters long.');
    err.status = 400;
    throw err;
  }

  const emailHash = hmacHash(cleanEmail);
  const phoneHash = cleanPhone ? hmacHash(cleanPhone) : null;

  const existing = phoneHash
    ? db.prepare('SELECT id FROM users WHERE email_hash = ? OR phone_hash = ?').get(emailHash, phoneHash)
    : db.prepare('SELECT id FROM users WHERE email_hash = ?').get(emailHash);
  if (existing) {
    const err = new Error('An account with that email or phone number already exists.');
    err.status = 409;
    throw err;
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  const res = db
    .prepare(
      `INSERT INTO users (name_enc, name_masked, email_hash, email_enc, phone_hash, phone_enc, password_hash, preferred_language)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      encryptField(name.trim()),
      maskName(name.trim()),
      emailHash,
      encryptField(cleanEmail),
      phoneHash,
      encryptField(cleanPhone),
      passwordHash,
      preferredLanguage === 'bn' ? 'bn' : 'en'
    );
  const userId = Number(res.lastInsertRowid);

  // Every user gets requester capability (FR-1.5)
  db.prepare('INSERT INTO requesters (user_id) VALUES (?)').run(userId);

  if (role === 'donor' || role === 'both' || donorProfile) {
    const dp = donorProfile || {};
    const bg = BLOOD_GROUPS.includes(dp.bloodGroup) ? dp.bloodGroup : 'O+';
    const manualLocation = dp.manualLocation ? String(dp.manualLocation).trim().slice(0, 120) : null;
    const hasCoords = isValidCoord(Number(dp.lat), Number(dp.lng));

    let area = dp.areaId ? db.prepare('SELECT id, latitude, longitude FROM areas WHERE id = ?').get(Number(dp.areaId)) : null;
    if (!area && manualLocation) {
      const q = `%${manualLocation.toLowerCase()}%`;
      area = db.prepare('SELECT id, latitude, longitude FROM areas WHERE LOWER(name) LIKE ? LIMIT 1').get(q);
    }
    if (!area) {
      area = db.prepare('SELECT id, latitude, longitude FROM areas LIMIT 1').get();
    }

    let baseLat = area.latitude;
    let baseLng = area.longitude;
    if (hasCoords) {
      baseLat = Number(dp.lat);
      baseLng = Number(dp.lng);
    } else if (manualLocation && !dp.areaId) {
      const q = `%${manualLocation.toLowerCase()}%`;
      const hosp = db.prepare('SELECT lat, lng FROM hospitals WHERE LOWER(name) LIKE ? OR LOWER(address) LIKE ? LIMIT 1').get(q, q);
      if (hosp) {
        baseLat = hosp.lat;
        baseLng = hosp.lng;
      }
    }

    const fuzzed = fuzzLocation(baseLat, baseLng);
    const dob = dp.dateOfBirth || '1998-01-01';
    const gender = ['male', 'female', 'other'].includes(dp.gender) ? dp.gender : 'male';
    const healthDeclaredAt = dp.healthDeclared ? new Date().toISOString() : null;
    const level = healthDeclaredAt ? 2 : 1;

    db.prepare(`
      INSERT INTO donors (user_id, blood_group, date_of_birth, gender, area_id, manual_location, lat_fuzzed, lng_fuzzed, last_donation_date, verification_level, health_declared_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(userId, bg, dob, gender, area.id, manualLocation, fuzzed.lat, fuzzed.lng, dp.lastDonationDate || null, level, healthDeclaredAt);
  }

  // Send OTP to email
  const otpInfo = createOtp(db, { userId, target: cleanEmail, purpose: 'register' });

  logAudit(db, {
    actorId: userId,
    action: 'auth.registered',
    entityType: 'users',
    entityId: userId,
    newValues: { role, otpTarget: otpInfo.targetMasked },
    ip,
  });

  return {
    userId,
    otpRequired: true,
    otpSentTo: 'email',
    ...otpInfo,
  };
}

function loginUser(db, { identifier, password, ip }) {
  const clean = String(identifier || '').trim();
  const isEmail = clean.includes('@');
  const hash = hmacHash(isEmail ? clean.toLowerCase() : clean);

  const user = db
    .prepare(isEmail ? 'SELECT * FROM users WHERE email_hash = ?' : 'SELECT * FROM users WHERE phone_hash = ?')
    .get(hash);

  if (!user || !user.password_hash || !bcrypt.compareSync(String(password || ''), user.password_hash)) {
    const err = new Error('Invalid email/phone or password.');
    err.status = 401;
    throw err;
  }
  if (user.status !== 'active') {
    const err = new Error(`Account is ${user.status}. Please contact support.`);
    err.status = 403;
    throw err;
  }

  db.prepare("UPDATE users SET last_login_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(user.id);
  logAudit(db, { actorId: user.id, action: 'auth.login', entityType: 'users', entityId: user.id, ip });

  return {
    token: issueAuthToken(user),
    user: getPrivateProfile(db, user.id),
  };
}

function logoutAllDevices(db, userId, ip) {
  db.prepare("UPDATE users SET token_version = token_version + 1, updated_at = datetime('now') WHERE id = ?").run(userId);
  logAudit(db, { actorId: userId, action: 'auth.logout_all', entityType: 'users', entityId: userId, ip });
  return { ok: true };
}

function getPrivateProfile(db, userId) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user) return null;
  const donor = db
    .prepare(
      `SELECT d.*, a.name AS area_name, a.name_bn AS area_name_bn, a.parent_id AS area_parent_id
       FROM donors d JOIN areas a ON a.id = d.area_id
       WHERE d.user_id = ?`
    )
    .get(userId);
  const admin = db.prepare('SELECT admin_level FROM admins WHERE user_id = ?').get(userId);
  const requester = db.prepare('SELECT active_request_limit, trust_flag FROM requesters WHERE user_id = ?').get(userId);

  const email = decryptField(user.email_enc);
  const phone = decryptField(user.phone_enc);

  return {
    id: user.id,
    name: decryptField(user.name_enc),
    nameMasked: user.name_masked,
    email,
    phone,
    emailMasked: maskEmail(email),
    phoneMasked: maskPhone(phone),
    emailVerified: Boolean(user.email_verified_at),
    phoneVerified: Boolean(user.phone_verified_at),
    isVerifiedUser: Boolean(user.is_verified_user),
    showPhone: Boolean(user.show_phone),
    showEmail: Boolean(user.show_email),
    warningsCount: user.warnings_count || 0,
    status: user.status,
    preferredLanguage: user.preferred_language,
    roles: {
      donor: Boolean(donor),
      requester: Boolean(requester),
      admin: Boolean(admin),
    },
    adminLevel: admin ? admin.admin_level : null,
    donor: donor
      ? {
          bloodGroup: donor.blood_group,
          gender: donor.gender,
          dateOfBirth: donor.date_of_birth,
          areaId: donor.area_id,
          areaParentId: donor.area_parent_id,
          areaName: donor.manual_location || donor.area_name,
          manualLocation: donor.manual_location || null,
          areaNameBn: donor.area_name_bn,
          latFuzzed: donor.lat_fuzzed,
          lngFuzzed: donor.lng_fuzzed,
          lastDonationDate: donor.last_donation_date,
          availabilityStatus: donor.availability_status,
          unavailableUntil: donor.unavailable_until,
          quietHoursStart: donor.quiet_hours_start,
          quietHoursEnd: donor.quiet_hours_end,
          verificationLevel: donor.verification_level,
          verifiedGroupBadge: Boolean(donor.verified_group_badge),
          hiddenFromSearch: Boolean(donor.hidden_from_search),
          successfulDonations: donor.successful_donations,
          alertsReceived: donor.alerts_received,
          alertsResponded: donor.alerts_responded,
          noShows: donor.no_shows,
          rankScore: donor.rank_score,
          eligibility: evaluateDonorEligibility(db, donor),
        }
      : null,
  };
}

function updateDonorSettings(db, userId, updates, ip) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user) {
    const err = new Error('User not found.');
    err.status = 404;
    throw err;
  }

  // Update user-level profile & privacy settings (showPhone, showEmail, name, phone, preferredLanguage)
  const newName = updates.name && String(updates.name).trim().length >= 2 ? String(updates.name).trim() : null;
  let newPhone = null;
  let newPhoneHash = null;
  if (updates.phone !== undefined && String(updates.phone).trim() !== '') {
    newPhone = normalizeBangladeshPhone(updates.phone);
    if (!newPhone) {
      const err = new Error('Please enter a valid Bangladeshi phone number (01XXXXXXXXX).');
      err.status = 400;
      throw err;
    }
    newPhoneHash = hmacHash(newPhone);
    const conflict = db.prepare('SELECT id FROM users WHERE phone_hash = ? AND id <> ?').get(newPhoneHash, userId);
    if (conflict) {
      const err = new Error('This phone number is already linked to another account.');
      err.status = 409;
      throw err;
    }
  }
  const showPhone = updates.showPhone !== undefined ? (updates.showPhone ? 1 : 0) : user.show_phone;
  const showEmail = updates.showEmail !== undefined ? (updates.showEmail ? 1 : 0) : user.show_email;
  const preferredLang = ['en', 'bn'].includes(updates.preferredLanguage) ? updates.preferredLanguage : user.preferred_language;

  db.prepare(`
    UPDATE users
    SET name_enc = COALESCE(?, name_enc),
        name_masked = COALESCE(?, name_masked),
        phone_hash = COALESCE(?, phone_hash),
        phone_enc = COALESCE(?, phone_enc),
        show_phone = ?,
        show_email = ?,
        preferred_language = ?,
        updated_at = datetime('now')
    WHERE id = ?
  `).run(
    newName ? encryptField(newName) : null,
    newName ? maskName(newName) : null,
    newPhoneHash,
    newPhone ? encryptField(newPhone) : null,
    showPhone,
    showEmail,
    preferredLang,
    userId
  );

  const donor = db.prepare('SELECT * FROM donors WHERE user_id = ?').get(userId);
  if (donor) {
    const availabilityStatus = ['available', 'unavailable'].includes(updates.availabilityStatus)
      ? updates.availabilityStatus
      : donor.availability_status;
    const unavailableUntil = updates.unavailableUntil !== undefined ? updates.unavailableUntil : donor.unavailable_until;
    const hiddenFromSearch = updates.hiddenFromSearch !== undefined ? (updates.hiddenFromSearch ? 1 : 0) : donor.hidden_from_search;
    const quietStart = updates.quietHoursStart !== undefined ? updates.quietHoursStart : donor.quiet_hours_start;
    const quietEnd = updates.quietHoursEnd !== undefined ? updates.quietHoursEnd : donor.quiet_hours_end;
    const lastDonationDate = updates.lastDonationDate !== undefined ? updates.lastDonationDate : donor.last_donation_date;
    const bloodGroup = BLOOD_GROUPS.includes(updates.bloodGroup) ? updates.bloodGroup : donor.blood_group;

    let areaId = donor.area_id;
    let latFuzzed = donor.lat_fuzzed;
    let lngFuzzed = donor.lng_fuzzed;
    if (updates.areaId && Number(updates.areaId) !== donor.area_id) {
      const newArea = db.prepare('SELECT id, latitude, longitude FROM areas WHERE id = ?').get(Number(updates.areaId));
      if (newArea) {
        areaId = newArea.id;
        const fuzzed = fuzzLocation(newArea.latitude, newArea.longitude);
        latFuzzed = fuzzed.lat;
        lngFuzzed = fuzzed.lng;
      }
    }

    let verificationLevel = donor.verification_level;
    let healthDeclaredAt = donor.health_declared_at;
    if (updates.healthDeclared && !healthDeclaredAt) {
      healthDeclaredAt = new Date().toISOString();
      verificationLevel = Math.max(verificationLevel, 2);
    }

    db.prepare(`
      UPDATE donors
      SET blood_group = ?, area_id = ?, lat_fuzzed = ?, lng_fuzzed = ?,
          availability_status = ?, unavailable_until = ?, hidden_from_search = ?,
          quiet_hours_start = ?, quiet_hours_end = ?, last_donation_date = ?,
          health_declared_at = ?, verification_level = ?, updated_at = datetime('now')
      WHERE user_id = ?
    `).run(
      bloodGroup,
      areaId,
      latFuzzed,
      lngFuzzed,
      availabilityStatus,
      unavailableUntil,
      hiddenFromSearch,
      quietStart,
      quietEnd,
      lastDonationDate,
      healthDeclaredAt,
      verificationLevel,
      userId
    );
  }

  logAudit(db, {
    actorId: userId,
    action: 'donor.settings_updated',
    entityType: 'donors',
    entityId: userId,
    newValues: { showPhone, showEmail, areaId: updates.areaId },
    ip,
  });

  return getPrivateProfile(db, userId);
}

/**
 * Privacy deletion / anonymization (FR-10.6 & PDF 4.8):
 * Preserves audit/donation foreign-key integrity while erasing all PII.
 */
function deleteAndAnonymizeAccount(db, userId, ip) {
  db.prepare(`
    UPDATE users
    SET name_enc = ?, name_masked = 'Deleted User',
        email_hash = NULL, email_enc = NULL,
        phone_hash = NULL, phone_enc = NULL,
        password_hash = NULL, token_version = token_version + 1,
        status = 'deleted', updated_at = datetime('now')
    WHERE id = ?
  `).run(encryptField('Deleted User'), userId);

  db.prepare(`
    UPDATE donors
    SET availability_status = 'unavailable', hidden_from_search = 1,
        health_notes_enc = NULL, updated_at = datetime('now')
    WHERE user_id = ?
  `).run(userId);

  logAudit(db, { actorId: userId, action: 'account.deleted_anonymized', entityType: 'users', entityId: userId, ip });
  return { deleted: true };
}

module.exports = {
  createOtp,
  verifyOtp,
  registerUser,
  loginUser,
  logoutAllDevices,
  getPrivateProfile,
  updateDonorSettings,
  deleteAndAnonymizeAccount,
};

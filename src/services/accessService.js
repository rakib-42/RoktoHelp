const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { isValidCoord, fuzzLocation, haversineKm } = require('../utils/geo');
const { maskIp } = require('../utils/crypto');
const { getSetting } = require('./settingsService');
const { logAudit } = require('./auditService');

function getJwtSecret() {
  return process.env.JWT_SECRET || 'roktohelp-dev-jwt-secret-change-in-production';
}

function getTermsDocument(db) {
  const termsVersion = getSetting(db, 'terms_version') || '2026.2';
  return {
    version: termsVersion,
    updatedAt: '2026-11-26',
    medicalDisclaimer:
      'RoktoHelp একটি স্বেচ্ছাসেবী রক্তদাতা সমন্বয় প্ল্যাটফর্ম। এটি কোনো হাসপাতাল, ব্লাড ব্যাংক, বা চিকিৎসা সেবা প্রদানকারী প্রতিষ্ঠান নয়। রক্তের গ্রুপ যাচাই, ক্রস-ম্যাচিং, এবং সংক্রামক রোগ পরীক্ষা (HIV, হেপাটাইটিস বি/সি, ম্যালেরিয়া ইত্যাদি) সম্পূর্ণভাবে সংশ্লিষ্ট হাসপাতাল ও চিকিৎসকের দায়িত্ব।',
    medicalDisclaimerEn:
      'RoktoHelp is a volunteer blood-donor coordination platform only—NOT a hospital, blood bank, or medical provider. Blood typing, cross-matching, and infectious disease screening (HIV, Hepatitis B/C, Malaria, etc.) are 100% the responsibility of the hospital and licensed clinicians.',
    termsAndConditions: [
      '১. শুধুমাত্র সমন্বয় সেবা: RoktoHelp কোনো চিকিৎসা পরামর্শ, রক্ত পরীক্ষা, বা ক্লিনিক্যাল সেবা দেয় না। এটি কেবল দাতা ও রোগীর পরিবারের মধ্যে যোগাযোগের মাধ্যম।',
      '২. সম্পূর্ণ ঝুঁকি ব্যবহারকারীর: রক্তদান বা রক্তগ্রহণের পূর্বে হাসপাতালের ল্যাবে বাধ্যতামূলক স্ক্রিনিং ও ক্রস-ম্যাচিং করানো ব্যবহারকারীর নিজ দায়িত্ব। কোনো সংক্রমণ, পার্শ্বপ্রতিক্রিয়া, বিলম্ব, বা দুর্ঘটনার জন্য RoktoHelp দায়ী থাকবে না।',
      '৩. দাতার উপস্থিতির নিশ্চয়তা নেই: কোনো রক্তদাতা সময়মতো উপস্থিত হবেন বা রক্ত দিতে পারবেন—এমন কোনো গ্যারান্টি RoktoHelp দেয় না। জরুরি অবস্থায় সর্বদা হাসপাতালের ব্লাড ব্যাংক ও জরুরি বিভাগে যোগাযোগ রাখুন।',
      '৪. শূন্য আইনি দায় (Zero Liability): এই প্ল্যাটফর্ম ব্যবহারের ফলে সৃষ্ট কোনো প্রত্যক্ষ বা পরোক্ষ ক্ষতি, আঘাত, সংক্রমণ, বা প্রাণহানির জন্য RoktoHelp, এর ডেভেলপার বা পরিচালকদের বিরুদ্ধে কোনো আইনি দাবি করা যাবে না।',
      '৫. ২টি সতর্কবার্তায় স্থায়ী নিষেধাজ্ঞা (2-Warning Ban): রক্তদানের প্রতিশ্রুতি দিয়ে না আসা (No-Show), ভুয়া অনুরোধ, বা হয়রানির অভিযোগে "Untrust" রিপোর্ট হলে সতর্কবার্তা দেওয়া হবে এবং ২টি সতর্কবার্তার পর অ্যাকাউন্ট স্থায়ীভাবে ব্যান করা হবে।',
      '৬. বাধ্যতামূলক ইমেইল ও ফোন যাচাই: ভুয়া অ্যাকাউন্ট প্রতিরোধে নিবন্ধনের সময় বৈধ ইমেইল, ফোন নম্বর এবং ইমেইল OTP যাচাই বাধ্যতামূলক।',
    ],
    termsAndConditionsEn: [
      '1. Coordination Only (No Medical Service): RoktoHelp is strictly a volunteer coordination tool. We do not provide medical advice, blood testing, storage, or clinical care.',
      '2. Assumption of Risk & Hospital Screening: Patients and families must ensure the hospital performs full blood grouping, cross-matching, and pathogen screening before transfusion. You assume 100% of all medical and personal risks.',
      '3. No Guarantee of Availability: RoktoHelp does not guarantee that any donor will respond, arrive on time, or be medically cleared by the hospital.',
      '4. Zero Liability: Neither RoktoHelp nor its developers, moderators, or volunteers shall be held liable for any injury, infection, delay, financial loss, or death arising from using this platform.',
      '5. Trust & 2-Warning Auto-Ban Policy: Promising to donate and failing to show up, submitting fake requests, or harassing users will result in Untrust warnings. After 2 warnings, your account is automatically and permanently banned.',
      '6. Mandatory Email, Phone & OTP Verification: Valid Email, Phone Number, and Email OTP verification are required to prevent fraud and protect our community.',
    ],
    privacyCommitments: [
      'আপনার ফোন নম্বর ও ইমেইল AES-256-GCM এনক্রিপশনে সুরক্ষিত থাকে। কোনো এনআইডি (NID) নম্বর সংগ্রহ করা হয় না।',
      'প্রোফাইল সেটিংস থেকে আপনি নিজেই নির্ধারণ করতে পারবেন আপনার ফোন নম্বর বা ইমেইল অন্যরা দেখতে পারবে কি না।',
      'নারী রক্তদাতাদের (Girls Privacy Shield) জন্য অতিরিক্ত সুরক্ষা: নারী দাতাদের ফোন নম্বর কখনোই সরাসরি সার্চে প্রদর্শিত হয় না।',
      'আপনার সঠিক GPS অবস্থান সংরক্ষণ করা হয় না — সকল স্থানাঙ্ক এলাকাভিত্তিকভাবে (~৩৫০-৭৫০ মিটার) অস্পষ্ট করা হয়।',
    ],
    privacyCommitmentsEn: [
      'Your Phone and Email are encrypted at rest with AES-256-GCM and hashed for deduplication. National ID (NID) numbers are never collected.',
      'You have full control in Profile Settings to show or hide your phone number and email.',
      'Girls Privacy Shield: Female donors’ phone numbers are never exposed directly in public search—contact is shared only via controlled Notify & Accept.',
      'Exact GPS coordinates are never stored verbatim; locations are area-fuzzed (~350–750m).',
    ],
    locationGatePurpose:
      'আপনার বর্তমান অবস্থান যাচাই করা হয় নিকটস্থ হাসপাতাল খুঁজে পেতে এবং ভুয়া জরুরি আবেদন প্রতিরোধের জন্য।',
    liabilityLimitation:
      'সর্বোচ্চ দায়সীমা শূন্য (Zero Liability): RoktoHelp একটি বিনামূল্যের স্বেচ্ছাসেবী প্ল্যাটফর্ম। কোনো ধরনের ক্ষতি, বিলম্ব বা জটিলতার জন্য প্ল্যাটফর্ম কর্তৃপক্ষ কোনোভাবেই দায়ী নয়।',
    liabilityLimitationEn:
      'Limitation of Liability: RoktoHelp is a free volunteer service. By entering, you waive all claims against RoktoHelp and its creators for any direct, indirect, incidental, or consequential damages.',
  };
}

function verifyAccessLocation(db, { lat, lng, acceptedTerms, termsVersion, ip }) {
  if (!acceptedTerms) {
    const err = new Error('RoktoHelp ব্যবহার করতে শর্তাবলি ও গোপনীয়তা নীতি গ্রহণ করুন।');
    err.status = 400;
    throw err;
  }
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!isValidCoord(numLat, numLng)) {
    const err = new Error('অবস্থান যাচাইয়ের জন্য বৈধ GPS স্থানাঙ্ক (অক্ষাংশ ও দ্রাঘিমাংশ) প্রয়োজন।');
    err.status = 400;
    throw err;
  }

  const activeVersion = getSetting(db, 'terms_version') || '2026.1';
  if (termsVersion && termsVersion !== activeVersion) {
    const err = new Error('শর্তাবলি সংস্করণ মিলছে না। পৃষ্ঠা রিফ্রেশ করে নতুন শর্তাবলি গ্রহণ করুন।');
    err.status = 409;
    throw err;
  }

  const fuzzed = fuzzLocation(numLat, numLng);

  const areas = db.prepare('SELECT id, name, name_bn, latitude, longitude FROM areas').all();
  let nearestArea = null;
  let minAreaKm = Infinity;
  for (const a of areas) {
    const d = haversineKm(numLat, numLng, a.latitude, a.longitude);
    if (d < minAreaKm) {
      minAreaKm = d;
      nearestArea = a;
    }
  }

  const hospitals = db.prepare('SELECT id, name, name_bn, lat, lng FROM hospitals WHERE is_verified = 1').all();
  let nearestHospital = null;
  let minHospKm = Infinity;
  for (const h of hospitals) {
    const d = haversineKm(numLat, numLng, h.lat, h.lng);
    if (d < minHospKm) {
      minHospKm = d;
      nearestHospital = h;
    }
  }

  const sessionJti = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();

  db.prepare(`
    INSERT INTO access_verifications (session_jti, terms_version, terms_accepted_at, lat_fuzzed, lng_fuzzed, area_label, ip_masked, verified_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(sessionJti, activeVersion, nowIso, fuzzed.lat, fuzzed.lng, nearestArea ? nearestArea.name : 'Verified Region', maskIp(ip), nowIso, expiresAt);

  const accessToken = jwt.sign(
    { typ: 'access_gate', jti: sessionJti, termsVersion: activeVersion, latFuzzed: fuzzed.lat, lngFuzzed: fuzzed.lng },
    getJwtSecret(),
    { expiresIn: '24h' }
  );

  logAudit(db, {
    actorId: null, action: 'access.location_verified', entityType: 'access_verifications', entityId: null,
    newValues: { area: nearestArea ? nearestArea.name : null, termsVersion: activeVersion }, ip,
  });

  return {
    accessToken, expiresAt, termsVersion: activeVersion,
    verifiedArea: nearestArea ? { id: nearestArea.id, name: nearestArea.name, nameBn: nearestArea.name_bn, distanceKm: Number(minAreaKm.toFixed(1)) } : null,
    nearestHospital: nearestHospital ? { id: nearestHospital.id, name: nearestHospital.name, nameBn: nearestHospital.name_bn, distanceKm: Number(minHospKm.toFixed(1)) } : null,
    fuzzedCenter: fuzzed,
  };
}

function verifyGuestAccess(db, { acceptedTerms = true, termsVersion, ip }) {
  if (!acceptedTerms) {
    const err = new Error('RoktoHelp ব্যবহার করতে শর্তাবলি ও গোপনীয়তা নীতি গ্রহণ করুন।');
    err.status = 400;
    throw err;
  }

  const activeVersion = getSetting(db, 'terms_version') || '2026.1';
  if (termsVersion && termsVersion !== activeVersion) {
    const err = new Error('শর্তাবলি সংস্করণ মিলছে না। পৃষ্ঠা রিফ্রেশ করে নতুন শর্তাবলি গ্রহণ করুন।');
    err.status = 409;
    throw err;
  }

  const defaultCenter = { lat: 23.8103, lng: 90.4125 };
  const sessionJti = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();

  db.prepare(`
    INSERT INTO access_verifications (session_jti, terms_version, terms_accepted_at, lat_fuzzed, lng_fuzzed, area_label, ip_masked, verified_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(sessionJti, activeVersion, nowIso, defaultCenter.lat, defaultCenter.lng, 'Guest Mode', maskIp(ip), nowIso, expiresAt);

  const accessToken = jwt.sign(
    { typ: 'access_gate', jti: sessionJti, termsVersion: activeVersion, latFuzzed: defaultCenter.lat, lngFuzzed: defaultCenter.lng, isGuest: true },
    getJwtSecret(),
    { expiresIn: '24h' }
  );

  logAudit(db, {
    actorId: null, action: 'access.guest_entered', entityType: 'access_verifications', entityId: null,
    newValues: { mode: 'guest', termsVersion: activeVersion }, ip,
  });

  return {
    accessToken,
    expiresAt,
    termsVersion: activeVersion,
    isGuest: true,
    verifiedArea: { id: null, name: 'Guest Mode', nameBn: 'অতিথি মোড', distanceKm: null },
    nearestHospital: null,
    fuzzedCenter: defaultCenter,
  };
}

function validateAccessToken(db, token) {
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, getJwtSecret());
    if (decoded.typ !== 'access_gate' || !decoded.jti) return null;
    const row = db
      .prepare('SELECT id, terms_version, area_label, lat_fuzzed, lng_fuzzed, expires_at FROM access_verifications WHERE session_jti = ?')
      .get(decoded.jti);
    if (!row) return null;
    if (new Date(row.expires_at).getTime() < Date.now()) return null;
    const isGuest = Boolean(decoded.isGuest) || row.area_label === 'Guest Mode';
    return { jti: decoded.jti, termsVersion: row.terms_version, areaLabel: row.area_label, latFuzzed: row.lat_fuzzed, lngFuzzed: row.lng_fuzzed, expiresAt: row.expires_at, isGuest };
  } catch {
    return null;
  }
}

module.exports = { getTermsDocument, verifyAccessLocation, verifyGuestAccess, validateAccessToken };

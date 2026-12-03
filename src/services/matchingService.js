const { COMPATIBLE_DONORS_FOR_RECIPIENT } = require('../config/roktohelp');
const { boundingBox, haversineKm } = require('../utils/geo');
const { decryptField } = require('../utils/crypto');
const { getSetting } = require('./settingsService');
const { evaluateDonorEligibility } = require('./eligibilityService');

/**
 * Lightweight logistic acceptance probability predictor (FR-9.1).
 * Starts with calibrated rule-based weights and adapts to past donor response rate.
 */
function predictAcceptanceProbability({
  distanceKm,
  responseRate,
  urgency = 'urgent',
  hourOfDay = new Date().getHours(),
  noShows = 0,
  successfulDonations = 0,
  warningsCount = 0,
}) {
  const urgencyBoost = urgency === 'critical' ? 0.55 : urgency === 'urgent' ? 0.25 : 0.0;
  const isQuietNight = hourOfDay >= 23 || hourOfDay < 6 ? -0.6 : 0.15;
  const distTerm = -0.055 * Math.min(distanceKm, 50);
  const respTerm = 1.65 * (responseRate - 0.5);
  const expBoost = Math.min(0.45, (successfulDonations || 0) * 0.04);
  const reliabilityPenalty = -0.75 * Math.min(noShows, 3) - 0.5 * Math.min(warningsCount || 0, 2);
  const z = 0.25 + urgencyBoost + isQuietNight + distTerm + respTerm + expBoost + reliabilityPenalty;
  const prob = 1 / (1 + Math.exp(-z));
  return Number(Math.max(0.08, Math.min(0.95, prob)).toFixed(3));
}

function computeRankScore(db, donor, distanceKm) {
  const weights = getSetting(db, 'rank_weights') || {
    donations: 0.35,
    response_rate: 0.25,
    reliability: 0.20,
    distance: 0.15,
    recency: 0.05,
  };

  const donationNorm = Math.min(1, (donor.successful_donations || 0) / 15);
  const responseRate =
    donor.alerts_received > 0 ? Math.min(1, donor.alerts_responded / donor.alerts_received) : 0.75;
  const reliability = Math.max(0, 1 - (donor.no_shows || 0) * 0.25);
  const distanceNorm = Math.max(0, 1 - Math.min(distanceKm, 50) / 50);
  const recencyNorm = donor.verification_level >= 3 ? 1.0 : donor.verification_level === 2 ? 0.7 : 0.4;

  const raw =
    weights.donations * donationNorm +
    weights.response_rate * responseRate +
    weights.reliability * reliability +
    weights.distance * distanceNorm +
    weights.recency * recencyNorm;

  return {
    score: Number((raw * 10).toFixed(2)),
    responseRate: Number(responseRate.toFixed(2)),
    breakdown: {
      donations: Number((weights.donations * donationNorm * 10).toFixed(2)),
      responseRate: Number((weights.response_rate * responseRate * 10).toFixed(2)),
      reliability: Number((weights.reliability * reliability * 10).toFixed(2)),
      distance: Number((weights.distance * distanceNorm * 10).toFixed(2)),
      verification: Number((weights.recency * recencyNorm * 10).toFixed(2)),
    },
  };
}

/**
 * Spatial radius search + eligibility + compatibility + ranking.
 * PRIVACY: Never returns donor name, phone, email, or exact home coordinates.
 */
function searchDonors(
  db,
  {
    lat,
    lng,
    radiusKm = 10,
    bloodGroup = null,
    includeCompatible = true,
    eligibleOnly = true,
    verifiedOnly = false,
    urgency = 'urgent',
    excludeRequestId = null,
  }
) {
  const clampedRadius = Math.max(1, Math.min(50, Number(radiusKm) || 10));
  const box = boundingBox(lat, lng, clampedRadius);

  let allowedGroups = null;
  if (bloodGroup && COMPATIBLE_DONORS_FOR_RECIPIENT[bloodGroup]) {
    allowedGroups = includeCompatible ? COMPATIBLE_DONORS_FOR_RECIPIENT[bloodGroup] : [bloodGroup];
  }

  const groupPlaceholders = allowedGroups ? allowedGroups.map(() => '?').join(',') : null;
  const sql = `
    SELECT
      d.user_id, d.blood_group, d.date_of_birth, d.gender, d.area_id, d.manual_location,
      d.lat_fuzzed, d.lng_fuzzed, d.last_donation_date, d.availability_status,
      d.unavailable_until, d.quiet_hours_start, d.quiet_hours_end,
      d.verification_level, d.verified_group_badge,
      d.successful_donations, d.alerts_received, d.alerts_responded, d.no_shows, d.rank_score,
      u.show_phone, u.show_email, u.phone_enc, u.email_enc, u.is_verified_user, u.warnings_count,
      a.name AS area_name, a.name_bn AS area_name_bn
    FROM donors d
    JOIN users u ON u.id = d.user_id AND u.status = 'active'
    JOIN areas a ON a.id = d.area_id
    WHERE d.hidden_from_search = 0
      AND d.lat_fuzzed BETWEEN ? AND ?
      AND d.lng_fuzzed BETWEEN ? AND ?
      ${groupPlaceholders ? `AND d.blood_group IN (${groupPlaceholders})` : ''}
      ${verifiedOnly ? 'AND d.verification_level >= 2' : ''}
  `;

  const params = [box.minLat, box.maxLat, box.minLng, box.maxLng, ...(allowedGroups || [])];
  const rows = db.prepare(sql).all(...params);

  let alreadyAlerted = new Set();
  if (excludeRequestId) {
    const alertedRows = db
      .prepare('SELECT donor_id FROM request_alerts WHERE request_id = ?')
      .all(excludeRequestId);
    alreadyAlerted = new Set(alertedRows.map((r) => r.donor_id));
  }

  const now = new Date();
  const results = [];

  for (const row of rows) {
    if (alreadyAlerted.has(row.user_id)) continue;
    const distanceKm = haversineKm(lat, lng, row.lat_fuzzed, row.lng_fuzzed);
    if (distanceKm > clampedRadius) continue;

    const elig = evaluateDonorEligibility(db, row, now);
    if (eligibleOnly && !elig.eligible) continue;

    const isExactMatch = bloodGroup ? row.blood_group === bloodGroup : true;
    const rank = computeRankScore(db, row, distanceKm);
    const predictedProbability = predictAcceptanceProbability({
      distanceKm,
      responseRate: rank.responseRate,
      urgency,
      hourOfDay: now.getHours(),
      noShows: row.no_shows,
      successfulDonations: row.successful_donations,
      warningsCount: row.warnings_count,
    });

    // Privacy & Girls' Privacy Shield:
    // - Female donors' phone numbers are NEVER exposed directly in search (must use Notify -> Accept).
    // - Non-female donors only show directPhone / directEmail if they opted in via Profile Settings.
    const isFemale = row.gender === 'female';
    const allowDirectPhone = Boolean(row.show_phone) && !isFemale;
    const allowDirectEmail = Boolean(row.show_email) && !isFemale;

    results.push({
      donorId: row.user_id,
      donorRef: isFemale ? `Verified Female Donor #${1000 + row.user_id}` : `Donor #${1000 + row.user_id}`,
      bloodGroup: row.blood_group,
      isExactMatch,
      areaName: row.manual_location || row.area_name,
      manualLocation: row.manual_location || null,
      areaNameBn: row.area_name_bn,
      lat: row.lat_fuzzed,
      lng: row.lng_fuzzed,
      distanceKm: Number(distanceKm.toFixed(1)),
      eligible: elig.eligible,
      nextEligibleDate: elig.nextEligibleDate,
      eligibilityReasons: elig.reasons,
      verificationLevel: row.verification_level,
      isVerifiedUser: Boolean(row.is_verified_user),
      verifiedGroupBadge: Boolean(row.verified_group_badge),
      successfulDonations: row.successful_donations,
      warningsCount: row.warnings_count || 0,
      girlsPrivacyShield: isFemale,
      responseRate: rank.responseRate,
      rankScore: rank.score,
      scoreExplanation: rank.breakdown,
      predictedProbability,
      contactHidden: !allowDirectPhone && !allowDirectEmail,
      ...(allowDirectPhone ? { directPhone: decryptField(row.phone_enc) } : {}),
      ...(allowDirectEmail ? { directEmail: decryptField(row.email_enc) } : {}),
    });
  }

  // Exact blood group match first, then highest rank score, then nearest distance (FR-4.4, FR-5.1)
  results.sort((a, b) => {
    if (a.isExactMatch !== b.isExactMatch) return a.isExactMatch ? -1 : 1;
    if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
    return a.distanceKm - b.distanceKm;
  });

  return results;
}

/**
 * Smart AI batch sizing (FR-9.2): selects enough top-ranked donors so expected
 * acceptances reach `unitsNeeded` with safety margin without spamming all donors.
 */
function selectSmartBatch(candidates, unitsNeeded, mode = 'best_n', cap = 30) {
  if (mode === 'all_eligible') {
    return candidates.slice(0, cap);
  }
  const targetExpected = unitsNeeded * 1.45;
  let expectedSum = 0;
  const selected = [];
  for (const c of candidates) {
    selected.push(c);
    expectedSum += c.predictedProbability || 0.35;
    if (selected.length >= Math.max(unitsNeeded + 1, 2) && expectedSum >= targetExpected) {
      break;
    }
    if (selected.length >= Math.min(cap, Math.max(5, unitsNeeded * 4))) {
      break;
    }
  }
  return selected;
}

/**
 * BFS-style expanding-radius donor search:
 * Starts at `radiusKm` (e.g. 5 km). If no donors are found in the current ring,
 * expands outward by `stepKm` (+1 km) per breadth-first ring until donors are
 * found or `maxRadiusKm` (50 km) is reached.
 */
function searchDonorsBfs(db, opts = {}) {
  const initialRadius = Math.max(1, Math.min(50, Number(opts.radiusKm) || 5));
  const stepKm = Math.max(1, Math.min(10, Number(opts.stepKm) || 1));
  const maxRadiusKm = Math.max(initialRadius, Math.min(50, Number(opts.maxRadiusKm) || 50));

  const queue = [initialRadius];
  const visitedRadii = new Set();
  const expansionSteps = [];
  let effectiveRadiusKm = initialRadius;
  let donors = [];

  while (queue.length > 0) {
    const r = queue.shift();
    if (visitedRadii.has(r)) continue;
    visitedRadii.add(r);
    expansionSteps.push(r);
    effectiveRadiusKm = r;

    donors = searchDonors(db, { ...opts, radiusKm: r });
    if (donors.length > 0 || r >= maxRadiusKm) {
      break;
    }
    const nextRadius = Math.min(maxRadiusKm, r + stepKm);
    if (!visitedRadii.has(nextRadius)) {
      queue.push(nextRadius);
    }
  }

  return {
    donors,
    initialRadiusKm: initialRadius,
    effectiveRadiusKm,
    bfsExpanded: effectiveRadiusKm > initialRadius,
    expansionSteps,
  };
}

module.exports = {
  predictAcceptanceProbability,
  computeRankScore,
  searchDonors,
  searchDonorsBfs,
  selectSmartBatch,
};

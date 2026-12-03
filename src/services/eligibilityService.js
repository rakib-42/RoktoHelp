const { getSetting } = require('./settingsService');

function calculateAgeYears(dateOfBirth, now = new Date()) {
  if (!dateOfBirth) return null;
  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return null;
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const m = now.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) {
    age -= 1;
  }
  return age;
}

/**
 * Computes medical rest-interval and account eligibility for a donor (FR-2.2).
 * Does NOT replace hospital medical screening.
 */
function evaluateDonorEligibility(db, donor, now = new Date()) {
  const restConfig = getSetting(db, 'rest_interval_days') || { male: 90, female: 120, other: 120 };
  const restDays = Number(restConfig[donor.gender] ?? restConfig.other ?? 120);
  const age = calculateAgeYears(donor.date_of_birth, now);

  const reasons = [];
  let nextEligibleDate = null;

  if (age === null || age < 18 || age > 65) {
    reasons.push('Age must be between 18 and 65');
  }

  if (donor.last_donation_date) {
    const last = new Date(`${donor.last_donation_date}T00:00:00Z`);
    if (!Number.isNaN(last.getTime())) {
      const nextDate = new Date(last.getTime() + restDays * 86400000);
      if (nextDate > now) {
        nextEligibleDate = nextDate.toISOString().slice(0, 10);
        reasons.push(`Rest interval (${restDays} days) until ${nextEligibleDate}`);
      }
    }
  }

  if (donor.availability_status !== 'available') {
    reasons.push('Donor marked unavailable');
  }
  if (donor.unavailable_until && new Date(donor.unavailable_until) > now) {
    reasons.push(`Unavailable until ${donor.unavailable_until.slice(0, 10)}`);
  }

  const activePenalty = db
    .prepare(
      `SELECT type, ends_at FROM penalties
       WHERE donor_id = ? AND type != 'warning'
         AND starts_at <= datetime('now')
         AND (ends_at IS NULL OR ends_at > datetime('now'))
       ORDER BY id DESC LIMIT 1`
    )
    .get(donor.user_id);

  if (activePenalty) {
    reasons.push(`Account in ${activePenalty.type}`);
  }

  const medicallyEligibleByDate = !nextEligibleDate && age !== null && age >= 18 && age <= 65;

  return {
    eligible: reasons.length === 0,
    medicallyEligibleByDate,
    age,
    restDays,
    nextEligibleDate,
    reasons,
  };
}

module.exports = {
  calculateAgeYears,
  evaluateDonorEligibility,
};

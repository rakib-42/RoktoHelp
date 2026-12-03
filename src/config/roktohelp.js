/**
 * Default configurable RoktoHelp rules (mirrors config/roktohelp.php in PDF Section 2.3 & 3.4.1).
 * Runtime overrides live in the `system_settings` database table, never hard-coded.
 */
const DEFAULT_SETTINGS = {
  rest_interval_days: {
    male: 90,
    female: 120,
    other: 120,
  },
  rank_weights: {
    donations: 0.35,
    response_rate: 0.25,
    reliability: 0.20,
    distance: 0.15,
    recency: 0.05,
  },
  escalation_steps_km: [5, 10, 20, 35, 50],
  response_window_minutes: {
    critical: 10,
    urgent: 30,
    planned: 120,
  },
  select_all_cap: 30,
  per_donor_daily_alert_limit: 3,
  no_response_thresholds: {
    warning: 3,
    timeout_7d: 5,
    timeout_30d: 8,
    no_show_weight: 2,
  },
  terms_version: '2026.2',
};

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

/**
 * Red blood cell compatibility: key = recipient, value = compatible donor blood groups.
 * Exact match always appears first when ranking/sorting.
 */
const COMPATIBLE_DONORS_FOR_RECIPIENT = {
  'O-': ['O-'],
  'O+': ['O+', 'O-'],
  'A-': ['A-', 'O-'],
  'A+': ['A+', 'A-', 'O+', 'O-'],
  'B-': ['B-', 'O-'],
  'B+': ['B+', 'B-', 'O+', 'O-'],
  'AB-': ['AB-', 'A-', 'B-', 'O-'],
  'AB+': ['AB+', 'AB-', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-'],
};

module.exports = {
  DEFAULT_SETTINGS,
  BLOOD_GROUPS,
  COMPATIBLE_DONORS_FOR_RECIPIENT,
};

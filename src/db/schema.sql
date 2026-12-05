PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS blood_groups (
  code TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS blood_group_compatibility (
  donor_group TEXT NOT NULL REFERENCES blood_groups(code) ON DELETE RESTRICT,
  recipient_group TEXT NOT NULL REFERENCES blood_groups(code) ON DELETE RESTRICT,
  PRIMARY KEY (donor_group, recipient_group)
);

CREATE TABLE IF NOT EXISTS areas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id INTEGER REFERENCES areas(id) ON DELETE RESTRICT,
  level TEXT NOT NULL CHECK (level IN ('division', 'district', 'upazila', 'area')),
  name TEXT NOT NULL,
  name_bn TEXT,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name_enc TEXT NOT NULL,
  name_masked TEXT NOT NULL,
  email_hash TEXT UNIQUE,
  email_enc TEXT,
  phone_hash TEXT UNIQUE,
  phone_enc TEXT,
  password_hash TEXT,
  token_version INTEGER NOT NULL DEFAULT 1,
  email_verified_at TEXT,
  phone_verified_at TEXT,
  is_verified_user INTEGER NOT NULL DEFAULT 0,
  show_phone INTEGER NOT NULL DEFAULT 0,
  show_email INTEGER NOT NULL DEFAULT 0,
  warnings_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'banned', 'deleted')),
  preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('bn', 'en')),
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (email_hash IS NOT NULL OR phone_hash IS NOT NULL OR status = 'deleted')
);

CREATE TABLE IF NOT EXISTS donors (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
  blood_group TEXT NOT NULL REFERENCES blood_groups(code) ON DELETE RESTRICT,
  date_of_birth TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('male', 'female', 'other')),
  area_id INTEGER NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
  manual_location TEXT,
  lat_fuzzed REAL NOT NULL,
  lng_fuzzed REAL NOT NULL,
  last_donation_date TEXT,
  availability_status TEXT NOT NULL DEFAULT 'available' CHECK (availability_status IN ('available', 'unavailable')),
  unavailable_until TEXT,
  quiet_hours_start TEXT,
  quiet_hours_end TEXT,
  verification_level INTEGER NOT NULL DEFAULT 1 CHECK (verification_level IN (1, 2, 3)),
  verified_group_badge INTEGER NOT NULL DEFAULT 0,
  health_declared_at TEXT,
  health_notes_enc TEXT,
  hidden_from_search INTEGER NOT NULL DEFAULT 0,
  successful_donations INTEGER NOT NULL DEFAULT 0,
  alerts_received INTEGER NOT NULL DEFAULT 0,
  alerts_responded INTEGER NOT NULL DEFAULT 0,
  no_shows INTEGER NOT NULL DEFAULT 0,
  rank_score REAL NOT NULL DEFAULT 5.0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_donors_geo ON donors(lat_fuzzed, lng_fuzzed);
CREATE INDEX IF NOT EXISTS idx_donors_eligibility ON donors(blood_group, availability_status, hidden_from_search, last_donation_date);
CREATE INDEX IF NOT EXISTS idx_donors_rank ON donors(rank_score DESC);

CREATE TABLE IF NOT EXISTS requesters (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
  active_request_limit INTEGER NOT NULL DEFAULT 3,
  trust_flag TEXT NOT NULL DEFAULT 'normal' CHECK (trust_flag IN ('normal', 'watch'))
);

CREATE TABLE IF NOT EXISTS admins (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
  admin_level TEXT NOT NULL DEFAULT 'moderator' CHECK (admin_level IN ('moderator', 'super_admin'))
);

CREATE TABLE IF NOT EXISTS hospitals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  name_bn TEXT,
  address TEXT,
  area_id INTEGER NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  phone TEXT,
  help_desk_phone TEXT,
  blood_bank_phone TEXT,
  category TEXT NOT NULL DEFAULT 'General Hospital',
  is_verified INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_hospitals_geo ON hospitals(lat, lng);

CREATE TABLE IF NOT EXISTS blood_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  requester_id INTEGER NOT NULL REFERENCES requesters(user_id) ON DELETE RESTRICT,
  hospital_id INTEGER REFERENCES hospitals(id) ON DELETE RESTRICT,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  location_label TEXT,
  blood_group TEXT NOT NULL REFERENCES blood_groups(code) ON DELETE RESTRICT,
  units_needed INTEGER NOT NULL CHECK (units_needed >= 1 AND units_needed <= 10),
  units_accepted INTEGER NOT NULL DEFAULT 0,
  urgency TEXT NOT NULL CHECK (urgency IN ('critical', 'urgent', 'planned')),
  needed_by TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  contact_phone_enc TEXT NOT NULL,
  note TEXT,
  alert_mode TEXT NOT NULL DEFAULT 'best_n' CHECK (alert_mode IN ('best_n', 'selected', 'all_eligible')),
  current_radius_km INTEGER NOT NULL DEFAULT 5,
  max_radius_km INTEGER NOT NULL DEFAULT 50,
  escalation_step INTEGER NOT NULL DEFAULT 0,
  next_escalation_at TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('draft', 'open', 'filled', 'completed', 'expired', 'cancelled')),
  flagged INTEGER NOT NULL DEFAULT 0,
  flag_reason TEXT,
  request_fingerprint TEXT NOT NULL,
  published_at TEXT,
  closed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_requests_status_needed ON blood_requests(status, needed_by);
CREATE INDEX IF NOT EXISTS idx_requests_requester ON blood_requests(requester_id);
CREATE INDEX IF NOT EXISTS idx_requests_fingerprint ON blood_requests(request_fingerprint, created_at);

CREATE TABLE IF NOT EXISTS request_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES blood_requests(id) ON DELETE RESTRICT,
  donor_id INTEGER NOT NULL REFERENCES donors(user_id) ON DELETE RESTRICT,
  batch_no INTEGER NOT NULL DEFAULT 1,
  radius_km INTEGER NOT NULL,
  rank_position INTEGER NOT NULL,
  predicted_probability REAL,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('queued', 'sent', 'viewed', 'accepted', 'declined', 'no_response', 'closed', 'unreachable')),
  sent_at TEXT,
  viewed_at TEXT,
  responded_at TEXT,
  response_deadline TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  token_expires_at TEXT NOT NULL,
  UNIQUE(request_id, donor_id)
);

CREATE INDEX IF NOT EXISTS idx_alerts_status_deadline ON request_alerts(status, response_deadline);
CREATE INDEX IF NOT EXISTS idx_alerts_donor_status ON request_alerts(donor_id, status);

CREATE TABLE IF NOT EXISTS alert_events (
  alert_id INTEGER NOT NULL REFERENCES request_alerts(id) ON DELETE RESTRICT,
  seq_no INTEGER NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('queued', 'sent', 'delivered', 'failed', 'viewed', 'accepted', 'declined', 'reminder_sent', 'timed_out')),
  channel TEXT NOT NULL CHECK (channel IN ('email', 'sms', 'in_app')),
  detail TEXT,
  occurred_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (alert_id, seq_no)
);

CREATE TABLE IF NOT EXISTS donations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  alert_id INTEGER NOT NULL UNIQUE REFERENCES request_alerts(id) ON DELETE RESTRICT,
  request_id INTEGER NOT NULL REFERENCES blood_requests(id) ON DELETE RESTRICT,
  donor_id INTEGER NOT NULL REFERENCES donors(user_id) ON DELETE RESTRICT,
  donated_on TEXT,
  donor_confirmed_at TEXT,
  requester_confirmed_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'disputed', 'no_show')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS penalties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  donor_id INTEGER NOT NULL REFERENCES donors(user_id) ON DELETE RESTRICT,
  type TEXT NOT NULL CHECK (type IN ('warning', 'timeout_7d', 'timeout_30d', 'ban')),
  reason TEXT NOT NULL CHECK (reason IN ('no_response', 'no_show', 'abuse', 'false_info', 'fake_request')),
  starts_at TEXT NOT NULL,
  ends_at TEXT,
  issued_by INTEGER REFERENCES admins(user_id) ON DELETE RESTRICT,
  appeal_status TEXT NOT NULL DEFAULT 'none' CHECK (appeal_status IN ('none', 'pending', 'accepted', 'rejected')),
  appeal_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_penalties_donor_ends ON penalties(donor_id, ends_at);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  target_type TEXT NOT NULL CHECK (target_type IN ('request', 'user')),
  target_request_id INTEGER REFERENCES blood_requests(id) ON DELETE RESTRICT,
  target_user_id INTEGER REFERENCES users(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed', 'actioned')),
  reviewed_by INTEGER REFERENCES admins(user_id) ON DELETE RESTRICT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (
    (target_type = 'request' AND target_request_id IS NOT NULL AND target_user_id IS NULL) OR
    (target_type = 'user' AND target_user_id IS NOT NULL AND target_request_id IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  type TEXT NOT NULL CHECK (type IN ('alert', 'reminder', 'otp', 'filled', 'system')),
  channel TEXT NOT NULL CHECK (channel IN ('email', 'sms', 'in_app')),
  request_id INTEGER REFERENCES blood_requests(id) ON DELETE RESTRICT,
  alert_id INTEGER REFERENCES request_alerts(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, read_at);

CREATE TABLE IF NOT EXISTS otp_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE RESTRICT,
  target_hash TEXT NOT NULL,
  target_masked TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('register', 'login', 'guest_request', 'password_reset')),
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_otp_lookup ON otp_codes(target_hash, purpose, expires_at);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  alert_id INTEGER NOT NULL REFERENCES request_alerts(id) ON DELETE CASCADE,
  request_id INTEGER NOT NULL REFERENCES blood_requests(id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('donor', 'requester')),
  ciphertext TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_chat_alert ON chat_messages(alert_id, id);

CREATE TABLE IF NOT EXISTS direct_notify_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  donor_id INTEGER NOT NULL REFERENCES donors(user_id) ON DELETE RESTRICT,
  hospital_id INTEGER,
  blood_group TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_direct_notify_pair ON direct_notify_logs(requester_id, donor_id, created_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER REFERENCES users(id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER,
  old_values TEXT,
  new_values TEXT,
  ip_masked TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs(actor_id, created_at);

CREATE TABLE IF NOT EXISTS system_settings (
  setting_key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  description TEXT,
  updated_by INTEGER REFERENCES admins(user_id) ON DELETE RESTRICT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS access_verifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_jti TEXT NOT NULL UNIQUE,
  terms_version TEXT NOT NULL,
  terms_accepted_at TEXT NOT NULL,
  lat_fuzzed REAL NOT NULL,
  lng_fuzzed REAL NOT NULL,
  area_label TEXT,
  ip_masked TEXT,
  verified_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS untrust_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  donor_id INTEGER NOT NULL REFERENCES donors(user_id) ON DELETE RESTRICT,
  request_id INTEGER REFERENCES blood_requests(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_untrust_donor ON untrust_reports(donor_id, created_at);

CREATE TABLE IF NOT EXISTS accident_incidents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  article_url_hash TEXT NOT NULL UNIQUE,
  article_url TEXT,
  headline TEXT NOT NULL,
  news_source TEXT,
  published_at TEXT,
  accident_location TEXT,
  severity TEXT NOT NULL DEFAULT 'urgent' CHECK (severity IN ('critical', 'urgent', 'moderate')),
  likely_blood_needed INTEGER NOT NULL DEFAULT 0,
  is_medical_emergency INTEGER NOT NULL DEFAULT 1,
  summary_en TEXT,
  summary_bn TEXT,
  matched_hospital_id INTEGER REFERENCES hospitals(id) ON DELETE SET NULL,
  matched_hospital_name TEXT,
  matched_hospital_name_bn TEXT,
  matched_hospital_address TEXT,
  matched_hospital_area TEXT,
  matched_hospital_lat REAL,
  matched_hospital_lng REAL,
  matched_hospital_help_desk_phone TEXT,
  matched_hospital_blood_bank_phone TEXT,
  matched_by TEXT,
  ai_confidence REAL NOT NULL DEFAULT 0.0,
  ai_model TEXT,
  detection_source TEXT NOT NULL DEFAULT 'ai_news' CHECK (detection_source IN ('ai_news', 'manual')),
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified', 'verified', 'rejected')),
  broadcast_status TEXT NOT NULL DEFAULT 'draft' CHECK (broadcast_status IN ('draft', 'approved', 'rejected')),
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_accident_incidents_broadcast ON accident_incidents(broadcast_status, created_at);

-- Migration 015: Seed 30 demo donors across Savar, Uttara, and Mirpur + approved accident emergency broadcasts
-- Idempotent migration: safe to re-run without duplicating records.

WITH seed_donors (
  name, name_masked, email, phone, blood_group, gender, area_id,
  manual_location, lat_fuzzed, lng_fuzzed, last_donation_date,
  successful_donations, rank_score
) AS (
  VALUES
    -- Savar (area_id = 22, ~23.8583, 90.2667) - 10 donors
    ('Sajibur Rahman', 'S****** R*****', 'savar.donor01@roktohelp.demo', '+8801712100101', 'O+', 'male', 22, 'Savar Bus Stand, Dhaka', 23.8574, 90.2651, (CURRENT_DATE - INTERVAL '125 days')::date, 5, 8.6),
    ('Mitu Akter', 'M*** A****', 'savar.donor02@roktohelp.demo', '+8801712100102', 'A+', 'female', 22, 'Thana Stand, Savar, Dhaka', 23.8551, 90.2688, (CURRENT_DATE - INTERVAL '150 days')::date, 3, 8.1),
    ('Tariqul Islam', 'T****** I****', 'savar.donor03@roktohelp.demo', '+8801712100103', 'B+', 'male', 22, 'Bank Town, Savar, Dhaka', 23.8492, 90.2615, (CURRENT_DATE - INTERVAL '110 days')::date, 7, 8.9),
    ('Nadia Sultana', 'N**** S******', 'savar.donor04@roktohelp.demo', '+8801712100104', 'O-', 'female', 22, 'Enam Medical Road, Savar', 23.8533, 90.2649, (CURRENT_DATE - INTERVAL '170 days')::date, 4, 9.0),
    ('Rakibul Hasan', 'R****** H****', 'savar.donor05@roktohelp.demo', '+8801712100105', 'AB+', 'male', 22, 'Radio Colony, Savar, Dhaka', 23.8641, 90.2672, (CURRENT_DATE - INTERVAL '105 days')::date, 2, 7.8),
    ('Fariha Tabassum', 'F***** T*******', 'savar.donor06@roktohelp.demo', '+8801712100106', 'A-', 'female', 22, 'Genda, Savar, Dhaka', 23.8458, 90.2584, NULL::date, 1, 7.6),
    ('Mahfuzur Rahman', 'M******* R*****', 'savar.donor07@roktohelp.demo', '+8801712100107', 'B-', 'male', 22, 'Hemayetpur, Savar, Dhaka', 23.7962, 90.2718, (CURRENT_DATE - INTERVAL '140 days')::date, 6, 8.7),
    ('Sharmin Nahar', 'S****** N****', 'savar.donor08@roktohelp.demo', '+8801712100108', 'O+', 'female', 22, 'CRP Road, Savar, Dhaka', 23.8615, 90.2597, (CURRENT_DATE - INTERVAL '135 days')::date, 4, 8.3),
    ('Ashraful Alam', 'A******* A***', 'savar.donor09@roktohelp.demo', '+8801712100109', 'A+', 'male', 22, 'Jahangirnagar Gate, Savar', 23.8794, 90.2695, (CURRENT_DATE - INTERVAL '115 days')::date, 8, 9.1),
    ('Sumaiya Khatun', 'S****** K*****', 'savar.donor10@roktohelp.demo', '+8801712100110', 'AB-', 'female', 22, 'Ashulia Bazar, Savar, Dhaka', 23.8921, 90.3014, (CURRENT_DATE - INTERVAL '160 days')::date, 3, 8.2),

    -- Uttara (area_id = 16, ~23.8759, 90.3795) - 10 donors
    ('Zahirul Islam', 'Z****** I****', 'uttara.donor01@roktohelp.demo', '+8801712200101', 'O+', 'male', 16, 'Uttara Sector 10, Dhaka', 23.8842, 90.3881, (CURRENT_DATE - INTERVAL '120 days')::date, 9, 9.2),
    ('Tasnim Zara', 'T***** Z***', 'uttara.donor02@roktohelp.demo', '+8801712200102', 'B+', 'female', 16, 'Uttara Sector 7, Dhaka', 23.8685, 90.3982, (CURRENT_DATE - INTERVAL '145 days')::date, 4, 8.4),
    ('Naimur Rashid', 'N***** R*****', 'uttara.donor03@roktohelp.demo', '+8801712200103', 'A+', 'male', 16, 'Uttara Sector 11, Dhaka', 23.8768, 90.3834, (CURRENT_DATE - INTERVAL '100 days')::date, 6, 8.6),
    ('Maliha Chowdhury', 'M***** C********', 'uttara.donor04@roktohelp.demo', '+8801712200104', 'O-', 'female', 16, 'Uttara Sector 3, Dhaka', 23.8614, 90.3951, (CURRENT_DATE - INTERVAL '180 days')::date, 5, 8.9),
    ('Saifuddin Ahmed', 'S******** A****', 'uttara.donor05@roktohelp.demo', '+8801712200105', 'AB+', 'male', 16, 'Abdullahpur, Uttara, Dhaka', 23.8805, 90.4008, (CURRENT_DATE - INTERVAL '130 days')::date, 3, 8.0),
    ('Raisa Karim', 'R**** K****', 'uttara.donor06@roktohelp.demo', '+8801712200106', 'B-', 'female', 16, 'Uttara Sector 13, Dhaka', 23.8712, 90.3765, NULL::date, 2, 7.9),
    ('Iftekhar Hossain', 'I******* H******', 'uttara.donor07@roktohelp.demo', '+8801712200107', 'A-', 'male', 16, 'Diabari, Uttara, Dhaka', 23.8691, 90.3642, (CURRENT_DATE - INTERVAL '112 days')::date, 7, 8.8),
    ('Sabina Yasmin', 'S***** Y*****', 'uttara.donor08@roktohelp.demo', '+8801712200108', 'O+', 'female', 16, 'Uttara Sector 6, Dhaka', 23.8739, 90.4024, (CURRENT_DATE - INTERVAL '155 days')::date, 4, 8.3),
    ('Tanmay Das', 'T***** D**', 'uttara.donor09@roktohelp.demo', '+8801712200109', 'B+', 'male', 16, 'Azampur, Uttara, Dhaka', 23.8672, 90.4001, (CURRENT_DATE - INTERVAL '98 days')::date, 11, 9.4),
    ('humayra Jannat', 'H****** J*****', 'uttara.donor10@roktohelp.demo', '+8801712200110', 'AB-', 'female', 16, 'Uttara Sector 14, Dhaka', 23.8678, 90.3719, (CURRENT_DATE - INTERVAL '165 days')::date, 2, 7.8),

    -- Mirpur (area_id = 15, ~23.8069, 90.3687) - 10 donors
    ('Mushfiqur Rahim', 'M******** R****', 'mirpur.donor01@roktohelp.demo', '+8801712300101', 'O+', 'male', 15, 'Mirpur 10 Circle, Dhaka', 23.8069, 90.3685, (CURRENT_DATE - INTERVAL '118 days')::date, 10, 9.3),
    ('Nusrat Faria', 'N***** F****', 'mirpur.donor02@roktohelp.demo', '+8801712300102', 'A+', 'female', 15, 'Mirpur 11, Dhaka', 23.8165, 90.3652, (CURRENT_DATE - INTERVAL '150 days')::date, 5, 8.5),
    ('Shafiqul Islam', 'S******* I****', 'mirpur.donor03@roktohelp.demo', '+8801712300103', 'B+', 'male', 15, 'Mirpur 1, Dhaka', 23.7984, 90.3536, (CURRENT_DATE - INTERVAL '104 days')::date, 6, 8.7),
    ('Anika Rahman', 'A**** R*****', 'mirpur.donor04@roktohelp.demo', '+8801712300104', 'O-', 'female', 15, 'Mirpur 12, Pallabi, Dhaka', 23.8271, 90.3641, (CURRENT_DATE - INTERVAL '175 days')::date, 4, 8.8),
    ('Hasibul Hasan', 'H****** H****', 'mirpur.donor05@roktohelp.demo', '+8801712300105', 'AB+', 'male', 15, 'Kazipara, Mirpur, Dhaka', 23.7975, 90.3728, (CURRENT_DATE - INTERVAL '128 days')::date, 3, 8.0),
    ('Tanjila Akter', 'T****** A****', 'mirpur.donor06@roktohelp.demo', '+8801712300106', 'A-', 'female', 15, 'Shewrapara, Mirpur, Dhaka', 23.7912, 90.3754, NULL::date, 2, 7.9),
    ('Kawsar Ahmed', 'K***** A****', 'mirpur.donor07@roktohelp.demo', '+8801712300107', 'B-', 'male', 15, 'Mirpur 2, Stadium Road, Dhaka', 23.8058, 90.3612, (CURRENT_DATE - INTERVAL '142 days')::date, 8, 9.0),
    ('Lamia Islam', 'L**** I****', 'mirpur.donor08@roktohelp.demo', '+8801712300108', 'O+', 'female', 15, 'Mirpur 14, Kafrul, Dhaka', 23.7989, 90.3865, (CURRENT_DATE - INTERVAL '160 days')::date, 3, 8.2),
    ('Fahim Shahriar', 'F**** S*******', 'mirpur.donor09@roktohelp.demo', '+8801712300109', 'A+', 'male', 15, 'Rupnagar, Mirpur, Dhaka', 23.8174, 90.3549, (CURRENT_DATE - INTERVAL '108 days')::date, 7, 8.8),
    ('Jannatul Ferdous', 'J******* F******', 'mirpur.donor10@roktohelp.demo', '+8801712300110', 'AB-', 'female', 15, 'Paikpara, Mirpur, Dhaka', 23.7863, 90.3568, (CURRENT_DATE - INTERVAL '148 days')::date, 4, 8.4)
),
ins_users AS (
  INSERT INTO public.users (
    auth_uid, name, name_masked, email, phone,
    email_verified_at, is_verified_user, show_phone, show_email,
    status, preferred_language
  )
  SELECT
    NULL,
    sd.name,
    sd.name_masked,
    sd.email,
    sd.phone,
    NOW(),
    TRUE,
    TRUE,
    FALSE,
    'active',
    'en'
  FROM seed_donors sd
  ON CONFLICT (email) DO NOTHING
  RETURNING id, email
),
all_seed_users AS (
  SELECT u.id, u.email
  FROM public.users u
  JOIN seed_donors sd ON sd.email = u.email
)
INSERT INTO public.donors (
  user_id, blood_group, date_of_birth, gender, area_id, manual_location,
  lat_fuzzed, lng_fuzzed, last_donation_date, availability_status,
  verification_level, verified_group_badge, health_declared_at,
  hidden_from_search, successful_donations, alerts_received, alerts_responded,
  no_shows, rank_score
)
SELECT
  asu.id,
  sd.blood_group,
  DATE '1997-06-15',
  sd.gender,
  sd.area_id,
  sd.manual_location,
  sd.lat_fuzzed,
  sd.lng_fuzzed,
  sd.last_donation_date,
  'available',
  2,
  TRUE,
  NOW(),
  FALSE,
  sd.successful_donations,
  sd.successful_donations + 1,
  sd.successful_donations,
  0,
  sd.rank_score
FROM all_seed_users asu
JOIN seed_donors sd ON sd.email = asu.email
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.requesters (user_id, active_request_limit, trust_flag)
SELECT u.id, 3, 'normal'
FROM public.users u
WHERE u.email LIKE 'savar.donor%@roktohelp.demo'
   OR u.email LIKE 'uttara.donor%@roktohelp.demo'
   OR u.email LIKE 'mirpur.donor%@roktohelp.demo'
ON CONFLICT (user_id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('public.users', 'id'), COALESCE((SELECT MAX(id) FROM public.users), 1));

-- Ensure public.accident_incidents exists so live broadcasts can be stored & displayed
CREATE TABLE IF NOT EXISTS public.accident_incidents (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  article_url_hash TEXT NOT NULL UNIQUE,
  article_url TEXT,
  headline TEXT NOT NULL,
  news_source TEXT,
  published_at TIMESTAMPTZ,
  accident_location TEXT,
  severity TEXT NOT NULL DEFAULT 'urgent' CHECK (severity IN ('critical', 'urgent', 'moderate')),
  likely_blood_needed BOOLEAN NOT NULL DEFAULT FALSE,
  is_medical_emergency BOOLEAN NOT NULL DEFAULT TRUE,
  summary_en TEXT,
  summary_bn TEXT,
  matched_hospital_id BIGINT REFERENCES public.hospitals(id) ON DELETE SET NULL,
  matched_hospital_name TEXT,
  matched_hospital_name_bn TEXT,
  matched_hospital_address TEXT,
  matched_hospital_area TEXT,
  matched_hospital_lat DOUBLE PRECISION,
  matched_hospital_lng DOUBLE PRECISION,
  matched_hospital_help_desk_phone TEXT,
  matched_hospital_blood_bank_phone TEXT,
  matched_by TEXT,
  ai_confidence DOUBLE PRECISION NOT NULL DEFAULT 0.0,
  ai_model TEXT,
  detection_source TEXT NOT NULL DEFAULT 'ai_news' CHECK (detection_source IN ('ai_news', 'manual')),
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified', 'verified', 'rejected')),
  broadcast_status TEXT NOT NULL DEFAULT 'draft' CHECK (broadcast_status IN ('draft', 'approved', 'rejected')),
  reviewed_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_accident_incidents_broadcast_created
  ON public.accident_incidents(broadcast_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_accident_incidents_verification
  ON public.accident_incidents(verification_status, created_at DESC);

ALTER TABLE public.accident_incidents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read approved accident incidents" ON public.accident_incidents;
CREATE POLICY "Public read approved accident incidents"
  ON public.accident_incidents
  FOR SELECT
  TO anon, authenticated
  USING (broadcast_status = 'approved');

DROP POLICY IF EXISTS "Admins full access accident incidents" ON public.accident_incidents;
CREATE POLICY "Admins full access accident incidents"
  ON public.accident_incidents
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.admins a
      JOIN public.users u ON u.id = a.user_id
      WHERE u.auth_uid = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.admins a
      JOIN public.users u ON u.id = a.user_id
      WHERE u.auth_uid = auth.uid()
    )
  );

GRANT SELECT ON public.accident_incidents TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.accident_incidents TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.accident_incidents_id_seq TO authenticated;

-- Approved Emergency Accident Broadcasts (past accident cases with matched hospital names)
INSERT INTO public.accident_incidents (
  article_url_hash, article_url, headline, news_source, published_at,
  accident_location, severity, likely_blood_needed, is_medical_emergency,
  summary_en, summary_bn,
  matched_hospital_id, matched_hospital_name, matched_hospital_name_bn,
  matched_hospital_address, matched_hospital_area,
  matched_hospital_lat, matched_hospital_lng,
  matched_hospital_help_desk_phone, matched_hospital_blood_bank_phone,
  matched_by, ai_confidence, ai_model, detection_source,
  verification_status, broadcast_status, reviewed_at
) VALUES
(
  'seed_savar_enam_highway_2026_01',
  'https://roktohelp.demo/incidents/savar-dhaka-aricha-highway',
  'Multi-vehicle collision on Dhaka-Aricha Highway near Savar leaves 8 injured; urgent blood needed at Enam Medical',
  'Bangladesh Emergency Desk',
  NOW() - INTERVAL '3 hours',
  'Dhaka-Aricha Highway, Savar, Dhaka',
  'critical',
  TRUE,
  TRUE,
  'Eight commuters were injured in a bus-truck collision near Savar Bus Stand and admitted to Enam Medical College Hospital. O+ and B+ blood units are urgently requested.',
  'সাভার বাসস্ট্যান্ডের কাছে ঢাকা-আরিচা মহাসড়কে বাস-ট্রাক সংঘর্ষে ৮ জন আহত হয়ে এনাম মেডিকেল কলেজ হাসপাতালে ভর্তি হয়েছেন। জরুরি ভিত্তিতে O+ ও B+ রক্তের প্রয়োজন।',
  NULL,
  'Enam Medical College Hospital',
  'এনাম মেডিকেল কলেজ হাসপাতাল',
  '9/3 Parboti Nagar, Thana Stand, Savar, Dhaka 1340',
  'Savar',
  23.8529,
  90.2644,
  '+8801716358146',
  '+8801716358146',
  'hospital_mention',
  0.94,
  'manual-verified-seed',
  'manual',
  'verified',
  'approved',
  NOW() - INTERVAL '2 hours'
),
(
  'seed_uttara_kuwait_friendship_2026_02',
  'https://roktohelp.demo/incidents/uttara-airport-road-crash',
  'Microbus overturns near Uttara House Building; 5 trauma patients shifted to Kuwait Bangladesh Friendship Hospital',
  'Dhaka Traffic Alert',
  NOW() - INTERVAL '6 hours',
  'Airport Road, Uttara Sector 7, Dhaka',
  'urgent',
  TRUE,
  TRUE,
  'Five passengers suffered trauma injuries after a microbus overturned near Uttara House Building flyover. Patients are receiving emergency care at Kuwait Bangladesh Friendship Govt. Hospital.',
  'উত্তরা হাউস বিল্ডিং ফ্লাইওভারের কাছে মাইক্রোবাস উল্টে ৫ জন আহত হয়েছেন। আহতরা কুয়েত বাংলাদেশ মৈত্রী সরকারি হাসপাতালে চিকিৎসাধীন রয়েছেন।',
  NULL,
  'Kuwait Bangladesh Friendship Govt. Hospital',
  'কুয়েত বাংলাদেশ মৈত্রী সরকারি হাসপাতাল',
  'Isakha Avenue, Sector 6, Uttara, Dhaka 1230',
  'Uttara',
  23.8751,
  90.3991,
  '+880248954004',
  '+880248954004',
  'hospital_mention',
  0.92,
  'manual-verified-seed',
  'manual',
  'verified',
  'approved',
  NOW() - INTERVAL '5 hours'
),
(
  'seed_mirpur_nitor_trauma_2026_03',
  'https://roktohelp.demo/incidents/mirpur-10-bus-collision',
  'City bus crash near Mirpur-10 roundabout injures 6; critical orthopedic cases referred to NITOR (Pongu Hospital)',
  'Metro Accident Monitor',
  NOW() - INTERVAL '9 hours',
  'Mirpur-10 Roundabout, Dhaka',
  'critical',
  TRUE,
  TRUE,
  'Six pedestrians and commuters were injured near Mirpur-10 intersection. Critical orthopedic trauma patients were rushed to NITOR (Pongu Hospital) with A+ and O- blood needed.',
  'মিরপুর-১০ গোলচত্বরের কাছে বাস দুর্ঘটনায় ৬ জন আহত হয়েছেন। গুরুতর আহতদের পঙ্গু হাসপাতালে (নিটোর) নেওয়া হয়েছে এবং A+ ও O- রক্তের প্রয়োজন।',
  NULL,
  'National Institute of Traumatology and Orthopaedic Rehabilitation (NITOR)',
  'জাতীয় অর্থোপেডিক হাসপাতাল ও পুনর্বাসন প্রতিষ্ঠান (পঙ্গু হাসপাতাল)',
  'Sher-e-Bangla Nagar, Agargaon-Mirpur Link Rd, Dhaka 1207',
  'Mirpur',
  23.7745,
  90.3698,
  '+880258152304',
  '+880258152304',
  'hospital_mention',
  0.95,
  'manual-verified-seed',
  'manual',
  'verified',
  'approved',
  NOW() - INTERVAL '8 hours'
),
(
  'seed_kurmitola_airport_highway_2026_04',
  'https://roktohelp.demo/incidents/kurmitola-airport-road-accident',
  'Night truck-pickup collision near Kurmitola Flyover; 4 injured admitted to Kurmitola General Hospital',
  'Bangladesh Emergency Desk',
  NOW() - INTERVAL '14 hours',
  'Kurmitola / Airport Road, Dhaka',
  'urgent',
  TRUE,
  TRUE,
  'Four people sustained injuries in a late-night collision near Kurmitola Flyover and were admitted to Kurmitola General Hospital emergency ward.',
  'কুর্মিটোলা ফ্লাইওভারের কাছে ট্রাক-পিকআপ সংঘর্ষে ৪ জন আহত হয়ে কুর্মিটোলা জেনারেল হাসপাতালে ভর্তি হয়েছেন।',
  8,
  'Kurmitola General Hospital',
  'কুর্মিটোলা জেনারেল হাসপাতাল',
  'New Airport Rd, Cantonment, Dhaka',
  'Kurmitola / Cantonment',
  23.8186,
  90.4089,
  '+880255062350',
  '+880255062350',
  'hospital_mention',
  0.90,
  'manual-verified-seed',
  'manual',
  'verified',
  'approved',
  NOW() - INTERVAL '12 hours'
),
(
  'seed_savar_hemayetpur_fire_2026_05',
  'https://roktohelp.demo/incidents/hemayetpur-savar-factory-burn',
  'Industrial boiler accident in Hemayetpur, Savar injures 4 workers; severe cases transferred to Dhaka Medical Burn & Trauma',
  'Dhaka Industrial Safety Watch',
  NOW() - INTERVAL '1 day',
  'Hemayetpur, Savar, Dhaka',
  'critical',
  TRUE,
  TRUE,
  'Four workers were injured in an industrial incident at Hemayetpur, Savar. Two critical patients were transferred to Dhaka Medical College Hospital for emergency blood and plasma support.',
  'সাভারের হেমায়েতপুরে কারখানার দুর্ঘটনায় ৪ জন শ্রমিক আহত হয়েছেন। গুরুতর ২ জনকে ঢাকা মেডিকেল কলেজ হাসপাতালে স্থানান্তর করা হয়েছে।',
  1,
  'Dhaka Medical College Hospital',
  'ঢাকা মেডিকেল কলেজ হাসপাতাল',
  'Secretariat Rd, Shahbagh, Dhaka 1000',
  'Shahbagh',
  23.7259,
  90.3976,
  '+880255165088',
  '+880255165088',
  'hospital_mention',
  0.91,
  'manual-verified-seed',
  'manual',
  'verified',
  'approved',
  NOW() - INTERVAL '20 hours'
)
ON CONFLICT (article_url_hash) DO NOTHING;

SELECT setval(pg_get_serial_sequence('public.accident_incidents', 'id'), COALESCE((SELECT MAX(id) FROM public.accident_incidents), 1));

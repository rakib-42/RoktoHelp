-- RoktoHelp Seed Data Migration
-- Migration 004: Blood groups, compatibility matrix, Bangladesh areas, verified hospitals, system settings

INSERT INTO public.blood_groups (code) VALUES
  ('A+'), ('A-'), ('B+'), ('B-'), ('AB+'), ('AB-'), ('O+'), ('O-')
ON CONFLICT (code) DO NOTHING;

-- Recipient compatibility: (donor_group, recipient_group)
INSERT INTO public.blood_group_compatibility (donor_group, recipient_group) VALUES
  ('O-', 'O-'), ('O-', 'O+'), ('O-', 'A-'), ('O-', 'A+'), ('O-', 'B-'), ('O-', 'B+'), ('O-', 'AB-'), ('O-', 'AB+'),
  ('O+', 'O+'), ('O+', 'A+'), ('O+', 'B+'), ('O+', 'AB+'),
  ('A-', 'A-'), ('A-', 'A+'), ('A-', 'AB-'), ('A-', 'AB+'),
  ('A+', 'A+'), ('A+', 'AB+'),
  ('B-', 'B-'), ('B-', 'B+'), ('B-', 'AB-'), ('B-', 'AB+'),
  ('B+', 'B+'), ('B+', 'AB+'),
  ('AB-', 'AB-'), ('AB-', 'AB+'),
  ('AB+', 'AB+')
ON CONFLICT (donor_group, recipient_group) DO NOTHING;

-- Core Areas (Idempotent seed by id)
INSERT INTO public.areas (id, parent_id, level, name, name_bn, latitude, longitude) VALUES
  (1, NULL, 'division', 'Dhaka Division', 'ঢাকা বিভাগ', 23.8103, 90.4125),
  (2, NULL, 'division', 'Chattogram Division', 'চট্টগ্রাম বিভাগ', 22.3569, 91.7832),
  (3, NULL, 'division', 'Rajshahi Division', 'রাজশাহী বিভাগ', 24.3745, 88.6042),
  (4, NULL, 'division', 'Khulna Division', 'খুলনা বিভাগ', 22.8456, 89.5403),
  (5, NULL, 'division', 'Sylhet Division', 'সিলেট বিভাগ', 24.8949, 91.8687),
  (6, NULL, 'division', 'Barishal Division', 'বরিশাল বিভাগ', 22.7010, 90.3535),
  (7, NULL, 'division', 'Rangpur Division', 'রংপুর বিভাগ', 25.7439, 89.2752),
  (8, NULL, 'division', 'Mymensingh Division', 'ময়মনসিংহ বিভাগ', 24.7471, 90.4203),
  (9, 1, 'district', 'Dhaka', 'ঢাকা', 23.8103, 90.4125),
  (10, 9, 'area', 'Shahbagh', 'শাহবাগ', 23.7389, 90.3958),
  (11, 9, 'area', 'Dhanmondi', 'ধানমন্ডি', 23.7461, 90.3742),
  (12, 9, 'area', 'Panthapath', 'পান্থপথ', 23.7525, 90.3869),
  (13, 9, 'area', 'Gulshan', 'গুলশান', 23.7925, 90.4078),
  (14, 9, 'area', 'Bashundhara R/A', 'বসুন্ধরা আ/এ', 23.8135, 90.4314),
  (15, 9, 'area', 'Mirpur', 'মিরপুর', 23.8069, 90.3687),
  (16, 9, 'area', 'Uttara', 'উত্তরা', 23.8759, 90.3795),
  (17, 9, 'area', 'Kurmitola / Cantonment', 'কুর্মিটোলা', 23.8206, 90.4094),
  (18, 9, 'area', 'Mohakhali', 'মহাখালী', 23.7776, 90.4054),
  (19, 9, 'area', 'Mugda', 'মুগদা', 23.7324, 90.4301),
  (20, 9, 'area', 'Mohammadpur', 'মোহাম্মদপুর', 23.7654, 90.3587),
  (21, 9, 'area', 'Motijheel', 'মতিঝিল', 23.7330, 90.4172),
  (22, 9, 'upazila', 'Savar', 'সাভার', 23.8583, 90.2667),
  (23, 2, 'district', 'Chattogram', 'চট্টগ্রাম', 22.3569, 91.7832),
  (24, 3, 'district', 'Rajshahi', 'রাজশাহী', 24.3745, 88.6042),
  (25, 4, 'district', 'Khulna', 'খুলনা', 22.8456, 89.5403),
  (26, 5, 'district', 'Sylhet', 'সিলেট', 24.8949, 91.8687)
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('public.areas', 'id'), COALESCE((SELECT MAX(id) FROM public.areas), 1));

-- Verified Hospitals
INSERT INTO public.hospitals (id, name, name_bn, address, area_id, lat, lng, phone, category, is_verified) VALUES
  (1, 'Dhaka Medical College Hospital', 'ঢাকা মেডিকেল কলেজ হাসপাতাল', 'Secretariat Rd, Shahbagh, Dhaka 1000', 10, 23.7259, 90.3976, '+880255165088', 'Public Medical College', TRUE),
  (2, 'Bangabandhu Sheikh Mujib Medical University (BSMMU)', 'বিএসএমএমইউ (পিজি হাসপাতাল)', 'Kazi Nazrul Islam Ave, Shahbagh, Dhaka', 10, 23.7392, 90.3948, '+880255165760', 'Specialized University Hospital', TRUE),
  (3, 'BIRDEM General Hospital', 'বারডেম জেনারেল হাসপাতাল', '122 Kazi Nazrul Islam Ave, Shahbagh, Dhaka', 10, 23.7394, 90.3965, '+88029661551', 'Specialized Hospital', TRUE),
  (4, 'Square Hospital', 'স্কয়ার হাসপাতাল', '18/F Bir Uttam Qazi Nuruzzaman Sarak, Panthapath, Dhaka', 12, 23.7530, 90.3816, '+88028144400', 'Private Tertiary', TRUE),
  (5, 'BRB Hospital', 'বিআরবি হাসপাতাল', '77/A East Rajabazar, Panthapath, Dhaka', 12, 23.7524, 90.3853, '+88029140333', 'Private Tertiary', TRUE),
  (6, 'Evercare Hospital Dhaka', 'এভারকেয়ার হাসপাতাল ঢাকা', 'Plot 81, Block E, Bashundhara R/A, Dhaka', 14, 23.8101, 90.4312, '+88028431661', 'Private Tertiary', TRUE),
  (7, 'United Hospital Limited', 'ইউনাইটেড হাসপাতাল', 'Plot 15, Rd 71, Gulshan-2, Dhaka', 13, 23.8048, 90.4158, '+8802222262466', 'Private Tertiary', TRUE),
  (8, 'Kurmitola General Hospital', 'কুর্মিটোলা জেনারেল হাসপাতাল', 'New Airport Rd, Cantonment, Dhaka', 17, 23.8186, 90.4089, '+880255062350', 'Public General Hospital', TRUE),
  (9, 'Combined Military Hospital (CMH) Dhaka', 'সিএমএইচ ঢাকা', 'Dhaka Cantonment, Dhaka', 17, 23.8152, 90.4021, '+88029834121', 'Military Tertiary', TRUE),
  (10, 'Labaid Specialized Hospital', 'ল্যাবএইড স্পেশালাইজড হাসপাতাল', 'House 06, Rd 04, Dhanmondi, Dhaka', 11, 23.7418, 90.3831, '+880258610793', 'Private Specialized', TRUE),
  (11, 'Popular Medical College Hospital', 'পপুলার মেডিকেল কলেজ হাসপাতাল', 'House 25, Rd 02, Dhanmondi, Dhaka', 11, 23.7393, 90.3821, '+8809613787801', 'Medical College', TRUE),
  (12, 'National Institute of Cardiovascular Diseases (NICVD)', 'জাতীয় হৃদরোগ ইনস্টিটিউট', 'Sher-e-Bangla Nagar, Dhaka', 20, 23.7706, 90.3712, '+88029122560', 'National Institute', TRUE)
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('public.hospitals', 'id'), COALESCE((SELECT MAX(id) FROM public.hospitals), 1));

-- System Settings
INSERT INTO public.system_settings (setting_key, value, description) VALUES
  ('male_cooldown_days', '90', 'Minimum days between whole blood donations for male donors'),
  ('female_cooldown_days', '120', 'Minimum days between whole blood donations for female donors'),
  ('active_request_limit', '3', 'Max concurrent open blood requests per requester'),
  ('direct_notify_max_per_5min', '2', 'Max direct notifications per requester-donor pair in 5 minutes'),
  ('auto_ban_warning_threshold', '2', 'Warnings before automatic account ban')
ON CONFLICT (setting_key) DO NOTHING;

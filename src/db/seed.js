require('dotenv').config();
const bcrypt = require('bcryptjs');
const { getDb, withTransaction } = require('./index');
const {
  BLOOD_GROUPS,
  COMPATIBLE_DONORS_FOR_RECIPIENT,
  DEFAULT_SETTINGS,
} = require('../config/roktohelp');
const { encryptField, hmacHash, maskName, sha256Hex } = require('../utils/crypto');
const { fuzzLocation } = require('../utils/geo');

const AREAS_SEED = [
  // Divisions
  { key: 'dhaka_div', parent: null, level: 'division', name: 'Dhaka Division', name_bn: 'ঢাকা বিভাগ', lat: 23.8103, lng: 90.4125 },
  { key: 'chattogram_div', parent: null, level: 'division', name: 'Chattogram Division', name_bn: 'চট্টগ্রাম বিভাগ', lat: 22.3569, lng: 91.7832 },
  { key: 'rajshahi_div', parent: null, level: 'division', name: 'Rajshahi Division', name_bn: 'রাজশাহী বিভাগ', lat: 24.3745, lng: 88.6042 },
  { key: 'khulna_div', parent: null, level: 'division', name: 'Khulna Division', name_bn: 'খুলনা বিভাগ', lat: 22.8456, lng: 89.5403 },
  { key: 'sylhet_div', parent: null, level: 'division', name: 'Sylhet Division', name_bn: 'সিলেট বিভাগ', lat: 24.8949, lng: 91.8687 },
  { key: 'barishal_div', parent: null, level: 'division', name: 'Barishal Division', name_bn: 'বরিশাল বিভাগ', lat: 22.7010, lng: 90.3535 },
  { key: 'rangpur_div', parent: null, level: 'division', name: 'Rangpur Division', name_bn: 'রংপুর বিভাগ', lat: 25.7439, lng: 89.2752 },
  { key: 'mymensingh_div', parent: null, level: 'division', name: 'Mymensingh Division', name_bn: 'ময়মনসিংহ বিভাগ', lat: 24.7471, lng: 90.4203 },

  // Dhaka Division Zilas & Upazilas/Areas
  { key: 'dhaka_dist', parent: 'dhaka_div', level: 'district', name: 'Dhaka', name_bn: 'ঢাকা', lat: 23.8103, lng: 90.4125 },
  { key: 'shahbagh', parent: 'dhaka_dist', level: 'area', name: 'Shahbagh', name_bn: 'শাহবাগ', lat: 23.7389, lng: 90.3958 },
  { key: 'dhanmondi', parent: 'dhaka_dist', level: 'area', name: 'Dhanmondi', name_bn: 'ধানমন্ডি', lat: 23.7461, lng: 90.3742 },
  { key: 'panthapath', parent: 'dhaka_dist', level: 'area', name: 'Panthapath', name_bn: 'পান্থপথ', lat: 23.7525, lng: 90.3869 },
  { key: 'gulshan', parent: 'dhaka_dist', level: 'area', name: 'Gulshan', name_bn: 'গুলশান', lat: 23.7925, lng: 90.4078 },
  { key: 'bashundhara', parent: 'dhaka_dist', level: 'area', name: 'Bashundhara R/A', name_bn: 'বসুন্ধরা আ/এ', lat: 23.8135, lng: 90.4314 },
  { key: 'mirpur', parent: 'dhaka_dist', level: 'area', name: 'Mirpur', name_bn: 'মিরপুর', lat: 23.8069, lng: 90.3687 },
  { key: 'uttara', parent: 'dhaka_dist', level: 'area', name: 'Uttara', name_bn: 'উত্তরা', lat: 23.8759, lng: 90.3795 },
  { key: 'kurmitola', parent: 'dhaka_dist', level: 'area', name: 'Kurmitola / Cantonment', name_bn: 'কুর্মিটোলা', lat: 23.8206, lng: 90.4094 },
  { key: 'mohakhali', parent: 'dhaka_dist', level: 'area', name: 'Mohakhali', name_bn: 'মহাখালী', lat: 23.7776, lng: 90.4054 },
  { key: 'mugda', parent: 'dhaka_dist', level: 'area', name: 'Mugda', name_bn: 'মুগদা', lat: 23.7324, lng: 90.4301 },
  { key: 'mohammadpur', parent: 'dhaka_dist', level: 'area', name: 'Mohammadpur', name_bn: 'মোহাম্মদপুর', lat: 23.7654, lng: 90.3587 },
  { key: 'motijheel', parent: 'dhaka_dist', level: 'area', name: 'Motijheel', name_bn: 'মতিঝিল', lat: 23.7330, lng: 90.4172 },
  { key: 'savar', parent: 'dhaka_dist', level: 'upazila', name: 'Savar', name_bn: 'সাভার', lat: 23.8583, lng: 90.2667 },
  { key: 'keraniganj', parent: 'dhaka_dist', level: 'upazila', name: 'Keraniganj', name_bn: 'কেরানীগঞ্জ', lat: 23.6947, lng: 90.3376 },

  { key: 'gazipur', parent: 'dhaka_div', level: 'district', name: 'Gazipur', name_bn: 'গাজীপুর', lat: 24.0023, lng: 90.4264 },
  { key: 'gazipur_sadar', parent: 'gazipur', level: 'upazila', name: 'Gazipur Sadar', name_bn: 'গাজীপুর সদর', lat: 23.9999, lng: 90.4203 },
  { key: 'tongi', parent: 'gazipur', level: 'upazila', name: 'Tongi', name_bn: 'টঙ্গী', lat: 23.8979, lng: 90.4024 },

  { key: 'narayanganj', parent: 'dhaka_div', level: 'district', name: 'Narayanganj', name_bn: 'নারায়ণগঞ্জ', lat: 23.6238, lng: 90.5000 },
  { key: 'narayanganj_sadar', parent: 'narayanganj', level: 'upazila', name: 'Narayanganj Sadar', name_bn: 'নারায়ণগঞ্জ সদর', lat: 23.6200, lng: 90.4970 },

  { key: 'tangail', parent: 'dhaka_div', level: 'district', name: 'Tangail', name_bn: 'টাঙ্গাইল', lat: 24.2513, lng: 89.9167 },
  { key: 'tangail_sadar', parent: 'tangail', level: 'upazila', name: 'Tangail Sadar', name_bn: 'টাঙ্গাইল সদর', lat: 24.2513, lng: 89.9167 },
  { key: 'sakhipur', parent: 'tangail', level: 'upazila', name: 'Sakhipur', name_bn: 'সখিপুর', lat: 24.3167, lng: 90.1667 },

  { key: 'faridpur', parent: 'dhaka_div', level: 'district', name: 'Faridpur', name_bn: 'ফরিদপুর', lat: 23.6071, lng: 89.8429 },
  { key: 'faridpur_sadar', parent: 'faridpur', level: 'upazila', name: 'Faridpur Sadar', name_bn: 'ফরিদপুর সদর', lat: 23.6071, lng: 89.8429 },

  // Chattogram Division
  { key: 'chattogram', parent: 'chattogram_div', level: 'district', name: 'Chattogram', name_bn: 'চট্টগ্রাম', lat: 22.3569, lng: 91.7832 },
  { key: 'panchlaish', parent: 'chattogram', level: 'upazila', name: 'Panchlaish', name_bn: 'পাঁচলাইশ', lat: 22.3620, lng: 91.8320 },
  { key: 'agrabad', parent: 'chattogram', level: 'area', name: 'Agrabad', name_bn: 'আগ্রাবাদ', lat: 22.3238, lng: 91.8118 },
  { key: 'cumilla', parent: 'chattogram_div', level: 'district', name: 'Cumilla', name_bn: 'কুমিল্লা', lat: 23.4607, lng: 91.1809 },
  { key: 'cumilla_sadar', parent: 'cumilla', level: 'upazila', name: 'Cumilla Adarsha Sadar', name_bn: 'কুমিল্লা আদর্শ সদর', lat: 23.4607, lng: 91.1809 },
  { key: 'coxsbazar', parent: 'chattogram_div', level: 'district', name: "Cox's Bazar", name_bn: 'কক্সবাজার', lat: 21.4272, lng: 92.0058 },
  { key: 'coxsbazar_sadar', parent: 'coxsbazar', level: 'upazila', name: "Cox's Bazar Sadar", name_bn: 'কক্সবাজার সদর', lat: 21.4272, lng: 92.0058 },
  { key: 'noakhali', parent: 'chattogram_div', level: 'district', name: 'Noakhali', name_bn: 'নোয়াখালী', lat: 22.8724, lng: 91.0973 },
  { key: 'noakhali_sadar', parent: 'noakhali', level: 'upazila', name: 'Noakhali Sadar', name_bn: 'নোয়াখালী সদর', lat: 22.8724, lng: 91.0973 },

  // Sylhet Division
  { key: 'sylhet', parent: 'sylhet_div', level: 'district', name: 'Sylhet', name_bn: 'সিলেট', lat: 24.8949, lng: 91.8687 },
  { key: 'sylhet_sadar', parent: 'sylhet', level: 'upazila', name: 'Sylhet Sadar', name_bn: 'সিলেট সদর', lat: 24.8949, lng: 91.8687 },
  { key: 'moulvibazar', parent: 'sylhet_div', level: 'district', name: 'Moulvibazar', name_bn: 'মৌলভীবাজার', lat: 24.4829, lng: 91.7774 },
  { key: 'moulvibazar_sadar', parent: 'moulvibazar', level: 'upazila', name: 'Moulvibazar Sadar', name_bn: 'মৌলভীবাজার সদর', lat: 24.4829, lng: 91.7774 },

  // Rajshahi Division
  { key: 'rajshahi', parent: 'rajshahi_div', level: 'district', name: 'Rajshahi', name_bn: 'রাজশাহী', lat: 24.3745, lng: 88.6042 },
  { key: 'boalia', parent: 'rajshahi', level: 'upazila', name: 'Boalia', name_bn: 'বোয়ালিয়া', lat: 24.3696, lng: 88.6001 },
  { key: 'bogura', parent: 'rajshahi_div', level: 'district', name: 'Bogura', name_bn: 'বগুড়া', lat: 24.8465, lng: 89.3773 },
  { key: 'bogura_sadar', parent: 'bogura', level: 'upazila', name: 'Bogura Sadar', name_bn: 'বগুড়া সদর', lat: 24.8465, lng: 89.3773 },
  { key: 'pabna', parent: 'rajshahi_div', level: 'district', name: 'Pabna', name_bn: 'পাবনা', lat: 24.0064, lng: 89.2372 },
  { key: 'pabna_sadar', parent: 'pabna', level: 'upazila', name: 'Pabna Sadar', name_bn: 'পাবনা সদর', lat: 24.0064, lng: 89.2372 },

  // Khulna Division
  { key: 'khulna', parent: 'khulna_div', level: 'district', name: 'Khulna', name_bn: 'খুলনা', lat: 22.8456, lng: 89.5403 },
  { key: 'sonadanga', parent: 'khulna', level: 'upazila', name: 'Sonadanga', name_bn: 'সোনাডাঙ্গা', lat: 22.8250, lng: 89.5430 },
  { key: 'jashore', parent: 'khulna_div', level: 'district', name: 'Jashore', name_bn: 'যশোর', lat: 23.1664, lng: 89.2081 },
  { key: 'jashore_sadar', parent: 'jashore', level: 'upazila', name: 'Jashore Sadar', name_bn: 'যশোর সদর', lat: 23.1664, lng: 89.2081 },
  { key: 'kushtia', parent: 'khulna_div', level: 'district', name: 'Kushtia', name_bn: 'কুষ্টিয়া', lat: 23.9013, lng: 89.1204 },
  { key: 'kushtia_sadar', parent: 'kushtia', level: 'upazila', name: 'Kushtia Sadar', name_bn: 'কুষ্টিয়া সদর', lat: 23.9013, lng: 89.1204 },

  // Mymensingh Division
  { key: 'mymensingh', parent: 'mymensingh_div', level: 'district', name: 'Mymensingh', name_bn: 'ময়মনসিংহ', lat: 24.7471, lng: 90.4203 },
  { key: 'mymensingh_sadar', parent: 'mymensingh', level: 'upazila', name: 'Mymensingh Sadar', name_bn: 'ময়মনসিংহ সদর', lat: 24.7471, lng: 90.4203 },
  { key: 'jamalpur', parent: 'mymensingh_div', level: 'district', name: 'Jamalpur', name_bn: 'জামালপুর', lat: 24.9375, lng: 89.9378 },
  { key: 'jamalpur_sadar', parent: 'jamalpur', level: 'upazila', name: 'Jamalpur Sadar', name_bn: 'জামালপুর সদর', lat: 24.9375, lng: 89.9378 },

  // Rangpur Division
  { key: 'rangpur', parent: 'rangpur_div', level: 'district', name: 'Rangpur', name_bn: 'রংপুর', lat: 25.7439, lng: 89.2752 },
  { key: 'rangpur_sadar', parent: 'rangpur', level: 'upazila', name: 'Rangpur Sadar', name_bn: 'রংপুর সদর', lat: 25.7439, lng: 89.2752 },
  { key: 'dinajpur', parent: 'rangpur_div', level: 'district', name: 'Dinajpur', name_bn: 'দিনাজপুর', lat: 25.6217, lng: 88.6354 },
  { key: 'dinajpur_sadar', parent: 'dinajpur', level: 'upazila', name: 'Dinajpur Sadar', name_bn: 'দিনাজপুর সদর', lat: 25.6217, lng: 88.6354 },

  // Barishal Division
  { key: 'barishal', parent: 'barishal_div', level: 'district', name: 'Barishal', name_bn: 'বরিশাল', lat: 22.7010, lng: 90.3535 },
  { key: 'barishal_sadar', parent: 'barishal', level: 'upazila', name: 'Barishal Sadar', name_bn: 'বরিশাল সদর', lat: 22.7010, lng: 90.3535 },
  { key: 'patuakhali', parent: 'barishal_div', level: 'district', name: 'Patuakhali', name_bn: 'পটুয়াখালী', lat: 22.3596, lng: 90.3299 },
  { key: 'patuakhali_sadar', parent: 'patuakhali', level: 'upazila', name: 'Patuakhali Sadar', name_bn: 'পটুয়াখালী সদর', lat: 22.3596, lng: 90.3299 },
];

const HOSPITALS_SEED = [
  // Dhaka Metro & District
  { name: 'Dhaka Medical College Hospital', name_bn: 'ঢাকা মেডিকেল কলেজ হাসপাতাল', address: 'Secretariat Rd, Shahbagh, Dhaka 1000', area: 'shahbagh', lat: 23.7259, lng: 90.3976, phone: '+880255165088', category: 'Public Medical College' },
  { name: 'Bangabandhu Sheikh Mujib Medical University (BSMMU)', name_bn: 'বিএসএমএমইউ (পিজি হাসপাতাল)', address: 'Kazi Nazrul Islam Ave, Shahbagh, Dhaka', area: 'shahbagh', lat: 23.7392, lng: 90.3948, phone: '+880255165760', category: 'Specialized University Hospital' },
  { name: 'BIRDEM General Hospital', name_bn: 'বারডেম জেনারেল হাসপাতাল', address: '122 Kazi Nazrul Islam Ave, Shahbagh, Dhaka', area: 'shahbagh', lat: 23.7394, lng: 90.3965, phone: '+88029661551', category: 'Specialized Hospital' },
  { name: 'Square Hospital', name_bn: 'স্কয়ার হাসপাতাল', address: '18/F Bir Uttam Qazi Nuruzzaman Sarak, Panthapath, Dhaka', area: 'panthapath', lat: 23.7530, lng: 90.3816, phone: '+88028144400', category: 'Private Tertiary' },
  { name: 'BRB Hospital', name_bn: 'বিআরবি হাসপাতাল', address: '77/A East Rajabazar, Panthapath, Dhaka', area: 'panthapath', lat: 23.7524, lng: 90.3853, phone: '+88029140333', category: 'Private Tertiary' },
  { name: 'Evercare Hospital Dhaka', name_bn: 'এভারকেয়ার হাসপাতাল ঢাকা', address: 'Plot 81, Block E, Bashundhara R/A, Dhaka', area: 'bashundhara', lat: 23.8101, lng: 90.4312, phone: '+88028431661', category: 'Private Tertiary' },
  { name: 'United Hospital Limited', name_bn: 'ইউনাইটেড হাসপাতাল', address: 'Plot 15, Rd 71, Gulshan-2, Dhaka', area: 'gulshan', lat: 23.8048, lng: 90.4158, phone: '+8802222262466', category: 'Private Tertiary' },
  { name: 'Kurmitola General Hospital', name_bn: 'কুর্মিটোলা জেনারেল হাসপাতাল', address: 'New Airport Rd, Cantonment, Dhaka', area: 'kurmitola', lat: 23.8186, lng: 90.4089, phone: '+880255062350', category: 'Public General Hospital' },
  { name: 'Combined Military Hospital (CMH) Dhaka', name_bn: 'সিএমএইচ ঢাকা', address: 'Dhaka Cantonment, Dhaka', area: 'kurmitola', lat: 23.8152, lng: 90.4021, phone: '+88029834121', category: 'Military Tertiary' },
  { name: 'Labaid Specialized Hospital', name_bn: 'ল্যাবএইড স্পেশালাইজড হাসপাতাল', address: 'House 06, Rd 04, Dhanmondi, Dhaka', area: 'dhanmondi', lat: 23.7418, lng: 90.3831, phone: '+880258610793', category: 'Private Specialized' },
  { name: 'Popular Medical College Hospital', name_bn: 'পপুলার মেডিকেল কলেজ হাসপাতাল', address: 'House 25, Rd 02, Dhanmondi, Dhaka', area: 'dhanmondi', lat: 23.7393, lng: 90.3821, phone: '+8809613787801', category: 'Medical College' },
  { name: 'Ibn Sina Hospital Dhanmondi', name_bn: 'ইবনে সিনা হাসপাতাল ধানমন্ডি', address: 'House 48, Rd 9/A, Dhanmondi, Dhaka', area: 'dhanmondi', lat: 23.7445, lng: 90.3728, phone: '+88029126625', category: 'Private Hospital' },
  { name: 'National Institute of Cardiovascular Diseases (NICVD)', name_bn: 'জাতীয় হৃদরোগ ইনস্টিটিউট', address: 'Sher-e-Bangla Nagar, Dhaka', area: 'mohammadpur', lat: 23.7706, lng: 90.3712, phone: '+88029122560', category: 'National Institute' },
  { name: 'Shaheed Suhrawardy Medical College Hospital', name_bn: 'শহীদ সোহরাওয়ার্দী মেডিকেল কলেজ হাসপাতাল', address: 'Sher-e-Bangla Nagar, Dhaka', area: 'mohammadpur', lat: 23.7689, lng: 90.3728, phone: '+88029130800', category: 'Public Medical College' },
  { name: 'Dhaka Shishu (Children) Hospital', name_bn: 'ঢাকা শিশু হাসপাতাল', address: 'Sher-e-Bangla Nagar, Dhaka', area: 'mohammadpur', lat: 23.7731, lng: 90.3698, phone: '+880248110117', category: 'Specialized Pediatric' },
  { name: 'National Institute of Cancer Research & Hospital (NICRH)', name_bn: 'জাতীয় ক্যান্সার গবেষণা ইনস্টিটিউট', address: 'Mohakhali, Dhaka', area: 'mohakhali', lat: 23.7783, lng: 90.4086, phone: '+88027913975', category: 'National Institute' },
  { name: 'Universal Medical College Hospital', name_bn: 'ইউনিভার্সাল মেডিকেল কলেজ হাসপাতাল', address: '74G/75 Pea-cock Square, Mohakhali, Dhaka', area: 'mohakhali', lat: 23.7767, lng: 90.3982, phone: '+8801841480000', category: 'Private Medical College' },
  { name: 'National Heart Foundation Hospital', name_bn: 'ন্যাশনাল হার্ট ফাউন্ডেশন হাসপাতাল', address: 'Plot 7/2, Section 2, Mirpur, Dhaka', area: 'mirpur', lat: 23.8037, lng: 90.3612, phone: '+880248036671', category: 'Specialized Cardiac' },
  { name: 'Uttara Adhunik Medical College Hospital', name_bn: 'উত্তরা আধুনিক মেডিকেল কলেজ হাসপাতাল', address: 'Sector 9, Uttara, Dhaka', area: 'uttara', lat: 23.8726, lng: 90.3981, phone: '+880258955013', category: 'Medical College' },
  { name: 'Ship International Hospital', name_bn: 'শিপ ইন্টারন্যাশনাল হাসপাতাল', address: 'Sector 11, Uttara West, Dhaka', area: 'uttara', lat: 23.8756, lng: 90.3863, phone: '+8809606990000', category: 'Private Tertiary' },
  { name: 'Mugda Medical College & Hospital', name_bn: 'মুগদা মেডিকেল কলেজ হাসপাতাল', address: 'Hazi Kadam Ali Rd, Mugda, Dhaka', area: 'mugda', lat: 23.7318, lng: 90.4302, phone: '+88027275126', category: 'Public Medical College' },
  { name: 'Bangladesh Red Crescent Blood Bank (Holy Family)', name_bn: 'রেড ক্রিসেন্ট রক্ত কেন্দ্র (হলি ফ্যামিলি)', address: '1 Eskaton Garden Rd, Dhaka', area: 'shahbagh', lat: 23.7453, lng: 90.4017, phone: '+880248311721', category: 'Blood Bank & Hospital' },
  { name: 'Sir Salimullah Medical College (Mitford) Hospital', name_bn: 'মিটফোর্ড হাসপাতাল', address: 'Mitford Rd, Babubazar, Dhaka', area: 'motijheel', lat: 23.7114, lng: 90.4011, phone: '+880257319002', category: 'Public Medical College' },
  { name: 'Enam Medical College & Hospital', name_bn: 'এনাম মেডিকেল কলেজ হাসপাতাল', address: '9/3 Parboti Nagar, Thana Stand, Savar', area: 'savar', lat: 23.8482, lng: 90.2587, phone: '+8801716358146', category: 'Medical College' },

  // Gazipur, Narayanganj, Tangail, Faridpur
  { name: 'Shaheed Tajuddin Ahmad Medical College Hospital', name_bn: 'শহীদ তাজউদ্দীন আহমদ মেডিকেল কলেজ হাসপাতাল', address: 'Joydebpur, Gazipur Sadar', area: 'gazipur_sadar', lat: 23.9977, lng: 90.4227, phone: '+880249272025', category: 'Public Medical College' },
  { name: 'Shaheed Ahsan Ullah Master General Hospital', name_bn: 'শহীদ আহসান উল্লাহ মাস্টার জেনারেল হাসপাতাল', address: 'Tongi, Gazipur', area: 'tongi', lat: 23.8962, lng: 90.4036, phone: '+88029816000', category: 'Public General Hospital' },
  { name: 'Victoria General Hospital Narayanganj', name_bn: 'ভিক্টোরিয়া জেনারেল হাসপাতাল নারায়ণগঞ্জ', address: 'Chashara, Narayanganj', area: 'narayanganj_sadar', lat: 23.6215, lng: 90.4985, phone: '+88027640233', category: 'Public General Hospital' },
  { name: 'Tangail 250 Bed General Hospital', name_bn: 'টাঙ্গাইল ২৫০ শয্যা জেনারেল হাসপাতাল', address: 'Hospital Rd, Tangail', area: 'tangail_sadar', lat: 24.2528, lng: 89.9142, phone: '+88092163100', category: 'District Sadar Hospital' },
  { name: 'Bangabandhu Sheikh Mujib Medical College Hospital Faridpur', name_bn: 'ফরিদপুর মেডিকেল কলেজ হাসপাতাল', address: 'West Khabaspur, Faridpur', area: 'faridpur_sadar', lat: 23.6062, lng: 89.8321, phone: '+88063163413', category: 'Public Medical College' },

  // Chattogram Division
  { name: 'Chattogram Medical College Hospital', name_bn: 'চট্টগ্রাম মেডিকেল কলেজ হাসপাতাল', address: '57 K.B. Fazlul Kader Rd, Chattogram', area: 'panchlaish', lat: 22.3596, lng: 91.8305, phone: '+88031619400', category: 'Public Medical College' },
  { name: 'Evercare Hospital Chattogram', name_bn: 'এভারকেয়ার হাসপাতাল চট্টগ্রাম', address: 'H1, Anannya R/A, Oxygen-Kuwaish Rd, Chattogram', area: 'panchlaish', lat: 22.3935, lng: 91.8384, phone: '+8809612310663', category: 'Private Tertiary' },
  { name: 'Chattogram Maa-O-Shishu Hospital', name_bn: 'চট্টগ্রাম মা ও শিশু হাসপাতাল', address: 'Agrabad, Chattogram', area: 'agrabad', lat: 22.3235, lng: 91.8074, phone: '+88031711236', category: 'Medical College' },
  { name: 'Cumilla Medical College Hospital', name_bn: 'কুমিল্লা মেডিকেল কলেজ হাসপাতাল', address: 'Kuchaitoli, Cumilla', area: 'cumilla_sadar', lat: 23.4426, lng: 91.1982, phone: '+8808166550', category: 'Public Medical College' },
  { name: "Cox's Bazar 250 Bed Sadar Hospital", name_bn: 'কক্সবাজার ২৫০ শয্যা সদর হাসপাতাল', address: "Hospital Rd, Cox's Bazar", area: 'coxsbazar_sadar', lat: 21.4342, lng: 92.0085, phone: '+88034163422', category: 'District Sadar Hospital' },
  { name: '250 Bed Noakhali General Hospital', name_bn: 'নোয়াখালী ২৫০ শয্যা জেনারেল হাসপাতাল', address: 'Maijdee Court, Noakhali', area: 'noakhali_sadar', lat: 22.8669, lng: 91.0987, phone: '+88032161020', category: 'District Sadar Hospital' },

  // Sylhet Division
  { name: 'Sylhet MAG Osmani Medical College Hospital', name_bn: 'সিলেট ওসমানী মেডিকেল কলেজ হাসপাতাল', address: 'Medical College Rd, Sylhet', area: 'sylhet_sadar', lat: 24.9006, lng: 91.8551, phone: '+880821713667', category: 'Public Medical College' },
  { name: 'Mount Adora Hospital Sylhet', name_bn: 'মাউন্ট এডোরা হাসপাতাল সিলেট', address: 'Nayasarak / Akhalia, Sylhet', area: 'sylhet_sadar', lat: 24.9022, lng: 91.8428, phone: '+8801712345670', category: 'Private Tertiary' },
  { name: 'Moulvibazar 250 Bed Sadar Hospital', name_bn: 'মৌলভীবাজার ২৫০ শয্যা সদর হাসপাতাল', address: 'Hospital Rd, Moulvibazar', area: 'moulvibazar_sadar', lat: 24.4841, lng: 91.7712, phone: '+88086152211', category: 'District Sadar Hospital' },

  // Rajshahi Division
  { name: 'Rajshahi Medical College Hospital', name_bn: 'রাজশাহী মেডিকেল কলেজ হাসপাতাল', address: 'Laxmipur, Rajshahi', area: 'boalia', lat: 24.3722, lng: 88.5877, phone: '+880721772150', category: 'Public Medical College' },
  { name: 'Shaheed Ziaur Rahman Medical College Hospital', name_bn: 'শহীদ জিয়াউর রহমান মেডিকেল কলেজ হাসপাতাল', address: 'Silimpur, Bogura', area: 'bogura_sadar', lat: 24.8286, lng: 89.3541, phone: '+8805167242', category: 'Public Medical College' },
  { name: '250 Bed Pabna General Hospital', name_bn: 'পাবনা ২৫০ শয্যা জেনারেল হাসপাতাল', address: 'Shalgaria, Pabna', area: 'pabna_sadar', lat: 24.0069, lng: 89.2454, phone: '+88073165414', category: 'District Sadar Hospital' },

  // Khulna Division
  { name: 'Khulna Medical College Hospital', name_bn: 'খুলনা মেডিকেল কলেজ হাসপাতাল', address: 'Boyra, Khulna', area: 'sonadanga', lat: 22.8286, lng: 89.5378, phone: '+88041760350', category: 'Public Medical College' },
  { name: 'Jashore 250 Bed General Hospital', name_bn: 'যশোর ২৫০ শয্যা জেনারেল হাসপাতাল', address: 'Hospital Rd, Jashore', area: 'jashore_sadar', lat: 23.1634, lng: 89.2116, phone: '+88042168635', category: 'District Sadar Hospital' },
  { name: 'Kushtia 250 Bed General Hospital', name_bn: 'কুষ্টিয়া ২৫০ শয্যা জেনারেল হাসপাতাল', address: 'Court Para, Kushtia', area: 'kushtia_sadar', lat: 23.9041, lng: 89.1185, phone: '+8807161700', category: 'District Sadar Hospital' },

  // Mymensingh Division
  { name: 'Mymensingh Medical College Hospital', name_bn: 'ময়মনসিংহ মেডিকেল কলেজ হাসপাতাল', address: 'Charpara, Mymensingh', area: 'mymensingh_sadar', lat: 24.7422, lng: 90.4093, phone: '+8809166063', category: 'Public Medical College' },
  { name: 'Sheikh Hasina Medical College Hospital Jamalpur', name_bn: 'জামালপুর মেডিকেল কলেজ হাসপাতাল', address: 'Jamalpur Sadar', area: 'jamalpur_sadar', lat: 24.9331, lng: 89.9412, phone: '+88098162300', category: 'Public Medical College' },

  // Rangpur Division
  { name: 'Rangpur Medical College Hospital', name_bn: 'রংপুর মেডিকেল কলেজ হাসপাতাল', address: 'Dhap, Rangpur', area: 'rangpur_sadar', lat: 25.7647, lng: 89.2335, phone: '+88052163042', category: 'Public Medical College' },
  { name: 'M Abdur Rahim Medical College Hospital Dinajpur', name_bn: 'দিনাজপুর মেডিকেল কলেজ হাসপাতাল', address: 'Ananda Sagar, Dinajpur', area: 'dinajpur_sadar', lat: 25.6279, lng: 88.6512, phone: '+88053165050', category: 'Public Medical College' },

  // Barishal Division
  { name: 'Sher-e-Bangla Medical College Hospital', name_bn: 'শেরে বাংলা মেডিকেল কলেজ হাসপাতাল', address: 'Band Rd, Barishal', area: 'barishal_sadar', lat: 22.6873, lng: 90.3627, phone: '+8804312173547', category: 'Public Medical College' },
  { name: 'Patuakhali 250 Bed Sadar Hospital', name_bn: 'পটুয়াখালী ২৫০ শয্যা সদর হাসপাতাল', address: 'Hospital Rd, Patuakhali', area: 'patuakhali_sadar', lat: 22.3578, lng: 90.3315, phone: '+88044162321', category: 'District Sadar Hospital' },
];

function daysAgoIso(days) {
  if (days === null) return null;
  const d = new Date(Date.now() - days * 86400000);
  return d.toISOString().slice(0, 10);
}

const DONORS_SEED = [
  { name: 'Tanvir Rahman', email: 'tanvir@roktohelp.demo', phone: '+8801711000101', bg: 'O-', gender: 'male', area: 'shahbagh', lat: 23.736, lng: 90.396, lastDays: 145, level: 3, badge: 1, donations: 12, received: 14, responded: 13, noShows: 0, rank: 9.4 },
  { name: 'Nusrat Jahan', email: 'nusrat@roktohelp.demo', phone: '+8801711000102', bg: 'B+', gender: 'female', area: 'dhanmondi', lat: 23.744, lng: 90.376, lastDays: 160, level: 3, badge: 1, donations: 9, received: 10, responded: 9, noShows: 0, rank: 8.9 },
  { name: 'Ariful Islam', email: 'ariful@roktohelp.demo', phone: '+8801711000103', bg: 'A+', gender: 'male', area: 'panthapath', lat: 23.751, lng: 90.386, lastDays: 112, level: 2, badge: 0, donations: 4, received: 5, responded: 4, noShows: 0, rank: 7.8 },
  { name: 'Mehedi Hasan', email: 'mehedi@roktohelp.demo', phone: '+8801711000104', bg: 'O+', gender: 'male', area: 'gulshan', lat: 23.794, lng: 90.411, lastDays: 200, level: 3, badge: 1, donations: 15, received: 16, responded: 15, noShows: 0, rank: 9.7 },
  { name: 'Farhana Yasmin', email: 'farhana@roktohelp.demo', phone: '+8801711000105', bg: 'AB+', gender: 'female', area: 'bashundhara', lat: 23.814, lng: 90.429, lastDays: 135, level: 2, badge: 1, donations: 6, received: 7, responded: 6, noShows: 0, rank: 8.2 },
  { name: 'Sajidul Karim', email: 'sajid@roktohelp.demo', phone: '+8801711000106', bg: 'B-', gender: 'male', area: 'mirpur', lat: 23.805, lng: 90.369, lastDays: 98, level: 3, badge: 1, donations: 7, received: 8, responded: 8, noShows: 0, rank: 8.5 },
  { name: 'Tasnim Akter', email: 'tasnim@roktohelp.demo', phone: '+8801711000107', bg: 'A-', gender: 'female', area: 'mohammadpur', lat: 23.767, lng: 90.361, lastDays: 180, level: 2, badge: 0, donations: 3, received: 4, responded: 4, noShows: 0, rank: 7.5 },
  { name: 'Nafis Chowdhury', email: 'nafis@roktohelp.demo', phone: '+8801711000108', bg: 'O-', gender: 'male', area: 'mohakhali', lat: 23.779, lng: 90.404, lastDays: null, level: 2, badge: 1, donations: 2, received: 2, responded: 2, noShows: 0, rank: 7.9 },
  { name: 'Rashedul Alam', email: 'rashed@roktohelp.demo', phone: '+8801711000109', bg: 'B+', gender: 'male', area: 'mugda', lat: 23.733, lng: 90.428, lastDays: 95, level: 3, badge: 1, donations: 11, received: 12, responded: 11, noShows: 0, rank: 9.1 },
  { name: 'Sadia Afrin', email: 'sadia@roktohelp.demo', phone: '+8801711000110', bg: 'O+', gender: 'female', area: 'uttara', lat: 23.873, lng: 90.382, lastDays: 155, level: 2, badge: 0, donations: 5, received: 6, responded: 5, noShows: 0, rank: 8.0 },
  { name: 'Imran Hossain', email: 'imran@roktohelp.demo', phone: '+8801711000111', bg: 'AB-', gender: 'male', area: 'kurmitola', lat: 23.819, lng: 90.406, lastDays: 120, level: 3, badge: 1, donations: 8, received: 9, responded: 9, noShows: 0, rank: 8.8 },
  { name: 'Mahmudul Bari', email: 'mahmud@roktohelp.demo', phone: '+8801711000112', bg: 'A+', gender: 'male', area: 'shahbagh', lat: 23.731, lng: 90.399, lastDays: 35, level: 3, badge: 1, donations: 10, received: 11, responded: 10, noShows: 0, rank: 8.4 }, // Recently donated -> ineligible right now (great for testing!)
  { name: 'Shafin Ahmed', email: 'shafin@roktohelp.demo', phone: '+8801711000113', bg: 'O+', gender: 'male', area: 'savar', lat: 23.851, lng: 90.262, lastDays: 140, level: 2, badge: 0, donations: 3, received: 4, responded: 3, noShows: 0, rank: 7.4 },
  { name: 'Rifat Kabir', email: 'rifat@roktohelp.demo', phone: '+8801711000114', bg: 'B+', gender: 'male', area: 'chattogram', lat: 22.358, lng: 91.828, lastDays: 110, level: 3, badge: 1, donations: 6, received: 7, responded: 6, noShows: 0, rank: 8.3 },
  { name: 'Tahmina Sultana', email: 'tahmina@roktohelp.demo', phone: '+8801711000115', bg: 'O-', gender: 'female', area: 'sylhet', lat: 24.899, lng: 91.858, lastDays: 165, level: 3, badge: 1, donations: 8, received: 8, responded: 8, noShows: 0, rank: 9.2 },
  { name: 'Kamrul Hasan', email: 'kamrul@roktohelp.demo', phone: '+8801711000116', bg: 'A+', gender: 'male', area: 'rajshahi', lat: 24.374, lng: 88.591, lastDays: 125, level: 2, badge: 0, donations: 4, received: 5, responded: 4, noShows: 0, rank: 7.7 },
  { name: 'Faisal Mahmud', email: 'faisal@roktohelp.demo', phone: '+8801711000117', bg: 'B+', gender: 'male', area: 'khulna', lat: 22.831, lng: 89.539, lastDays: 130, level: 3, badge: 1, donations: 7, received: 7, responded: 7, noShows: 0, rank: 8.7 },

  // Savar (10 donors)
  { name: 'Sajibur Rahman', email: 'savar.donor01@roktohelp.demo', phone: '+8801712100101', bg: 'O+', gender: 'male', area: 'savar', lat: 23.8574, lng: 90.2651, lastDays: 125, level: 2, badge: 1, donations: 5, received: 6, responded: 5, noShows: 0, rank: 8.6 },
  { name: 'Mitu Akter', email: 'savar.donor02@roktohelp.demo', phone: '+8801712100102', bg: 'A+', gender: 'female', area: 'savar', lat: 23.8551, lng: 90.2688, lastDays: 150, level: 2, badge: 0, donations: 3, received: 4, responded: 3, noShows: 0, rank: 8.1 },
  { name: 'Tariqul Islam', email: 'savar.donor03@roktohelp.demo', phone: '+8801712100103', bg: 'B+', gender: 'male', area: 'savar', lat: 23.8492, lng: 90.2615, lastDays: 110, level: 3, badge: 1, donations: 7, received: 8, responded: 7, noShows: 0, rank: 8.9 },
  { name: 'Nadia Sultana', email: 'savar.donor04@roktohelp.demo', phone: '+8801712100104', bg: 'O-', gender: 'female', area: 'savar', lat: 23.8533, lng: 90.2649, lastDays: 170, level: 3, badge: 1, donations: 4, received: 5, responded: 4, noShows: 0, rank: 9.0 },
  { name: 'Rakibul Hasan', email: 'savar.donor05@roktohelp.demo', phone: '+8801712100105', bg: 'AB+', gender: 'male', area: 'savar', lat: 23.8641, lng: 90.2672, lastDays: 105, level: 2, badge: 0, donations: 2, received: 3, responded: 2, noShows: 0, rank: 7.8 },
  { name: 'Fariha Tabassum', email: 'savar.donor06@roktohelp.demo', phone: '+8801712100106', bg: 'A-', gender: 'female', area: 'savar', lat: 23.8458, lng: 90.2584, lastDays: null, level: 2, badge: 0, donations: 1, received: 1, responded: 1, noShows: 0, rank: 7.6 },
  { name: 'Mahfuzur Rahman', email: 'savar.donor07@roktohelp.demo', phone: '+8801712100107', bg: 'B-', gender: 'male', area: 'savar', lat: 23.7962, lng: 90.2718, lastDays: 140, level: 3, badge: 1, donations: 6, received: 7, responded: 6, noShows: 0, rank: 8.7 },
  { name: 'Sharmin Nahar', email: 'savar.donor08@roktohelp.demo', phone: '+8801712100108', bg: 'O+', gender: 'female', area: 'savar', lat: 23.8615, lng: 90.2597, lastDays: 135, level: 2, badge: 1, donations: 4, received: 5, responded: 4, noShows: 0, rank: 8.3 },
  { name: 'Ashraful Alam', email: 'savar.donor09@roktohelp.demo', phone: '+8801712100109', bg: 'A+', gender: 'male', area: 'savar', lat: 23.8794, lng: 90.2695, lastDays: 115, level: 3, badge: 1, donations: 8, received: 9, responded: 8, noShows: 0, rank: 9.1 },
  { name: 'Sumaiya Khatun', email: 'savar.donor10@roktohelp.demo', phone: '+8801712100110', bg: 'AB-', gender: 'female', area: 'savar', lat: 23.8921, lng: 90.3014, lastDays: 160, level: 2, badge: 0, donations: 3, received: 4, responded: 3, noShows: 0, rank: 8.2 },

  // Uttara (10 donors)
  { name: 'Zahirul Islam', email: 'uttara.donor01@roktohelp.demo', phone: '+8801712200101', bg: 'O+', gender: 'male', area: 'uttara', lat: 23.8842, lng: 90.3881, lastDays: 120, level: 3, badge: 1, donations: 9, received: 10, responded: 9, noShows: 0, rank: 9.2 },
  { name: 'Tasnim Zara', email: 'uttara.donor02@roktohelp.demo', phone: '+8801712200102', bg: 'B+', gender: 'female', area: 'uttara', lat: 23.8685, lng: 90.3982, lastDays: 145, level: 2, badge: 1, donations: 4, received: 5, responded: 4, noShows: 0, rank: 8.4 },
  { name: 'Naimur Rashid', email: 'uttara.donor03@roktohelp.demo', phone: '+8801712200103', bg: 'A+', gender: 'male', area: 'uttara', lat: 23.8768, lng: 90.3834, lastDays: 100, level: 3, badge: 1, donations: 6, received: 7, responded: 6, noShows: 0, rank: 8.6 },
  { name: 'Maliha Chowdhury', email: 'uttara.donor04@roktohelp.demo', phone: '+8801712200104', bg: 'O-', gender: 'female', area: 'uttara', lat: 23.8614, lng: 90.3951, lastDays: 180, level: 3, badge: 1, donations: 5, received: 6, responded: 5, noShows: 0, rank: 8.9 },
  { name: 'Saifuddin Ahmed', email: 'uttara.donor05@roktohelp.demo', phone: '+8801712200105', bg: 'AB+', gender: 'male', area: 'uttara', lat: 23.8805, lng: 90.4008, lastDays: 130, level: 2, badge: 0, donations: 3, received: 4, responded: 3, noShows: 0, rank: 8.0 },
  { name: 'Raisa Karim', email: 'uttara.donor06@roktohelp.demo', phone: '+8801712200106', bg: 'B-', gender: 'female', area: 'uttara', lat: 23.8712, lng: 90.3765, lastDays: null, level: 2, badge: 0, donations: 2, received: 2, responded: 2, noShows: 0, rank: 7.9 },
  { name: 'Iftekhar Hossain', email: 'uttara.donor07@roktohelp.demo', phone: '+8801712200107', bg: 'A-', gender: 'male', area: 'uttara', lat: 23.8691, lng: 90.3642, lastDays: 112, level: 3, badge: 1, donations: 7, received: 8, responded: 7, noShows: 0, rank: 8.8 },
  { name: 'Sabina Yasmin', email: 'uttara.donor08@roktohelp.demo', phone: '+8801712200108', bg: 'O+', gender: 'female', area: 'uttara', lat: 23.8739, lng: 90.4024, lastDays: 155, level: 2, badge: 0, donations: 4, received: 5, responded: 4, noShows: 0, rank: 8.3 },
  { name: 'Tanmay Das', email: 'uttara.donor09@roktohelp.demo', phone: '+8801712200109', bg: 'B+', gender: 'male', area: 'uttara', lat: 23.8672, lng: 90.4001, lastDays: 98, level: 3, badge: 1, donations: 11, received: 12, responded: 11, noShows: 0, rank: 9.4 },
  { name: 'Humayra Jannat', email: 'uttara.donor10@roktohelp.demo', phone: '+8801712200110', bg: 'AB-', gender: 'female', area: 'uttara', lat: 23.8678, lng: 90.3719, lastDays: 165, level: 2, badge: 0, donations: 2, received: 3, responded: 2, noShows: 0, rank: 7.8 },

  // Mirpur (10 donors)
  { name: 'Mushfiqur Rahim', email: 'mirpur.donor01@roktohelp.demo', phone: '+8801712300101', bg: 'O+', gender: 'male', area: 'mirpur', lat: 23.8069, lng: 90.3685, lastDays: 118, level: 3, badge: 1, donations: 10, received: 11, responded: 10, noShows: 0, rank: 9.3 },
  { name: 'Nusrat Faria', email: 'mirpur.donor02@roktohelp.demo', phone: '+8801712300102', bg: 'A+', gender: 'female', area: 'mirpur', lat: 23.8165, lng: 90.3652, lastDays: 150, level: 2, badge: 1, donations: 5, received: 6, responded: 5, noShows: 0, rank: 8.5 },
  { name: 'Shafiqul Islam', email: 'mirpur.donor03@roktohelp.demo', phone: '+8801712300103', bg: 'B+', gender: 'male', area: 'mirpur', lat: 23.7984, lng: 90.3536, lastDays: 104, level: 3, badge: 1, donations: 6, received: 7, responded: 6, noShows: 0, rank: 8.7 },
  { name: 'Anika Rahman', email: 'mirpur.donor04@roktohelp.demo', phone: '+8801712300104', bg: 'O-', gender: 'female', area: 'mirpur', lat: 23.8271, lng: 90.3641, lastDays: 175, level: 3, badge: 1, donations: 4, received: 5, responded: 4, noShows: 0, rank: 8.8 },
  { name: 'Hasibul Hasan', email: 'mirpur.donor05@roktohelp.demo', phone: '+8801712300105', bg: 'AB+', gender: 'male', area: 'mirpur', lat: 23.7975, lng: 90.3728, lastDays: 128, level: 2, badge: 0, donations: 3, received: 4, responded: 3, noShows: 0, rank: 8.0 },
  { name: 'Tanjila Akter', email: 'mirpur.donor06@roktohelp.demo', phone: '+8801712300106', bg: 'A-', gender: 'female', area: 'mirpur', lat: 23.7912, lng: 90.3754, lastDays: null, level: 2, badge: 0, donations: 2, received: 2, responded: 2, noShows: 0, rank: 7.9 },
  { name: 'Kawsar Ahmed', email: 'mirpur.donor07@roktohelp.demo', phone: '+8801712300107', bg: 'B-', gender: 'male', area: 'mirpur', lat: 23.8058, lng: 90.3612, lastDays: 142, level: 3, badge: 1, donations: 8, received: 9, responded: 8, noShows: 0, rank: 9.0 },
  { name: 'Lamia Islam', email: 'mirpur.donor08@roktohelp.demo', phone: '+8801712300108', bg: 'O+', gender: 'female', area: 'mirpur', lat: 23.7989, lng: 90.3865, lastDays: 160, level: 2, badge: 0, donations: 3, received: 4, responded: 3, noShows: 0, rank: 8.2 },
  { name: 'Fahim Shahriar', email: 'mirpur.donor09@roktohelp.demo', phone: '+8801712300109', bg: 'A+', gender: 'male', area: 'mirpur', lat: 23.8174, lng: 90.3549, lastDays: 108, level: 3, badge: 1, donations: 7, received: 8, responded: 7, noShows: 0, rank: 8.8 },
  { name: 'Jannatul Ferdous', email: 'mirpur.donor10@roktohelp.demo', phone: '+8801712300110', bg: 'AB-', gender: 'female', area: 'mirpur', lat: 23.7863, lng: 90.3568, lastDays: 148, level: 2, badge: 1, donations: 4, received: 5, responded: 4, noShows: 0, rank: 8.4 },
];

function syncBangladeshGeoData(db) {
  withTransaction(db, () => {
    const areaMap = {};
    const findArea = db.prepare('SELECT id FROM areas WHERE name = ? LIMIT 1');
    const insArea = db.prepare(
      'INSERT INTO areas (parent_id, level, name, name_bn, latitude, longitude) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const updAreaParent = db.prepare('UPDATE areas SET parent_id = ?, level = ? WHERE id = ?');

    for (const a of AREAS_SEED) {
      const parentId = a.parent ? areaMap[a.parent] : null;
      const existing = findArea.get(a.name);
      if (existing) {
        areaMap[a.key] = existing.id;
        updAreaParent.run(parentId, a.level, existing.id);
      } else {
        const res = insArea.run(parentId, a.level, a.name, a.name_bn, a.lat, a.lng);
        areaMap[a.key] = Number(res.lastInsertRowid);
      }
    }

    const findHosp = db.prepare('SELECT id FROM hospitals WHERE name = ? LIMIT 1');
    const insHosp = db.prepare(
      'INSERT INTO hospitals (name, name_bn, address, area_id, lat, lng, phone, help_desk_phone, blood_bank_phone, category, is_verified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)'
    );
    const updHospPhones = db.prepare(
      'UPDATE hospitals SET help_desk_phone = COALESCE(help_desk_phone, ?), blood_bank_phone = COALESCE(blood_bank_phone, ?) WHERE id = ?'
    );
    for (const h of HOSPITALS_SEED) {
      const helpDesk = h.helpDeskPhone || h.phone;
      const bloodBank = h.bloodBankPhone || h.phone;
      const existing = findHosp.get(h.name);
      if (!existing) {
        insHosp.run(h.name, h.name_bn, h.address, areaMap[h.area] || 1, h.lat, h.lng, h.phone, helpDesk, bloodBank, h.category);
      } else {
        updHospPhones.run(helpDesk, bloodBank, existing.id);
      }
    }
    db.prepare('UPDATE hospitals SET help_desk_phone = COALESCE(help_desk_phone, phone), blood_bank_phone = COALESCE(blood_bank_phone, phone)').run();
  });
}

function seedDatabase(db) {
  const existingGroups = db.prepare('SELECT COUNT(*) AS cnt FROM blood_groups').get();
  if (existingGroups.cnt > 0) {
    syncBangladeshGeoData(db);
    db.prepare("UPDATE users SET is_verified_user = 1 WHERE email_verified_at IS NOT NULL AND is_verified_user = 0").run();
    db.prepare("INSERT OR REPLACE INTO system_settings (setting_key, value, description) VALUES ('terms_version', ?, 'Active Terms & Conditions version')").run(JSON.stringify(DEFAULT_SETTINGS.terms_version));
    return false;
  }

  const demoPasswordHash = bcrypt.hashSync('Demo@Rakto2026', 10);
  const adminPasswordHash = bcrypt.hashSync('Admin@Rakto2026', 10);

  withTransaction(db, () => {
    const insBg = db.prepare('INSERT INTO blood_groups (code) VALUES (?)');
    for (const bg of BLOOD_GROUPS) insBg.run(bg);

    const insCompat = db.prepare(
      'INSERT INTO blood_group_compatibility (donor_group, recipient_group) VALUES (?, ?)'
    );
    for (const [recipient, donors] of Object.entries(COMPATIBLE_DONORS_FOR_RECIPIENT)) {
      for (const donor of donors) {
        insCompat.run(donor, recipient);
      }
    }

    const areaMap = {};
    const insArea = db.prepare(
      'INSERT INTO areas (parent_id, level, name, name_bn, latitude, longitude) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const a of AREAS_SEED) {
      const parentId = a.parent ? areaMap[a.parent] : null;
      const res = insArea.run(parentId, a.level, a.name, a.name_bn, a.lat, a.lng);
      areaMap[a.key] = Number(res.lastInsertRowid);
    }

    const insHospital = db.prepare(
      'INSERT INTO hospitals (name, name_bn, address, area_id, lat, lng, phone, help_desk_phone, blood_bank_phone, category, is_verified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)'
    );
    const hospitalIds = [];
    for (const h of HOSPITALS_SEED) {
      const res = insHospital.run(
        h.name,
        h.name_bn,
        h.address,
        areaMap[h.area],
        h.lat,
        h.lng,
        h.phone,
        h.helpDeskPhone || h.phone,
        h.bloodBankPhone || h.phone,
        h.category
      );
      hospitalIds.push(Number(res.lastInsertRowid));
    }

    const insUser = db.prepare(`
      INSERT INTO users (name_enc, name_masked, email_hash, email_enc, phone_hash, phone_enc, password_hash, email_verified_at, phone_verified_at, is_verified_user, status, preferred_language)
      VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'), 1, 'active', 'en')
    `);
    const insRequester = db.prepare('INSERT INTO requesters (user_id, active_request_limit, trust_flag) VALUES (?, 3, ?)');
    const insAdmin = db.prepare('INSERT INTO admins (user_id, admin_level) VALUES (?, ?)');
    const insDonor = db.prepare(`
      INSERT INTO donors (
        user_id, blood_group, date_of_birth, gender, area_id, lat_fuzzed, lng_fuzzed,
        last_donation_date, availability_status, verification_level, verified_group_badge,
        health_declared_at, successful_donations, alerts_received, alerts_responded, no_shows, rank_score
      ) VALUES (?, ?, '1997-05-14', ?, ?, ?, ?, ?, 'available', ?, ?, datetime('now'), ?, ?, ?, ?, ?)
    `);

    // 1. Seed Super Admin (Rakibul Hasan - Team Leader in PDF)
    const adminRes = insUser.run(
      encryptField('Rakibul Hasan'),
      maskName('Rakibul Hasan'),
      hmacHash('admin@roktohelp.demo'),
      encryptField('admin@roktohelp.demo'),
      hmacHash('+8801700000001'),
      encryptField('+8801700000001'),
      adminPasswordHash
    );
    const adminId = Number(adminRes.lastInsertRowid);
    insAdmin.run(adminId, 'super_admin');
    insRequester.run(adminId, 'normal');

    // 2. Seed Donors (all also have Requester capability per FR-1.5)
    let firstDonorId = null;
    for (const d of DONORS_SEED) {
      const uRes = insUser.run(
        encryptField(d.name),
        maskName(d.name),
        hmacHash(d.email),
        encryptField(d.email),
        hmacHash(d.phone),
        encryptField(d.phone),
        demoPasswordHash
      );
      const uid = Number(uRes.lastInsertRowid);
      if (!firstDonorId) firstDonorId = uid;
      const fuzzed = fuzzLocation(d.lat, d.lng);
      insDonor.run(
        uid,
        d.bg,
        d.gender,
        areaMap[d.area],
        fuzzed.lat,
        fuzzed.lng,
        daysAgoIso(d.lastDays),
        d.level,
        d.badge,
        d.donations,
        d.received,
        d.responded,
        d.noShows,
        d.rank
      );
      insRequester.run(uid, 'normal');
    }

    // 3. Seed System Settings
    const insSetting = db.prepare(
      'INSERT INTO system_settings (setting_key, value, description, updated_by) VALUES (?, ?, ?, ?)'
    );
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
      insSetting.run(k, JSON.stringify(v), `Default configuration for ${k}`, adminId);
    }

    // 4. Seed 2 realistic active emergency requests for demo visibility (contact phone encrypted)
    const neededLater = new Date(Date.now() + 6 * 3600000).toISOString();
    const nextEsc = new Date(Date.now() + 10 * 60000).toISOString();
    db.prepare(`
      INSERT INTO blood_requests (
        requester_id, hospital_id, lat, lng, location_label, blood_group,
        units_needed, units_accepted, urgency, needed_by, contact_name, contact_phone_enc,
        note, alert_mode, current_radius_km, max_radius_km, next_escalation_at,
        status, request_fingerprint, published_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, datetime('now'))
    `).run(
      firstDonorId,
      hospitalIds[0],
      HOSPITALS_SEED[0].lat,
      HOSPITALS_SEED[0].lng,
      HOSPITALS_SEED[0].name,
      'O-',
      2,
      0,
      'critical',
      neededLater,
      'Kamal Uddin (Family)',
      encryptField('+8801819000999'),
      'Emergency surgery at Ward 4, Dhaka Medical College.',
      'best_n',
      5,
      50,
      nextEsc,
      sha256Hex('seed-req-1')
    );

    db.prepare(`
      INSERT INTO blood_requests (
        requester_id, hospital_id, lat, lng, location_label, blood_group,
        units_needed, units_accepted, urgency, needed_by, contact_name, contact_phone_enc,
        note, alert_mode, current_radius_km, max_radius_km, next_escalation_at,
        status, request_fingerprint, published_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, datetime('now'))
    `).run(
      firstDonorId + 1,
      hospitalIds[2],
      HOSPITALS_SEED[2].lat,
      HOSPITALS_SEED[2].lng,
      HOSPITALS_SEED[2].name,
      'B+',
      1,
      0,
      'urgent',
      neededLater,
      'Shila Begum',
      encryptField('+8801911000888'),
      'Thalassemia patient transfusion scheduled this evening.',
      'best_n',
      10,
      50,
      nextEsc,
      sha256Hex('seed-req-2')
    );

    // 5. Initial Audit Log entry
    db.prepare(
      'INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, new_values, ip_masked) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(adminId, 'system.seeded', 'system_settings', null, JSON.stringify({ hospitals: HOSPITALS_SEED.length, donors: DONORS_SEED.length }), '127.0.x.x');
  });

  return true;
}

if (require.main === module) {
  const db = getDb();
  const inserted = seedDatabase(db);
  console.log(inserted ? 'RoktoHelp database seeded successfully.' : 'Database already contains data; skipped.');
}

module.exports = { seedDatabase, HOSPITALS_SEED, AREAS_SEED };

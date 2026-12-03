const { COMPATIBLE_DONORS_FOR_RECIPIENT } = require('../config/roktohelp');

const MEDICAL_DISCLAIMER =
  'Medical Note: This guidance is informational only. Final eligibility, blood typing, and cross-matching are always performed by the hospital blood bank doctor.';
const MEDICAL_DISCLAIMER_BN =
  'চিকিৎসা সতর্কতা: এটি কেবল সাধারণ তথ্য। চূড়ান্ত রক্ত পরীক্ষা, ক্রস-ম্যাচিং ও রক্তদানের উপযুক্ততা হাসপাতালের ব্লাড ব্যাংক চিকিৎসক নির্ধারণ করবেন।';

/**
 * Granular single-topic knowledge base.
 * Each topic answers ONLY the specific query asked — nothing extra.
 */
const KNOWLEDGE_TOPICS = [
  {
    id: 'compatibility',
    patterns: [
      /\b(AB|A|B|O)[+-]\b/i,
      /compatib|who can (donate|give|receive)|universal (donor|recipient)|blood (type|group)|abo|rh factor/i,
      /রক্তের গ্রুপ|কাকে দিতে|কার রক্ত|সর্বজনীন/,
    ],
    answerEn: ({ message }) => {
      const bgMatch = message.toUpperCase().match(/\b(AB|A|B|O)[+-]\b/);
      if (bgMatch && COMPATIBLE_DONORS_FOR_RECIPIENT[bgMatch[0]]) {
        const bg = bgMatch[0];
        const donors = COMPATIBLE_DONORS_FOR_RECIPIENT[bg].join(', ');
        const canGiveTo = Object.entries(COMPATIBLE_DONORS_FOR_RECIPIENT)
          .filter(([, list]) => list.includes(bg))
          .map(([rec]) => rec)
          .join(', ');
        return (
          `**${bg} Blood Compatibility:**\n` +
          `• **Can receive red cells from:** ${donors} (exact ${bg} is always preferred first)\n` +
          `• **Can donate red cells to:** ${canGiveTo}`
        );
      }
      return (
        '**Blood Compatibility (Red Blood Cells):**\n' +
        '• **O-** → Universal donor (can give to all groups in emergencies)\n' +
        '• **AB+** → Universal recipient (can receive from all groups)\n' +
        '• **Exact match** (same ABO + Rh) is always prioritized first; hospitals run cross-matching before transfusion.'
      );
    },
    answerBn: ({ message }) => {
      const bgMatch = message.toUpperCase().match(/\b(AB|A|B|O)[+-]\b/);
      if (bgMatch && COMPATIBLE_DONORS_FOR_RECIPIENT[bgMatch[0]]) {
        const bg = bgMatch[0];
        const donors = COMPATIBLE_DONORS_FOR_RECIPIENT[bg].join(', ');
        return `**${bg} রক্তের গ্রুপ:** এই রোগী **${donors}** গ্রুপের রক্ত নিতে পারবেন (সবচেয়ে নিরাপদ হলো হুবহু ${bg} গ্রুপ)।`;
      }
      return '**রক্তের গ্রুপ সামঞ্জস্যতা:** **O-** হলো সর্বজনীন দাতা এবং **AB+** হলো সর্বজনীন গ্রহীতা। হাসপাতালে ক্রস-ম্যাচিংয়ের পরই রক্ত দেওয়া হয়।';
    },
  },
  {
    id: 'plasma_platelet',
    patterns: [/plasma|platelet|apheresis/i, /প্লাজমা|প্লাটিলেট/],
    answerEn: () =>
      '**Plasma & Platelet Donation:**\n' +
      '• **Platelets (Apheresis):** Can be donated every **7–14 days** (requires normal platelet count ≥ 150,000/µL and no aspirin for 48 hours prior).\n' +
      '• **Plasma:** Can typically be donated every **14–28 days**; **AB** is the universal plasma donor.',
    answerBn: () =>
      '**প্লাজমা ও প্লাটিলেট দান:**\n' +
      '• **প্লাটিলেট:** সাধারণত **৭–১৪ দিন** পরপর দেওয়া যায় (অ্যাসপিরিন খাওয়ার ৪৮ ঘণ্টার মধ্যে নয়)।\n' +
      '• **প্লাজমা:** **AB** হলো সর্বজনীন প্লাজমা দাতা।',
  },
  {
    id: 'flu_cold_fever',
    patterns: [/\bflu\b|influenza|fever|cold|cough|sore throat|runny nose|viral/i, /ফ্লু|জ্বর|সর্দি|কাশি|গলা ব্যথা/],
    answerEn: () =>
      '**Flu, Cold & Fever:**\n' +
      '• **Do not donate** while you have a fever, active flu, cough, or cold symptoms.\n' +
      '• **Wait period:** Wait until you are **completely symptom-free for at least 7–14 days** (and have normal body temperature without fever-reducing medicine) before donating.',
    answerBn: () =>
      '**ফ্লু, জ্বর ও সর্দি-কাশি:**\n' +
      '• জ্বর, ফ্লু, সর্দি বা কাশি থাকা অবস্থায় রক্ত দেবেন না।\n' +
      '• **অপেক্ষার সময়:** সম্পূর্ণ সুস্থ ও উপসর্গমুক্ত হওয়ার পর কমপক্ষে **৭–১৪ দিন** অপেক্ষা করে রক্ত দিন।',
  },
  {
    id: 'antibiotics',
    patterns: [/antibiotic|amoxicillin|azithromycin|ciprofloxacin|penicillin/i, /অ্যান্টিবায়োটিক/],
    answerEn: () =>
      '**Antibiotics:**\n' +
      '• **Wait period:** Wait at least **7–14 days after finishing** your full antibiotic course, and ensure the underlying infection is completely gone.',
    answerBn: () =>
      '**অ্যান্টিবায়োটিক:**\n' +
      '• অ্যান্টিবায়োটিকের সম্পূর্ণ কোর্স শেষ করার পর এবং সংক্রমণ পুরোপুরি সেরে যাওয়ার পর কমপক্ষে **৭–১৪ দিন** অপেক্ষা করে রক্ত দিন।',
  },
  {
    id: 'dengue',
    patterns: [/dengue|chikungunya/i, /ডেঙ্গু|চিকুনগুনিয়া/],
    answerEn: () =>
      '**Dengue / Chikungunya:**\n' +
      '• **Wait period:** Defer for **3–6 months** after full recovery, and ensure your platelet count and hemoglobin have returned to normal.',
    answerBn: () =>
      '**ডেঙ্গু / চিকুনগুনিয়া:**\n' +
      '• সম্পূর্ণ সুস্থ হওয়ার পর কমপক্ষে **৩–৬ মাস** অপেক্ষা করুন এবং প্লাটিলেট ও হিমোগ্লোবিন স্বাভাবিক থাকলে রক্ত দিন।',
  },
  {
    id: 'malaria',
    patterns: [/malaria/i, /ম্যালেরিয়া/],
    answerEn: () =>
      '**Malaria:**\n' +
      '• **Wait period:** Generally deferred for **3–12 months** after completing treatment and full recovery (depending on blood bank protocol).',
    answerBn: () =>
      '**ম্যালেরিয়া:**\n' +
      '• চিকিৎসা সম্পন্ন ও সম্পূর্ণ সুস্থ হওয়ার পর সাধারণত **৩–১২ মাস** অপেক্ষা করতে হয়।',
  },
  {
    id: 'typhoid',
    patterns: [/typhoid/i, /টাইফয়েড/],
    answerEn: () =>
      '**Typhoid:**\n' +
      '• **Wait period:** Wait **1–3 months** after completing antibiotics and making a full recovery.',
    answerBn: () =>
      '**টাইফয়েড:**\n' +
      '• চিকিৎসা শেষ ও সম্পূর্ণ সুস্থ হওয়ার পর **১–৩ মাস** অপেক্ষা করে রক্ত দিন।',
  },
  {
    id: 'diabetes',
    patterns: [/diabet|insulin|blood sugar/i, /ডায়াবেটিস|ইনসুলিন|সুগার/],
    answerEn: () =>
      '**Diabetes:**\n' +
      '• **Oral medication / diet-controlled:** Usually eligible if blood sugar is well-controlled and you feel well.\n' +
      '• **Insulin-dependent:** Generally **deferred** from donating blood.',
    answerBn: () =>
      '**ডায়াবেটিস:**\n' +
      '• ওষুধ বা খাদ্যাভ্যাসে নিয়ন্ত্রিত থাকলে চিকিৎসকের সম্মতিতে রক্ত দেওয়া যায়।\n' +
      '• **ইনসুলিন নির্ভর** হলে সাধারণত রক্তদান করা যায় না।',
  },
  {
    id: 'blood_pressure',
    patterns: [/blood pressure|hypertension|\bbp\b/i, /রক্তচাপ|প্রেসার/],
    answerEn: () =>
      '**Blood Pressure:**\n' +
      '• **Controlled BP:** You can usually donate if your blood pressure is stable on oral medication and within normal range at screening (roughly 100/60 to 160/100 mmHg).\n' +
      '• **Uncontrolled high or very low BP:** Deferred until stabilized.',
    answerBn: () =>
      '**রক্তচাপ (প্রেসার):**\n' +
      '• রক্তচাপ নিয়ন্ত্রিত ও স্বাভাবিক সীমার মধ্যে থাকলে রক্ত দেওয়া যায়।\n' +
      '• অনিয়ন্ত্রিত উচ্চ বা অতি নিম্ন রক্তচাপে রক্তদান স্থগিত রাখা হয়।',
  },
  {
    id: 'hepatitis_hiv',
    patterns: [/hepatitis|jaundice|\bhiv\b|aids/i, /জন্ডিস|হেপাটাইটিস|এইচআইভি/],
    answerEn: () =>
      '**Hepatitis, Jaundice & HIV:**\n' +
      '• **Hepatitis B, Hepatitis C, or HIV:** Permanent deferral from blood donation.\n' +
      '• **Recent Jaundice:** Deferred for **12 months** (or permanently if caused by viral hepatitis B/C). Always inform the blood bank doctor.',
    answerBn: () =>
      '**হেপাটাইটিস, জন্ডিস ও এইচআইভি:**\n' +
      '• **হেপাটাইটিস বি/সি বা এইচআইভি:** স্থায়ীভাবে রক্তদান থেকে বিরত থাকতে হবে।\n' +
      '• **সাম্প্রতিক জন্ডিস:** কমপক্ষে ১২ মাস অপেক্ষা করুন এবং ব্লাড ব্যাংক চিকিৎসককে অবশ্যই জানান।',
  },
  {
    id: 'painkillers_meds',
    patterns: [/aspirin|painkiller|paracetamol|ibuprofen|medicine|meds|\bdrug\b/i, /অ্যাসপিরিন|প্যারাসিটামল|ওষুধ|ব্যথার ওষুধ/],
    answerEn: () =>
      '**Painkillers & Common Medications:**\n' +
      '• **Paracetamol:** Usually acceptable if you are feeling well and have no fever/infection.\n' +
      '• **Aspirin / NSAIDs:** Acceptable for whole-blood donation if symptom-free, but wait **48 hours** before donating **platelets**.\n' +
      '• Always disclose any prescription medication to the blood bank doctor.',
    answerBn: () =>
      '**ব্যথার ও সাধারণ ওষুধ:**\n' +
      '• জ্বর বা সংক্রমণ না থাকলে সাধারণ প্যারাসিটামলে সমস্যা নেই, তবে প্লাটিলেট দানের আগে **৪৮ ঘণ্টা** অ্যাসপিরিন এড়িয়ে চলুন।\n' +
      '• যেকোনো নিয়মিত ওষুধের কথা ব্লাড ব্যাংক চিকিৎসককে জানান।',
  },
  {
    id: 'asthma',
    patterns: [/asthma|inhaler/i, /হাঁপানি|অ্যাজমা/],
    answerEn: () =>
      '**Asthma:**\n' +
      '• **Mild, well-controlled asthma** (using an occasional inhaler, no recent attack) is usually eligible.\n' +
      '• **Severe asthma, active wheezing, or oral steroids:** Wait until fully recovered and off steroids.',
    answerBn: () =>
      '**হাঁপানি (অ্যাজমা):**\n' +
      '• হালকা ও নিয়ন্ত্রিত থাকলে সাধারণত রক্ত দেওয়া যায়, তবে শ্বাসকষ্ট বা স্টেরয়েড ওষুধ চলাকালে রক্ত দেওয়া যাবে না।',
  },
  {
    id: 'tattoo_piercing',
    patterns: [/tattoo|piercing/i, /ট্যাটু|কান ফোঁড়ানো|নাক ফোঁড়ানো/],
    answerEn: () =>
      '**Tattoo & Piercing:**\n' +
      '• **Wait period:** Wait **6–12 months** after getting a tattoo or body/ear piercing before donating blood.',
    answerBn: () =>
      '**ট্যাটু ও কান/নাক ফোঁড়ানো:**\n' +
      '• ট্যাটু বা পিয়ার্সিং করার পর কমপক্ষে **৬–১২ মাস** অপেক্ষা করে রক্ত দিন।',
  },
  {
    id: 'dental',
    patterns: [/dental|tooth|teeth|root canal|extraction|filling/i, /দাঁত|দাঁতের/],
    answerEn: () =>
      '**Dental Procedures:**\n' +
      '• **Cleaning / Minor Filling:** Wait **24–72 hours**.\n' +
      '• **Tooth Extraction / Root Canal / Oral Surgery:** Wait **7 days** (and finish any prescribed antibiotics plus 7–14 days).',
    answerBn: () =>
      '**দাঁতের চিকিৎসা:**\n' +
      '• সাধারণ ফিলিং বা স্কেলিংয়ের পর **২৪–৭২ ঘণ্টা** এবং দাঁত তোলা বা রুট ক্যানালের পর কমপক্ষে **৭ দিন** অপেক্ষা করুন।',
  },
  {
    id: 'surgery',
    patterns: [/surgery|operation|transfusion|endoscop/i, /অপারেশন|সার্জারি/],
    answerEn: () =>
      '**Surgery & Blood Transfusion:**\n' +
      '• **Major Surgery:** Wait **6 months** after full recovery.\n' +
      '• **Received a Blood Transfusion:** Wait **12 months** before donating.',
    answerBn: () =>
      '**সার্জারি ও রক্ত গ্রহণ:**\n' +
      '• বড় অপারেশনের পর সম্পূর্ণ সুস্থ হয়ে **৬ মাস** অপেক্ষা করুন।\n' +
      '• অন্যের রক্ত গ্রহণ করে থাকলে **১২ মাস** অপেক্ষা করতে হবে।',
  },
  {
    id: 'vaccine',
    patterns: [/vaccine|vaccination|covid|rabies|tetanus/i, /টিকা|ভ্যাকসিন/],
    answerEn: () =>
      '**Vaccines:**\n' +
      '• **Inactivated / COVID-19 vaccines:** Wait **48 hours – 14 days** (if symptom-free).\n' +
      '• **Live-attenuated vaccines (MMR, Chickenpox):** Wait **4 weeks**.\n' +
      '• **Rabies post-exposure vaccine (after animal bite):** Wait **12 months**.',
    answerBn: () =>
      '**টিকা / ভ্যাকসিন:**\n' +
      '• সাধারণ বা কোভিড টিকার পর **২–১৪ দিন**, লাইভ টিকার পর **৪ সপ্তাহ** এবং জলাতঙ্ক (কুকুর/বিড়ালের কামড়ের পর) টিকার পর **১২ মাস** অপেক্ষা করুন।',
  },
  {
    id: 'menstruation',
    patterns: [/period|menstruat/i, /মাসিক|পিরিয়ড/],
    answerEn: () =>
      '**Menstruation (Period):**\n' +
      '• You **can** donate if you feel well and your hemoglobin is **≥ 12.5 g/dL**, though many doctors recommend waiting until bleeding ends if you feel fatigued or have heavy flow.',
    answerBn: () =>
      '**পিরিয়ড / মাসিক:**\n' +
      '• সুস্থ বোধ করলে ও হিমোগ্লোবিন **১২.৫ g/dL বা তার বেশি** থাকলে দেওয়া যায়, তবে দুর্বল লাগলে পিরিয়ড শেষ হওয়ার পর দেওয়া নিরাপদ।',
  },
  {
    id: 'pregnancy_breastfeeding',
    patterns: [/pregnan|breastfeed|lactat|delivery|postpartum/i, /গর্ভবতী|গর্ভাবস্থা|স্তন্যদান|প্রসব/],
    answerEn: () =>
      '**Pregnancy & Breastfeeding:**\n' +
      '• **Pregnancy:** **Not eligible** during pregnancy and for **6 months after delivery**.\n' +
      '• **Breastfeeding:** Deferred for **6–12 months** postpartum to protect maternal iron stores.',
    answerBn: () =>
      '**গর্ভাবস্থা ও স্তন্যদান:**\n' +
      '• গর্ভাবস্থায় এবং প্রসবের পর অন্তত **৬ মাস** (এবং স্তন্যদানকালে **৬–১২ মাস**) রক্তদান করা উচিত নয়।',
  },
  {
    id: 'age_weight',
    patterns: [/\bage\b|weight|how old|\bkg\b|lbs/i, /বয়স|ওজন|কেজি/],
    answerEn: () =>
      '**Age & Weight Requirements (Bangladesh):**\n' +
      '• **Age:** **18 to 60 years** (up to 65 for regular donors with doctor approval).\n' +
      '• **Weight:** At least **50 kg (110 lbs)**.',
    answerBn: () =>
      '**রক্তদানের বয়স ও ওজন:**\n' +
      '• **বয়স:** **১৮ থেকে ৬০ বছর**।\n' +
      '• **ওজন:** ন্যূনতম **৫০ কেজি**।',
  },
  {
    id: 'donation_interval',
    patterns: [/how often|interval|how many days|between donat|next donat/i, /কত দিন|কতদিন|বিরতি|কতবার/],
    answerEn: () =>
      '**Rest Interval Between Donations:**\n' +
      '• **Male donors:** Minimum **90 days (3 months)** between whole-blood donations.\n' +
      '• **Female donors:** Minimum **120 days (4 months)** between whole-blood donations.',
    answerBn: () =>
      '**রক্তদানের বিরতি:**\n' +
      '• **পুরুষ দাতা:** ন্যূনতম **৯০ দিন (৩ মাস)** পরপর।\n' +
      '• **নারী দাতা:** ন্যূনতম **১২০ দিন (৪ মাস)** পরপর।',
  },
  {
    id: 'hemoglobin',
    patterns: [/hemoglobin|\bhb\b|anemia/i, /হিমোগ্লোবিন|রক্তস্বল্পতা/],
    answerEn: () =>
      '**Hemoglobin Requirement:**\n' +
      '• Minimum hemoglobin level is **12.5 g/dL** (checked on-site at the blood bank before donation).',
    answerBn: () =>
      '**হিমোগ্লোবিন মাত্রা:**\n' +
      '• রক্তদানের জন্য ন্যূনতম **১২.৫ g/dL** হিমোগ্লোবিন থাকা প্রয়োজন।',
  },
  {
    id: 'pre_donation',
    patterns: [/before donat|empty stomach|fasting|eat before|prepare/i, /খালি পেট|রক্ত দেওয়ার আগে|আগে কী/],
    answerEn: () =>
      '**Before Donating Blood:**\n' +
      '• **Never donate on an empty stomach** — eat a light, healthy meal **2–3 hours** beforehand.\n' +
      '• Drink **2 extra glasses of water** and get at least **6 hours of sleep**.\n' +
      '• Carry a valid photo ID.',
    answerBn: () =>
      '**রক্তদানের আগে করণীয়:**\n' +
      '• **খালি পেটে রক্ত দেবেন না** — রক্তদানের ২–৩ ঘণ্টা আগে হালকা খাবার খান।\n' +
      '• প্রচুর পানি পান করুন এবং কমপক্ষে ৬ ঘণ্টা ঘুমান।',
  },
  {
    id: 'dizziness_after',
    patterns: [/dizzy|faint|bruis|weak|lightheaded/i, /মাথা ঘোরা|দুর্বল|কালশিটে/],
    answerEn: () =>
      '**If You Feel Dizzy or Bruised After Donating:**\n' +
      '• **Dizziness:** Lie down immediately, elevate your legs, loosen tight clothing, and sip water or ORS.\n' +
      '• **Arm bruising:** Apply a cool compress for 15 minutes during the first 24 hours and avoid lifting heavy objects.',
    answerBn: () =>
      '**রক্তদানের পর মাথা ঘোরলে বা দুর্বল লাগলে:**\n' +
      '• সাথে সাথে শুয়ে পড়ুন, পা সামান্য উঁচুতে তুলুন এবং স্যালাইন/পানি পান করুন।\n' +
      '• হাতে কালশিটে পড়লে প্রথম ২৪ ঘণ্টা ঠান্ডা সেঁক দিন এবং ভারী কিছু তুলবেন না।',
  },
  {
    id: 'post_care_food_activity',
    patterns: [
      /after donat|post[- ]?donat|recover|iron|food|drink|exercise|gym|smok|eat after/i,
      /রক্ত দেওয়ার পর|রক্তদানের পর|খাবার|আয়রন|ব্যায়াম|ধূমপান/,
    ],
    answerEn: () =>
      '**Post-Donation Care & Recovery:**\n' +
      '• **First 30 mins:** Rest 10–15 minutes, drink ORS/juice, and have a light snack.\n' +
      '• **Next 24 hours:** Drink 4–5 extra glasses of water; avoid heavy lifting, intense gym workouts, and smoking for at least **4–6 hours**.\n' +
      '• **Iron-rich foods:** Dates, spinach (*palong shak*), liver, eggs, lentils, and vitamin C (lemon/amla) help rebuild red cells faster.',
    answerBn: () =>
      '**রক্তদানের পর করণীয় ও খাবার:**\n' +
      '• রক্তদানের পর ১০–১৫ মিনিট বিশ্রাম নিন ও স্যালাইন/জুস পান করুন।\n' +
      '• ২৪ ঘণ্টা প্রচুর পানি পান করুন এবং ৪–৬ ঘণ্টা ভারী কাজ, জিম ও ধূমপান এড়িয়ে চলুন।\n' +
      '• **আয়রনসমৃদ্ধ খাবার:** খেজুর, পালং শাক, কলিজা, ডিম, ডাল ও লেবু/আমলকী খান।',
  },
  {
    id: 'eligibility_general',
    isGeneric: true,
    patterns: [/eligib|criteria|can i donate|requirements/i, /কারা রক্ত|যোগ্যতা|নিয়ম/],
    answerEn: () =>
      '**General Blood Donation Eligibility (Bangladesh):**\n' +
      '• **Age:** 18–60 years | **Weight:** ≥ 50 kg | **Hemoglobin:** ≥ 12.5 g/dL\n' +
      '• **Rest Interval:** 90 days (male) / 120 days (female)\n' +
      '• **Health:** Must be feeling well, fever-free, and not on antibiotics.',
    answerBn: () =>
      '**রক্তদানের সাধারণ যোগ্যতা:**\n' +
      '• **বয়স:** ১৮–৬০ বছর | **ওজন:** ন্যূনতম ৫০ কেজি | **হিমোগ্লোবিন:** ১২.৫ g/dL\n' +
      '• **বিরতি:** পুরুষ ৯০ দিন / নারী ১২০ দিন।',
  },
  {
    id: 'bfs_search',
    patterns: [/bfs|radius|search|find blood|find donor/i, /সার্চ|দাতা খুঁজ/],
    answerEn: () =>
      '**RoktoHelp BFS Expanding Search:**\n' +
      '• Search around any hospital; if no eligible donor is found within the initial radius (e.g., 5 km), RoktoHelp automatically expands `+1 km` per ring up to 50 km.',
    answerBn: () =>
      '**RoktoHelp BFS সার্চ:**\n' +
      '• কাছাকাছি ব্যাসার্ধে দাতা না পেলে সিস্টেম স্বয়ংক্রিয়ভাবে `+১ কিমি` করে ৫০ কিমি পর্যন্ত দাতা খোঁজে।',
  },
  {
    id: 'girls_privacy',
    patterns: [/girls shield|privacy|phone hidden|female donor/i, /গোপনীয়তা|নারী সুরক্ষা|ফোন নম্বর/],
    answerEn: () =>
      '**Girls’ Privacy Shield & Contact Protection:**\n' +
      '• Female donors’ phone numbers are **never** shown publicly.\n' +
      '• Requesters tap **Notify**, and contact details are shared only after the donor explicitly taps **Accept**.',
    answerBn: () =>
      '**নারী সুরক্ষা ও গোপনীয়তা (Girls’ Privacy Shield):**\n' +
      '• নারী দাতাদের ফোন নম্বর কখনোই প্রকাশ্যে দেখানো হয় না; দাতা **Accept** করলেই কেবল যোগাযোগের তথ্য শেয়ার হয়।',
  },
  {
    id: 'trust_ban',
    patterns: [/untrust|ban|warning|no[- ]?show|penalty/i, /অভিযোগ|ব্যান|সতর্কতা/],
    answerEn: () =>
      '**Trust & 2-Warning Policy:**\n' +
      '• Declining an alert carries **zero penalty**.\n' +
      '• However, accepting a request and failing to show up without notice triggers an Untrust warning (**2 warnings = automatic permanent ban**).',
    answerBn: () =>
      '**বিশ্বস্ততা ও ২-সতর্কতা নীতি:**\n' +
      '• অনুরোধ **Decline** করলে কোনো জরিমানা নেই; তবে **Accept** করে না গেলে সতর্কতা দেওয়া হয় (**২টি সতর্কতায় স্থায়ী ব্যান**)।',
  },
  {
    id: 'emergency_999',
    patterns: [/999|ambulance|emergency number/i, /৯৯৯|অ্যাম্বুলেন্স|জরুরি নম্বর/],
    answerEn: () =>
      '**National Emergency (Bangladesh):**\n' +
      '• Call **999** (toll-free, 24/7) for immediate ambulance, fire, or police dispatch anywhere in Bangladesh.',
    answerBn: () =>
      '**জরুরি অ্যাম্বুলেন্স (বাংলাদেশ):**\n' +
      '• বাংলাদেশের যেকোনো স্থান থেকে ২৪/৭ বিনামূল্যে অ্যাম্বুলেন্স বা জরুরি সহায়তার জন্য **৯৯৯** নম্বরে কল করুন।',
  },
  {
    id: 'how_to_donate_platform',
    patterns: [/how to (donate|request|register|use)|roktohelp|rakto/i, /রক্তলিংক|কিভাবে রক্ত/],
    answerEn: () =>
      '**How to Donate or Request on RoktoHelp:**\n' +
      '• **To Donate:** Register as a verified donor or select an active open blood request directly on the **Home** page and click **Select & Donate**.\n' +
      '• **To Request Blood:** Open **Blood Requests**, select the hospital & blood group, and publish to notify nearby eligible donors.',
    answerBn: () =>
      '**RoktoHelp ব্যবহারের নিয়ম:**\n' +
      '• **রক্ত দিতে:** হোম পেজে থাকা সক্রিয় অনুরোধ থেকে **Select & Donate** চাপুন অথবা ডোনার হিসেবে নিবন্ধন করুন।\n' +
      '• **রক্ত চাইতে:** **Blood Requests** ট্যাবে গিয়ে হাসপাতাল ও রক্তের গ্রুপ দিয়ে অনুরোধ প্রকাশ করুন।',
  },
];

function detectLanguage(text) {
  return /[\u0980-\u09FF]/.test(text) ? 'bn' : 'en';
}

function scoreTopic(topic, text) {
  let score = 0;
  for (const pattern of topic.patterns) {
    const match = text.match(pattern);
    if (match) score += 1;
  }
  return score;
}

async function askBloodAssistant({ message, language = 'auto' }) {
  const clean = String(message || '').trim();
  if (!clean) {
    return {
      reply: 'Ask me any specific blood-related question (e.g., flu, antibiotics, blood compatibility, age/weight, or post-donation care) and I will answer just that.',
      source: 'prompt',
      topic: 'greeting',
      disclaimer: MEDICAL_DISCLAIMER,
    };
  }

  const lang = language === 'bn' || language === 'en' ? language : detectLanguage(clean);

  // Optional external LLM API (if configured via env)
  if (process.env.LLM_API_URL && process.env.LLM_API_KEY) {
    try {
      const resp = await fetch(process.env.LLM_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.LLM_API_KEY}`,
        },
        body: JSON.stringify({
          model: process.env.LLM_MODEL || 'gpt-4o-mini',
          temperature: 0.1,
          messages: [
            {
              role: 'system',
              content:
                'You are RoktoBot, a concise, accurate bilingual (English & Bangla) blood donation assistant for RoktoHelp in Bangladesh. CRITICAL RULE: Answer ONLY the user\'s exact question and nothing else. For example, if they ask about flu, reply ONLY with flu-related blood donation guidance — do not mention unrelated conditions, extra topics, or unrequested tips. Never diagnose diseases.',
            },
            { role: 'user', content: clean },
          ],
        }),
      });
      if (resp.ok) {
        const json = await resp.json();
        const reply = json?.choices?.[0]?.message?.content?.trim();
        if (reply) {
          return {
            reply,
            source: 'llm',
            topic: 'ai',
            disclaimer: lang === 'bn' ? MEDICAL_DISCLAIMER_BN : MEDICAL_DISCLAIMER,
          };
        }
      }
    } catch {
      // Fall back cleanly to deterministic knowledge base
    }
  }

  // Score all matching granular topics; answer only the matched topic(s)
  const scoredAll = KNOWLEDGE_TOPICS.map((t) => ({ topic: t, score: scoreTopic(t, clean) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  const specificMatches = scoredAll.filter((item) => !item.topic.isGeneric);
  const scored = specificMatches.length > 0 ? specificMatches : scoredAll;

  if (scored.length > 0) {
    const selected = scored.slice(0, 2).map((s) => s.topic);
    const parts = selected.map((t) => (lang === 'bn' ? t.answerBn({ message: clean }) : t.answerEn({ message: clean })));
    return {
      reply: parts.join('\n\n'),
      source: 'knowledge_base',
      topic: selected[0].id,
      disclaimer: lang === 'bn' ? MEDICAL_DISCLAIMER_BN : MEDICAL_DISCLAIMER,
    };
  }

  const fallbackReply =
    lang === 'bn'
      ? 'অনুগ্রহ করে নির্দিষ্ট একটি বিষয় উল্লেখ করে প্রশ্ন করুন—যেমন: *"ফ্লু/জ্বর হলে কি রক্ত দেওয়া যায়?"*, *"O- রক্ত কারা নিতে পারবে?"*, *"অ্যান্টিবায়োটিক খেলে কতদিন অপেক্ষা করতে হবে?"*, অথবা *"রক্তদানের বয়স ও ওজন কত?"*।'
      : 'Please ask about a specific blood-related topic and I will answer only that—for example: *"Can I donate if I have the flu?"*, *"Who can donate to AB-?"*, *"Can I donate after antibiotics?"*, or *"What is the age and weight limit?"*.';

  return {
    reply: fallbackReply,
    source: 'knowledge_base',
    topic: 'general',
    disclaimer: lang === 'bn' ? MEDICAL_DISCLAIMER_BN : MEDICAL_DISCLAIMER,
  };
}

module.exports = {
  askBloodAssistant,
};

const { withTransaction } = require('../db');
const { computeRankScore } = require('./matchingService');
const { logAudit } = require('./auditService');

/**
 * Two-sided donation confirmation (FR-8.1 & FR-8.2).
 * A donation counts toward rank and resets eligibility ONLY after both sides confirm.
 */
function confirmDonation(db, { donationId, actorUserId, side, noShow = false, ip = null }) {
  const donation = db.prepare('SELECT * FROM donations WHERE id = ?').get(donationId);
  if (!donation) {
    const err = new Error('Donation record not found.');
    err.status = 404;
    throw err;
  }
  const reqRow = db.prepare('SELECT * FROM blood_requests WHERE id = ?').get(donation.request_id);

  if (side === 'donor') {
    if (donation.donor_id !== actorUserId) {
      const err = new Error('Only the assigned donor can confirm the donor side.');
      err.status = 403;
      throw err;
    }
    if (donation.donor_confirmed_at) {
      const err = new Error('You have already confirmed this donation.');
      err.status = 409;
      throw err;
    }
  } else if (side === 'requester') {
    if (reqRow.requester_id !== actorUserId) {
      const err = new Error('Only the requester can confirm the hospital/requester side.');
      err.status = 403;
      throw err;
    }
    if (donation.requester_confirmed_at) {
      const err = new Error('Requester has already confirmed this donation.');
      err.status = 409;
      throw err;
    }
  }

  return withTransaction(db, () => {
    if (noShow && side === 'requester') {
      db.prepare("UPDATE donations SET status = 'no_show' WHERE id = ?").run(donation.id);
      db.prepare('UPDATE donors SET no_shows = no_shows + 1 WHERE user_id = ?').run(donation.donor_id);
      const u = db.prepare('SELECT warnings_count FROM users WHERE id = ?').get(donation.donor_id);
      const newWarnings = (u?.warnings_count || 0) + 1;
      const shouldBan = newWarnings >= 2;
      db.prepare("UPDATE users SET warnings_count = ?, status = CASE WHEN ? THEN 'banned' ELSE status END, updated_at = datetime('now') WHERE id = ?")
        .run(newWarnings, shouldBan ? 1 : 0, donation.donor_id);
      if (shouldBan) {
        db.prepare('UPDATE donors SET hidden_from_search = 1 WHERE user_id = ?').run(donation.donor_id);
      }
      db.prepare(
        `INSERT INTO penalties (donor_id, type, reason, starts_at, ends_at)
         VALUES (?, ?, 'no_show', datetime('now'), ?)`
      ).run(donation.donor_id, shouldBan ? 'ban' : 'warning', shouldBan ? null : new Date(Date.now() + 14 * 86400000).toISOString());
      logAudit(db, { actorId: actorUserId, action: shouldBan ? 'donation.no_show_banned' : 'donation.no_show', entityType: 'donations', entityId: donation.id, ip });
      return db.prepare('SELECT * FROM donations WHERE id = ?').get(donation.id);
    }

    const col = side === 'donor' ? 'donor_confirmed_at' : 'requester_confirmed_at';
    db.prepare(`UPDATE donations SET ${col} = COALESCE(${col}, datetime('now')) WHERE id = ?`).run(donation.id);

    if (side === 'donor') {
      const donorUser = db.prepare('SELECT name_masked FROM users WHERE id = ?').get(donation.donor_id);
      db.prepare(
        `INSERT INTO notifications (user_id, type, channel, request_id, alert_id, title, body)
         VALUES (?, 'donor_response', 'in_app', ?, ?, ?, ?)`
      ).run(
        reqRow.requester_id,
        reqRow.id,
        donation.alert_id,
        `Donor Confirmed Donation (${reqRow.blood_group})`,
        `${donorUser?.name_masked || 'A donor'} confirmed they donated ${reqRow.blood_group} blood for Request #${reqRow.id}. Open Tracking to view their contact and confirm receipt.`
      );
    }

    const refreshed = db.prepare('SELECT * FROM donations WHERE id = ?').get(donation.id);
    if (refreshed.donor_confirmed_at && refreshed.requester_confirmed_at && refreshed.status !== 'confirmed') {
      const today = new Date().toISOString().slice(0, 10);
      db.prepare("UPDATE donations SET status = 'confirmed', donated_on = ? WHERE id = ?").run(today, donation.id);
      db.prepare(
        `UPDATE donors
         SET last_donation_date = ?, successful_donations = successful_donations + 1,
             verification_level = 3, updated_at = datetime('now')
         WHERE user_id = ?`
      ).run(today, donation.donor_id);

      const donorRow = db.prepare('SELECT * FROM donors WHERE user_id = ?').get(donation.donor_id);
      const updatedRank = computeRankScore(db, donorRow, 5);
      db.prepare('UPDATE donors SET rank_score = ? WHERE user_id = ?').run(updatedRank.score, donation.donor_id);

      // Mark request completed if all accepted donations are confirmed and units met
      const pendingOrUnconfirmed = db
        .prepare("SELECT COUNT(*) AS cnt FROM donations WHERE request_id = ? AND status = 'pending'")
        .get(reqRow.id).cnt;
      const confirmedCount = db
        .prepare("SELECT COUNT(*) AS cnt FROM donations WHERE request_id = ? AND status = 'confirmed'")
        .get(reqRow.id).cnt;
      if (pendingOrUnconfirmed === 0 && confirmedCount >= reqRow.units_needed) {
        db.prepare("UPDATE blood_requests SET status = 'completed', closed_at = datetime('now') WHERE id = ?").run(reqRow.id);
      }

      const nextEligible = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
      const healthAdviceBody = [
        `Thank you for donating ${reqRow.blood_group} blood! Here is your post-donation recovery & health advice:`,
        '• Hydration: Drink 500ml+ of water, oral saline (ORS), or fresh juice over the next 4 hours.',
        '• Rest: Sit and rest for 15–20 minutes before leaving; avoid heavy lifting or intense exercise for 24 hours.',
        '• Nutrition: Eat iron-rich foods (spinach/পালং শাক, dates/খেজুর, lentils/ডাল, eggs/ডিম) with Vitamin C.',
        '• Bandage Care: Keep the needle-site bandage clean and dry for 4–6 hours.',
        `• Next Eligible Date: ${nextEligible} (after 90 days). Seek medical attention if you feel prolonged dizziness.`,
        '—',
        'রক্তদানের জন্য আন্তরিক ধন্যবাদ! পরবর্তী ২৪ ঘণ্টা পর্যাপ্ত পানি/স্যালাইন পান করুন, বিশ্রাম নিন, আয়রনযুক্ত খাবার (পালং শাক, খেজুর, ডাল, ডিম) খান এবং ভারী কাজ এড়িয়ে চলুন।',
      ].join('\n');

      db.prepare(
        `INSERT INTO notifications (user_id, type, channel, request_id, title, body)
         VALUES (?, 'system', 'in_app', ?, 'Thank you for saving a life!', 'Your donation has been confirmed by both sides and your eligibility timer updated.')`
      ).run(donation.donor_id, reqRow.id);

      db.prepare(
        `INSERT INTO notifications (user_id, type, channel, request_id, title, body)
         VALUES (?, 'system', 'email', ?, 'Post-Donation Health & Recovery Advice / রক্তদান পরবর্তী স্বাস্থ্য পরামর্শ', ?)`
      ).run(donation.donor_id, reqRow.id, healthAdviceBody);

      logAudit(db, { actorId: actorUserId, action: 'donation.confirmed_both', entityType: 'donations', entityId: donation.id, ip });
    } else {
      logAudit(db, { actorId: actorUserId, action: `donation.confirmed_${side}`, entityType: 'donations', entityId: donation.id, ip });
    }

    return db.prepare('SELECT * FROM donations WHERE id = ?').get(donation.id);
  });
}

function getDonorHistory(db, donorId) {
  return db
    .prepare(`
      SELECT don.*, r.blood_group, r.location_label, h.name AS hospital_name
      FROM donations don
      JOIN blood_requests r ON r.id = don.request_id
      LEFT JOIN hospitals h ON h.id = r.hospital_id
      WHERE don.donor_id = ?
      ORDER BY don.id DESC
      LIMIT 30
    `)
    .all(donorId);
}

module.exports = {
  confirmDonation,
  getDonorHistory,
};

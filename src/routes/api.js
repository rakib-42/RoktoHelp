const express = require('express');
const { optionalAuth, requireAuth, requireRole, requireAccessVerified } = require('../middleware/auth');
const { authLimiter, otpLimiter, requestCreateLimiter } = require('../middleware/rateLimits');
const accessService = require('../services/accessService');
const authService = require('../services/authService');
const matchingService = require('../services/matchingService');
const requestService = require('../services/requestService');
const alertService = require('../services/alertService');
const donationService = require('../services/donationService');
const penaltyService = require('../services/penaltyService');
const adminService = require('../services/adminService');
const chatService = require('../services/chatService');
const realtimeService = require('../services/realtimeService');
const aiService = require('../services/aiService');
const newsAccidentService = require('../services/newsAccidentService');
const emailService = require('../services/emailService');

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function createApiRouter(db) {
  const router = express.Router();
  router.use(optionalAuth(db));

  // Health endpoint (used by free hosting like Render/Railway/Koyeb)
  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'RoktoHelp API',
      emailProvider: emailService.getEmailProviderStatus(),
      phoneOtpEnabled: process.env.ENABLE_PHONE_OTP === 'true',
      timestamp: new Date().toISOString(),
    });
  });

  // 1. Mandatory Entry Gate: Terms & Conditions + Current GPS Location Verification
  router.get('/access/terms', (_req, res) => {
    res.json(accessService.getTermsDocument(db));
  });

  router.get('/access/status', (req, res) => {
    const verified = accessService.validateAccessToken(db, req.headers['x-access-token']);
    res.json({ verified: Boolean(verified), verification: verified });
  });

  router.post(
    '/access/verify-location',
    asyncHandler(async (req, res) => {
      const result = accessService.verifyAccessLocation(db, {
        lat: req.body.lat,
        lng: req.body.lng,
        acceptedTerms: req.body.acceptedTerms,
        termsVersion: req.body.termsVersion,
        ip: req.ip,
      });
      res.status(200).json(result);
    })
  );

  router.post(
    '/access/guest',
    asyncHandler(async (req, res) => {
      const result = accessService.verifyGuestAccess(db, {
        acceptedTerms: req.body?.acceptedTerms !== false,
        termsVersion: req.body?.termsVersion,
        ip: req.ip,
      });
      res.status(200).json(result);
    })
  );

  // Real-time SSE broadcast stream (no delay)
  router.get('/stream', (req, res) => {
    const token = req.query.accessToken || req.headers['x-access-token'];
    const verified = accessService.validateAccessToken(db, token);
    if (!verified) {
      return res.status(401).json({ error: 'Location & Terms verification required for live stream.' });
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ts: Date.now() })}\n\n`);
    realtimeService.subscribe(res);
  });

  // One-tap alert links must also be accessible directly from emergency SMS/email
  router.get(
    '/alerts/token/:token',
    asyncHandler(async (req, res) => {
      res.json(alertService.getAlertContextByToken(db, req.params.token));
    })
  );

  router.post(
    '/alerts/token/:token/respond',
    asyncHandler(async (req, res) => {
      const result = alertService.respondToAlert(db, {
        rawToken: req.params.token,
        decision: req.body.decision,
        ip: req.ip,
      });
      realtimeService.broadcast('requests_updated', { outcome: result.outcome });
      res.json(result);
    })
  );

  // All interactive platform routes below require completed Location + Terms gate
  const gate = requireAccessVerified(db);

  // 2. Reference Data: Hospitals (all verified hospitals on the map) & Areas & Statistics
  router.get('/hospitals', gate, (_req, res) => {
    const rows = db
      .prepare(`
        SELECT h.id, h.name, h.name_bn, h.address, h.lat, h.lng, h.phone,
               COALESCE(h.help_desk_phone, h.phone) AS help_desk_phone,
               COALESCE(h.blood_bank_phone, h.phone) AS blood_bank_phone,
               h.category, h.is_verified,
               a.id AS area_id, a.name AS area_name, a.name_bn AS area_name_bn, a.parent_id AS area_parent_id
        FROM hospitals h
        JOIN areas a ON a.id = h.area_id
        WHERE h.is_verified = 1
        ORDER BY h.name ASC
      `)
      .all();
    res.json({ hospitals: rows });
  });

  router.get('/areas', gate, (_req, res) => {
    const rows = db.prepare('SELECT id, parent_id, level, name, name_bn, latitude, longitude FROM areas ORDER BY name ASC').all();
    res.json({ areas: rows });
  });

  router.get('/stats', gate, (_req, res) => {
    res.json(adminService.getPublicStatistics(db));
  });

  router.get('/leaderboard', gate, (req, res) => {
    res.json({ leaderboard: adminService.getLeaderboard(db, req.query.limit) });
  });

  // 3. Authentication & OTP Verification
  router.post(
    '/auth/register',
    gate,
    authLimiter,
    asyncHandler(async (req, res) => {
      const result = authService.registerUser(db, { ...req.body, ip: req.ip });
      const { _plainCode, _targetEmail, ...publicResult } = result;
      let emailDelivery = { sent: false, provider: emailService.getEmailProviderStatus() };
      if (_targetEmail && _plainCode) {
        emailDelivery = await emailService.sendOtpEmail({
          to: _targetEmail,
          code: _plainCode,
          purpose: 'register',
        });
      }
      res.status(201).json({ ...publicResult, emailDelivery });
    })
  );

  router.post(
    '/auth/otp/send',
    gate,
    otpLimiter,
    asyncHandler(async (req, res) => {
      const { target, purpose = 'guest_request' } = req.body;
      if (!target) return res.status(400).json({ error: 'Email address is required.' });
      const info = authService.createOtp(db, {
        userId: req.user ? req.user.id : null,
        target,
        purpose,
      });
      const { _plainCode, _targetEmail, ...publicInfo } = info;
      let emailDelivery = { sent: false, provider: emailService.getEmailProviderStatus() };
      if (_targetEmail && _plainCode) {
        emailDelivery = await emailService.sendOtpEmail({
          to: _targetEmail,
          code: _plainCode,
          purpose,
        });
      }
      return res.json({ ...publicInfo, emailDelivery });
    })
  );

  router.post(
    '/auth/otp/verify',
    gate,
    authLimiter,
    asyncHandler(async (req, res) => {
      const result = authService.verifyOtp(db, { ...req.body, ip: req.ip });
      res.json(result);
    })
  );

  router.post(
    '/auth/login',
    gate,
    authLimiter,
    asyncHandler(async (req, res) => {
      const result = authService.loginUser(db, { ...req.body, ip: req.ip });
      res.json(result);
    })
  );

  router.post('/auth/logout-all', gate, requireAuth, (req, res) => {
    res.json(authService.logoutAllDevices(db, req.user.id, req.ip));
  });

  router.get('/me', gate, requireAuth, (req, res) => {
    res.json({ user: authService.getPrivateProfile(db, req.user.id) });
  });

  router.patch('/me/donor', gate, requireAuth, (req, res) => {
    res.json({ user: authService.updateDonorSettings(db, req.user.id, req.body, req.ip) });
  });

  router.patch('/me/profile', gate, requireAuth, (req, res) => {
    res.json({ user: authService.updateDonorSettings(db, req.user.id, req.body, req.ip) });
  });

  router.delete('/me', gate, requireAuth, (req, res) => {
    res.json(authService.deleteAndAnonymizeAccount(db, req.user.id, req.ip));
  });

  // 4. Spatial Radius Donor Search (Requires Sign-In; privacy-safe & Girls' Privacy Shield)
  router.get('/donors/search', gate, requireAuth, (req, res) => {
    let lat = Number(req.query.lat);
    let lng = Number(req.query.lng);

    if (req.query.hospitalId) {
      const hosp = db.prepare('SELECT lat, lng FROM hospitals WHERE id = ?').get(Number(req.query.hospitalId));
      if (!hosp) return res.status(404).json({ error: 'Hospital not found.' });
      lat = hosp.lat;
      lng = hosp.lng;
    } else if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      lat = req.accessVerification.latFuzzed;
      lng = req.accessVerification.lngFuzzed;
    }

    const requestedRadius = Math.max(1, Math.min(50, Number(req.query.radiusKm) || 5));
    const useBfs = req.query.bfs !== 'false';
    const searchOpts = {
      lat,
      lng,
      radiusKm: requestedRadius,
      bloodGroup: req.query.bloodGroup || null,
      includeCompatible: req.query.includeCompatible !== 'false',
      eligibleOnly: req.query.eligibleOnly !== 'false',
      verifiedOnly: req.query.verifiedOnly === 'true',
      urgency: req.query.urgency || 'urgent',
    };

    if (useBfs) {
      const bfsResult = matchingService.searchDonorsBfs(db, searchOpts);
      return res.json({
        center: { lat, lng },
        radiusKm: bfsResult.effectiveRadiusKm,
        initialRadiusKm: bfsResult.initialRadiusKm,
        bfsExpanded: bfsResult.bfsExpanded,
        expansionSteps: bfsResult.expansionSteps,
        count: bfsResult.donors.length,
        donors: bfsResult.donors,
      });
    }

    const donors = matchingService.searchDonors(db, searchOpts);
    return res.json({
      center: { lat, lng },
      radiusKm: requestedRadius,
      initialRadiusKm: requestedRadius,
      bfsExpanded: false,
      expansionSteps: [requestedRadius],
      count: donors.length,
      donors,
    });
  });

  router.post(
    '/donors/:donorId/notify',
    gate,
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = alertService.notifySingleDonor(db, {
        requesterUserId: req.user.id,
        donorId: Number(req.params.donorId),
        hospitalId: req.body.hospitalId ? Number(req.body.hospitalId) : null,
        bloodGroup: req.body.bloodGroup || null,
        message: req.body.message || null,
        ip: req.ip,
      });
      realtimeService.broadcast('donor_notified', { donorId: Number(req.params.donorId) });
      res.json(result);
    })
  );

  router.post(
    '/donors/:donorId/untrust',
    gate,
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = penaltyService.untrustDonor(db, {
        reporterId: req.user.id,
        donorId: Number(req.params.donorId),
        requestId: req.body.requestId ? Number(req.body.requestId) : null,
        reason: req.body.reason || 'Promised to donate but did not show up',
        ip: req.ip,
      });
      res.json(result);
    })
  );

  // 5. Blood Requests, Free-text Parser, Dispatch & Tracking
  router.post(
    '/requests/parse-text',
    gate,
    asyncHandler(async (req, res) => {
      const parsed = await requestService.parseFreeTextRequest(db, req.body.text);
      res.json(parsed);
    })
  );

  router.get('/requests/open', gate, (_req, res) => {
    res.json({ requests: requestService.getPublicOpenRequests(db) });
  });

  router.get('/requests/calendar', gate, (req, res) => {
    res.json(requestService.getCalendarBookings(db, { month: req.query.month || null }));
  });

  router.get('/requests/mine', gate, requireAuth, (req, res) => {
    const rows = db
      .prepare(`
        SELECT r.id, r.blood_group, r.units_needed, r.units_accepted, r.urgency, r.needed_by,
               r.location_label, r.current_radius_km, r.status, r.created_at,
               h.name AS hospital_name
        FROM blood_requests r
        LEFT JOIN hospitals h ON h.id = r.hospital_id
        WHERE r.requester_id = ?
        ORDER BY r.id DESC LIMIT 20
      `)
      .all(req.user.id);
    res.json({ requests: rows });
  });

  router.post(
    '/requests',
    gate,
    requestCreateLimiter,
    asyncHandler(async (req, res) => {
      const created = requestService.createBloodRequest(db, {
        user: req.user,
        guestOtpToken: req.headers['x-guest-otp-token'] || req.body.guestOtpToken,
        payload: req.body,
        ip: req.ip,
      });
      const alertsDispatched = alertService.dispatchAlertsForRequest(db, created, {
        batchNo: 1,
        selectedDonorIds: req.body.selectedDonorIds,
      });
      realtimeService.broadcast('requests_updated', { requestId: created.id, action: 'created' });
      res.status(201).json({
        request: requestService.getRequestTracking(db, created.id, req.user || { id: created.requester_id, roles: { admin: false } }),
        alertsDispatched,
      });
    })
  );

  router.get(
    '/requests/:id/tracking',
    gate,
    asyncHandler(async (req, res) => {
      res.json(requestService.getRequestTracking(db, Number(req.params.id), req.user));
    })
  );

  router.post(
    '/requests/:id/donate',
    gate,
    requireRole('donor'),
    asyncHandler(async (req, res) => {
      const result = alertService.acceptOpenRequestAsDonor(db, {
        requestId: Number(req.params.id),
        donorId: req.user.id,
        ip: req.ip,
      });
      realtimeService.broadcast('requests_updated', {
        requestId: Number(req.params.id),
        outcome: result.outcome,
      });
      res.json(result);
    })
  );

  router.post(
    '/requests/:id/:action',
    gate,
    requireAuth,
    asyncHandler(async (req, res) => {
      const { id, action } = req.params;
      if (!['cancel', 'extend', 'fulfill'].includes(action)) {
        return res.status(400).json({ error: 'Unsupported action.' });
      }
      const updated = requestService.updateRequestLifecycle(db, Number(id), req.user.id, action, req.body, req.ip);
      realtimeService.broadcast('requests_updated', { requestId: Number(id), action });
      return res.json({ request: updated });
    })
  );

  // 6. Donor Inbox, Responses, History & Appeals
  router.get('/donor/alerts', gate, requireRole('donor'), (req, res) => {
    res.json({ alerts: alertService.getDonorAlertsInbox(db, req.user.id) });
  });

  router.post(
    '/donor/alerts/:alertId/respond',
    gate,
    requireRole('donor'),
    asyncHandler(async (req, res) => {
      const result = alertService.respondToAlert(db, {
        alertId: Number(req.params.alertId),
        donorId: req.user.id,
        decision: req.body.decision,
        ip: req.ip,
      });
      realtimeService.broadcast('requests_updated', { alertId: Number(req.params.alertId), outcome: result.outcome });
      res.json(result);
    })
  );

  router.get('/donor/notifications', gate, requireAuth, (req, res) => {
    const rows = db
      .prepare(`
        SELECT id, type, channel, request_id, title, body, read_at, created_at
        FROM notifications
        WHERE user_id = ?
        ORDER BY id DESC
        LIMIT 25
      `)
      .all(req.user.id);
    res.json({ notifications: rows });
  });

  // Encrypted Donor <-> Receiver Chat (AES-256-GCM)
  router.get(
    '/chats/:alertId/messages',
    gate,
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json(chatService.getChatMessages(db, { alertId: Number(req.params.alertId), userId: req.user.id }));
    })
  );

  router.post(
    '/chats/:alertId/messages',
    gate,
    requireAuth,
    asyncHandler(async (req, res) => {
      const msg = chatService.sendChatMessage(db, {
        alertId: Number(req.params.alertId),
        userId: req.user.id,
        text: req.body.message,
        ip: req.ip,
      });
      realtimeService.broadcast('chat_message', {
        alertId: msg.alertId,
        requestId: msg.requestId,
        messageId: msg.id,
      });
      res.status(201).json({ message: msg });
    })
  );

  router.get('/donor/history', gate, requireRole('donor'), (req, res) => {
    res.json({
      donations: donationService.getDonorHistory(db, req.user.id),
      penalties: penaltyService.getDonorPenalties(db, req.user.id),
    });
  });

  router.post(
    '/donor/penalties/:id/appeal',
    gate,
    requireRole('donor'),
    asyncHandler(async (req, res) => {
      res.json(penaltyService.appealPenalty(db, Number(req.params.id), req.user.id, req.body.note, req.ip));
    })
  );

  // 7. Two-sided Donation Confirmation
  router.post(
    '/donations/:id/confirm',
    gate,
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = donationService.confirmDonation(db, {
        donationId: Number(req.params.id),
        actorUserId: req.user.id,
        side: req.body.side,
        noShow: Boolean(req.body.noShow),
        ip: req.ip,
      });
      realtimeService.broadcast('donation_confirmed', {
        donationId: result.id,
        requestId: result.request_id,
        donorId: result.donor_id,
        status: result.status,
      });
      realtimeService.broadcast('requests_updated', { requestId: result.request_id, action: 'donation_confirmed' });
      res.json({ donation: result });
    })
  );

  // 8. Safety Reporting
  router.post(
    '/reports',
    gate,
    requireAuth,
    asyncHandler(async (req, res) => {
      const out = adminService.createReport(db, {
        reporterId: req.user.id,
        targetType: req.body.targetType,
        targetId: req.body.targetId,
        reason: req.body.reason,
        details: req.body.details,
        ip: req.ip,
      });
      res.status(201).json(out);
    })
  );

  // 9. Admin Panel
  router.get('/admin/overview', gate, requireRole('admin'), (_req, res) => {
    res.json(adminService.getAdminOverview(db));
  });

  router.post(
    '/admin/reports/:id/review',
    gate,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      res.json(adminService.reviewReport(db, { reportId: Number(req.params.id), adminId: req.user.id, status: req.body.status, ip: req.ip }));
    })
  );

  router.post(
    '/admin/appeals/:id/resolve',
    gate,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      res.json(adminService.resolveAppeal(db, { penaltyId: Number(req.params.id), adminId: req.user.id, decision: req.body.decision, ip: req.ip }));
    })
  );

  router.post(
    '/admin/users/:id/ban',
    gate,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      res.json(adminService.banUser(db, { targetUserId: Number(req.params.id), adminId: req.user.id, reason: req.body.reason, ip: req.ip }));
    })
  );

  router.put(
    '/admin/settings/:key',
    gate,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      res.json({ settings: adminService.updateSystemSetting(db, { key: req.params.key, value: req.body.value, adminId: req.user.id, ip: req.ip }) });
    })
  );

  // 10. AI Blood Assistant (RoktoBot) & News Portal Accident Emergency Broadcast
  router.post(
    '/ai/chat',
    gate,
    asyncHandler(async (req, res) => {
      const result = await aiService.askBloodAssistant({
        message: req.body?.message,
        language: req.body?.language || 'auto',
      });
      res.json(result);
    })
  );

  router.get(
    '/news/accidents',
    gate,
    asyncHandler(async (req, res) => {
      if (req.query.includeDrafts === 'true') {
        if (!req.user?.roles?.admin) {
          return res.status(403).json({ error: 'Admin role required' });
        }
        const alerts = newsAccidentService.listAccidentIncidents(db, { includeDrafts: true });
        return res.json({ source: 'db_admin', scannedAt: new Date().toISOString(), count: alerts.length, alerts });
      }
      const approved = newsAccidentService.listAccidentIncidents(db, { includeDrafts: false });
      const live = await newsAccidentService.scanAccidentNews(db, {
        forceRefresh: req.query.refresh === 'true',
        skipNetwork: req.query.skipNetwork === 'true',
      });
      const combined = approved.length ? [...approved, ...(live.alerts || []).filter((a) => !String(a.id).startsWith('standby'))] : live.alerts || [];
      res.json({ ...live, count: combined.length, alerts: combined });
    })
  );

  router.post(
    '/news/accidents/scan',
    gate,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const result = await newsAccidentService.scanAccidentNews(db, {
        forceRefresh: req.query.refresh === 'true',
        skipNetwork: req.query.skipNetwork === 'true',
      });
      const itemsToIngest = (result.alerts || []).filter((a) => !String(a.id).startsWith('standby'));
      const inserted = newsAccidentService.ingestAccidentItems(db, itemsToIngest);
      res.json({ scanned: itemsToIngest.length, inserted: inserted.length, incidents: inserted });
    })
  );

  router.post(
    '/news/accidents/:id/review',
    gate,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const incident = newsAccidentService.reviewAccidentIncident(db, {
        id: req.params.id,
        decision: req.body?.decision,
        adminId: req.user.id,
      });
      res.json({ incident });
    })
  );

  return router;
}

module.exports = { createApiRouter };

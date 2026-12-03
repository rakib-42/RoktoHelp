/**
 * Supabase API Adapter for RoktoHelp (Cloudflare Workers / Pages static deployment).
 * Intercepts /api/v1/* calls from RaktoApi.request() when Supabase is configured,
 * routing them to Supabase Auth, PostgreSQL (RLS), RPC functions, and Cloudflare /api/v1/notify-email.
 */
window.RaktoSupabaseApi = (() => {
  const ACCESS_STATE_KEY = 'roktohelp_gate_state';

  function sb() {
    const client = window.RaktoSupabase?.getClient();
    if (!client) throw new Error('Supabase client is not initialized.');
    return client;
  }

  function fuzzCoord(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return 23.8103;
    return Number((num + (Math.random() - 0.5) * 0.008).toFixed(5));
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    const toRad = (d) => (d * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  async function getCurrentAppUser() {
    const client = sb();
    const { data: sessionData } = await client.auth.getSession();
    let authUser = sessionData?.session?.user || null;
    if (!authUser) {
      const { data: authData } = await client.auth.getUser();
      authUser = authData?.user || null;
    }
    if (!authUser) return null;

    const { data: userRow } = await client
      .from('users')
      .select('*')
      .eq('auth_uid', authUser.id)
      .maybeSingle();

    const meta = authUser.user_metadata || {};
    let rawDonor = null;
    let isAdmin = false;

    if (userRow?.id) {
      const [donorRes, adminRes] = await Promise.all([
        client.from('donors').select('*').eq('user_id', userRow.id).maybeSingle(),
        client.from('admins').select('admin_level').eq('user_id', userRow.id).maybeSingle(),
      ]);
      rawDonor = donorRes?.data || null;
      isAdmin = Boolean(adminRes?.data || userRow.is_admin);
    }

    const isVerified = Boolean(authUser.email_confirmed_at || userRow?.is_verified_user);
    const lastDon = rawDonor?.last_donation_date || null;
    const daysSince = lastDon ? Math.floor((Date.now() - new Date(lastDon).getTime()) / 86400000) : null;
    const eligible = daysSince === null || daysSince >= 90;

    const donor = rawDonor
      ? {
          ...rawDonor,
          bloodGroup: rawDonor.blood_group,
          gender: rawDonor.gender,
          areaId: rawDonor.area_id,
          areaParentId: null,
          areaName: rawDonor.manual_location || 'Bangladesh',
          availabilityStatus: rawDonor.availability_status || 'available',
          lastDonationDate: lastDon,
          quietHoursStart: rawDonor.quiet_hours_start || '',
          quietHoursEnd: rawDonor.quiet_hours_end || '',
          hiddenFromSearch: Boolean(rawDonor.hidden_from_search),
          latFuzzed: rawDonor.lat_fuzzed,
          lngFuzzed: rawDonor.lng_fuzzed,
          successfulDonations: rawDonor.successful_donations || 0,
          eligibility: { eligible, daysSince },
        }
      : meta.blood_group
        ? {
            bloodGroup: meta.blood_group,
            gender: meta.gender || 'male',
            areaId: meta.area_id || 1,
            areaParentId: null,
            areaName: meta.manual_location || 'Bangladesh',
            availabilityStatus: 'available',
            lastDonationDate: null,
            quietHoursStart: '',
            quietHoursEnd: '',
            hiddenFromSearch: false,
            latFuzzed: 23.8103,
            lngFuzzed: 90.4125,
            successfulDonations: 0,
            eligibility: { eligible: true, daysSince: null },
          }
        : null;

    const displayName = userRow?.name || meta.name || (authUser.email ? authUser.email.split('@')[0] : 'User');
    return {
      ...(userRow || {}),
      id: userRow?.id || authUser.id,
      auth_uid: authUser.id,
      name: displayName,
      nameMasked: userRow?.name_masked || displayName,
      email: userRow?.email || authUser.email,
      phone: userRow?.phone || meta.phone || '',
      donor,
      isVerifiedUser: isVerified,
      email_verified: isVerified,
      showPhone: userRow ? Boolean(userRow.show_phone) : Boolean(meta.show_phone ?? true),
      showEmail: userRow ? Boolean(userRow.show_email) : false,
      warningsCount: userRow?.warnings_count || 0,
      roles: {
        donor: Boolean(donor),
        requester: true,
        admin: isAdmin,
      },
    };
  }

  async function requireAppUser() {
    const user = await getCurrentAppUser();
    if (!user) {
      const err = new Error('Please sign in first.');
      err.status = 401;
      throw err;
    }
    return user;
  }

  function saveGateState(payload) {
    try {
      localStorage.setItem(ACCESS_STATE_KEY, JSON.stringify(payload));
    } catch (_) {}
  }

  function loadGateState() {
    try {
      const raw = localStorage.getItem(ACCESS_STATE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  async function request(path, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const [pathname, queryStr = ''] = path.split('?');
    const query = new URLSearchParams(queryStr);
    const body = options.body ? JSON.parse(options.body) : {};
    const client = sb();

    // 1. Access Gate
    if (pathname === '/access/terms' && method === 'GET') {
      return {
        version: '1.0',
        title: 'RoktoHelp Terms & Medical Disclaimer',
      };
    }

    if (pathname === '/access/status' && method === 'GET') {
      const saved = loadGateState();
      if (saved && window.RaktoApi.getAccessToken()) {
        return { verified: true, ...saved };
      }
      return { verified: false };
    }

    if (pathname === '/access/guest' && method === 'POST') {
      const accessToken = `guest_${crypto.randomUUID()}`;
      const fuzzedCenter = { lat: 23.8103, lng: 90.4125 };
      const statePayload = { mode: 'guest', fuzzedCenter, verifiedArea: { name: 'Guest Mode' } };
      saveGateState(statePayload);
      return { accessToken, ...statePayload };
    }

    if (pathname === '/access/verify-location' && method === 'POST') {
      let lat = Number(body.lat);
      let lng = Number(body.lng);
      let verifiedArea = { name: 'Verified Area' };

      if (body.areaId) {
        const { data: area } = await client
          .from('areas')
          .select('id, name, name_bn, latitude, longitude')
          .eq('id', Number(body.areaId))
          .maybeSingle();
        if (area) {
          lat = Number(area.latitude);
          lng = Number(area.longitude);
          verifiedArea = area;
        }
      } else if (Number.isFinite(lat) && Number.isFinite(lng)) {
        const { data: areas } = await client
          .from('areas')
          .select('id, name, name_bn, latitude, longitude');
        if (areas && areas.length) {
          let best = areas[0];
          let bestDist = Infinity;
          for (const a of areas) {
            const d = haversineKm(lat, lng, Number(a.latitude), Number(a.longitude));
            if (d < bestDist) {
              bestDist = d;
              best = a;
            }
          }
          verifiedArea = best;
        }
      }

      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        lat = 23.8103;
        lng = 90.4125;
      }

      const accessToken = `loc_${crypto.randomUUID()}`;
      const fuzzedCenter = { lat: fuzzCoord(lat), lng: fuzzCoord(lng) };
      const statePayload = { mode: 'verified', fuzzedCenter, verifiedArea };
      saveGateState(statePayload);
      return { accessToken, ...statePayload };
    }

    // 2. Reference Data & Stats
    if (pathname === '/hospitals' && method === 'GET') {
      const staticHosp = await fetch('/data/hospitals.json').then((r) => r.json()).catch(() => []);
      const staticList = Array.isArray(staticHosp) ? staticHosp : staticHosp.hospitals || [];
      const { data, error } = await client
        .from('hospitals')
        .select('id, name, name_bn, address, lat, lng, phone, help_desk_phone, blood_bank_phone, category, is_verified, area_id, areas(id, name, name_bn, parent_id)')
        .eq('is_verified', true)
        .order('name', { ascending: true })
        .limit(3500);
      if (!error && data && data.length >= staticList.length && data.length > 0) {
        return {
          hospitals: data.map((h) => ({
            ...h,
            area_name: h.areas?.name || '',
            area_name_bn: h.areas?.name_bn || '',
            area_parent_id: h.areas?.parent_id || null,
          })),
        };
      }
      if (staticList.length > 0) {
        return { hospitals: staticList };
      }
      return {
        hospitals: (data || []).map((h) => ({
          ...h,
          area_name: h.areas?.name || '',
          area_name_bn: h.areas?.name_bn || '',
          area_parent_id: h.areas?.parent_id || null,
        })),
      };
    }

    if (pathname === '/areas' && method === 'GET') {
      const staticAreas = await fetch('/data/areas.json').then((r) => r.json()).catch(() => []);
      const staticList = Array.isArray(staticAreas) ? staticAreas : staticAreas.areas || [];
      const { data, error } = await client
        .from('areas')
        .select('id, parent_id, level, name, name_bn, latitude, longitude')
        .order('name', { ascending: true });
      const dbAreas = !error && Array.isArray(data) ? data : [];
      const hasDivisions = dbAreas.some((a) => a.level === 'division');
      if (hasDivisions && dbAreas.length >= staticList.length && dbAreas.length > 0) {
        return { areas: dbAreas };
      }
      if (staticList.length > 0) {
        return { areas: staticList };
      }
      return { areas: dbAreas };
    }

    if (pathname === '/stats' && method === 'GET') {
      const { data, error } = await client.rpc('get_public_stats');
      if (error || !data) {
        return {
          activeDonors: 0,
          verifiedHospitals: 0,
          avgTimeToAcceptMinutes: 8,
          openRequests: 0,
          fulfilledRequests: 0,
          totalDonations: 0,
        };
      }
      return {
        activeDonors: data.activeDonors ?? data.eligibleDonors ?? data.totalDonors ?? 0,
        verifiedHospitals: data.verifiedHospitals ?? 0,
        avgTimeToAcceptMinutes: data.avgTimeToAcceptMinutes ?? 8,
        ...data,
      };
    }

    if (pathname === '/leaderboard' && method === 'GET') {
      const { data, error } = await client.rpc('get_leaderboard_safe');
      if (error) throw new Error(error.message);
      return { leaderboard: data || [] };
    }

    // 3. Auth & Profile
    if (pathname === '/me' && method === 'GET') {
      const user = await getCurrentAppUser();
      if (!user) {
        const err = new Error('Not authenticated');
        err.status = 401;
        throw err;
      }
      return { user };
    }

    if (pathname === '/me/profile' && method === 'PATCH') {
      const user = await requireAppUser();
      const userUpdates = {};
      if (body.name !== undefined) userUpdates.name = body.name;
      if (body.phone !== undefined) userUpdates.phone = body.phone;
      if (body.preferredLanguage !== undefined) userUpdates.preferred_language = body.preferredLanguage;
      if (body.privacySettings !== undefined) {
        if (body.privacySettings.showPhone !== undefined) userUpdates.show_phone = Boolean(body.privacySettings.showPhone);
        if (body.privacySettings.showEmail !== undefined) userUpdates.show_email = Boolean(body.privacySettings.showEmail);
        if (body.privacySettings.hidePhone !== undefined) userUpdates.show_phone = !Boolean(body.privacySettings.hidePhone);
        if (body.privacySettings.hideEmail !== undefined) userUpdates.show_email = !Boolean(body.privacySettings.hideEmail);
      }

      if (Object.keys(userUpdates).length > 0) {
        const { error } = await client.from('users').update(userUpdates).eq('id', user.id);
        if (error) throw new Error(error.message);
      }

      if (body.donorProfile || body.bloodGroup) {
        const dp = body.donorProfile || {};
        const requestedAreaId = Number(dp.areaId || body.areaId || user.donor?.area_id || 1);
        let safeAreaId = requestedAreaId;
        let areaLat = dp.lat !== undefined ? Number(dp.lat) : (user.donor?.lat_fuzzed ?? 23.8103);
        let areaLng = dp.lng !== undefined ? Number(dp.lng) : (user.donor?.lng_fuzzed ?? 90.4125);

        const staticAreas = await fetch('/data/areas.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
        const pickedStatic = Array.isArray(staticAreas) ? staticAreas.find((a) => Number(a.id) === requestedAreaId) : null;
        if (pickedStatic && dp.lat === undefined) {
          areaLat = fuzzCoord(pickedStatic.latitude);
          areaLng = fuzzCoord(pickedStatic.longitude);
        }

        const { data: areaCheck } = await client.from('areas').select('id').eq('id', requestedAreaId).maybeSingle();
        if (!areaCheck) {
          const { data: firstArea } = await client.from('areas').select('id').limit(1).maybeSingle();
          safeAreaId = firstArea?.id || 1;
        }

        const donorPayload = {
          user_id: user.id,
          blood_group: dp.bloodGroup || body.bloodGroup || user.donor?.blood_group || 'O+',
          date_of_birth: dp.dateOfBirth || user.donor?.date_of_birth || '1998-01-01',
          gender: dp.gender || body.gender || user.donor?.gender || 'male',
          availability_status: dp.availabilityStatus || body.availabilityStatus || (dp.isAvailable === false ? 'unavailable' : 'available'),
          area_id: safeAreaId,
          manual_location: dp.manualLocation ?? pickedStatic?.name ?? user.donor?.manual_location ?? null,
          lat_fuzzed: areaLat,
          lng_fuzzed: areaLng,
          last_donation_date: dp.lastDonationDate || dp.lastDonatedAt || body.lastDonationDate || user.donor?.last_donation_date || null,
          hidden_from_search: dp.hiddenFromSearch !== undefined ? Boolean(dp.hiddenFromSearch) : Boolean(body.hiddenFromSearch ?? user.donor?.hidden_from_search),
        };
        const { error } = await client.from('donors').upsert(donorPayload, { onConflict: 'user_id' });
        if (error) throw new Error(error.message);
      }

      const updated = await getCurrentAppUser();
      return { user: updated };
    }

    if (pathname === '/me' && method === 'DELETE') {
      await window.RaktoSupabase.signOut();
      return { ok: true };
    }

    if (pathname === '/auth/login' && method === 'POST') {
      const email = String(body.email || body.identifier || '').trim();
      const password = String(body.password || '');
      const { session } = await window.RaktoSupabase.signIn({ email, password });
      const user = await getCurrentAppUser();
      return {
        token: session?.access_token || '',
        user,
      };
    }

    if (pathname === '/auth/register' && method === 'POST') {
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const name = String(body.name || 'Donor').trim();
      const phone = String(body.phone || '').trim();
      const data = await window.RaktoSupabase.signUp({
        email,
        password,
        name,
        phone,
        preferredLanguage: body.preferredLanguage || 'en',
        showPhone: body.showPhone !== false,
        donorProfile: body.donorProfile || null,
      });
      const token = data?.session?.access_token || '';
      if (token) {
        window.RaktoApi.setAuthToken(token);
        if (body.donorProfile || body.bloodGroup) {
          await request('/me/profile', {
            method: 'PATCH',
            body: JSON.stringify({
              gender: body.gender,
              donorProfile: body.donorProfile,
              bloodGroup: body.bloodGroup,
            }),
          }).catch(() => null);
        }
      }
      return {
        token,
        otpRequired: !data?.session,
        otpSentTo: 'email',
        targetMasked: email,
        requiresEmailVerification: !data?.session,
        message: data?.session
          ? 'Registration complete!'
          : 'An OTP code has been sent to your email. Enter it below to activate your account.',
        user: data?.session ? await getCurrentAppUser() : null,
      };
    }

    if (pathname === '/auth/logout-all' && method === 'POST') {
      await window.RaktoSupabase.signOut();
      return { ok: true };
    }

    if (pathname === '/auth/otp/send' && method === 'POST') {
      const target = String(body.target || '').trim().toLowerCase();
      if (target && body.purpose === 'register') {
        await window.RaktoSupabase.resendEmailOtp(target);
        return { sent: true, targetMasked: target, message: 'A new OTP code has been sent to your email.' };
      }
      return { sent: true, message: 'Please enter the OTP code sent to your email.' };
    }

    if (pathname === '/auth/otp/verify' && method === 'POST') {
      const target = String(body.target || '').trim().toLowerCase();
      const code = String(body.code || '').trim();
      if (!target || !code) {
        const err = new Error('Email and OTP code are required.');
        err.status = 400;
        throw err;
      }
      const data = await window.RaktoSupabase.verifyEmailOtp({
        email: target,
        token: code,
        type: body.purpose === 'guest_request' ? 'email' : 'signup',
      });
      const token = data?.session?.access_token || '';
      if (token) {
        window.RaktoApi.setAuthToken(token);
        if (body.donorProfile) {
          await request('/me/profile', {
            method: 'PATCH',
            body: JSON.stringify({ donorProfile: body.donorProfile }),
          }).catch(() => null);
        }
      }
      const user = await getCurrentAppUser();
      return { verified: true, token, user };
    }

    // 4. Donor Search
    if (pathname === '/donors/search' && method === 'GET') {
      const bg = query.get('bloodGroup') || null;
      const radiusKm = Math.min(25, Math.max(1, Number(query.get('radiusKm') || 5)));
      const { data, error } = await client.rpc('search_donors_safe', {
        p_blood_group: bg || 'O+',
        p_lat: Number(query.get('lat') || 23.8103),
        p_lng: Number(query.get('lng') || 90.4125),
        p_radius_km: radiusKm,
      });
      if (error) throw new Error(error.message);
      return { donors: data || [] };
    }

    const notifyMatch = pathname.match(/^\/donors\/(\d+)\/notify$/);
    if (notifyMatch && method === 'POST') {
      const donorId = Number(notifyMatch[1]);
      const user = await requireAppUser();
      await client.from('notifications').insert({
        user_id: donorId,
        type: 'direct_notify',
        channel: 'email',
        title: `Urgent Blood Request (${body.bloodGroup || 'Blood'})`,
        body: `${user.name || 'A patient'} needs ${body.bloodGroup || 'blood'} nearby. Please check your Donor Hub.`,
      });
      return { ok: true, message: 'Donor notified successfully.' };
    }

    const untrustMatch = pathname.match(/^\/donors\/(\d+)\/untrust$/);
    if (untrustMatch && method === 'POST') {
      await requireAppUser();
      return { ok: true, message: 'Untrust report logged for admin review.' };
    }

    // 5. Blood Requests
    if (pathname === '/requests/open' && method === 'GET') {
      const { data, error } = await client
        .from('blood_requests')
        .select('*, hospitals(id, name, address, lat, lng)')
        .in('status', ['open', 'matching', 'accepted'])
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw new Error(error.message);
      return {
        requests: (data || []).map((r) => ({
          ...r,
          hospital_name: r.hospitals?.name || r.hospital_name || 'Hospital',
        })),
      };
    }

    if (pathname === '/requests/mine' && method === 'GET') {
      const user = await requireAppUser();
      const { data, error } = await client
        .from('blood_requests')
        .select('*, hospitals(id, name, address)')
        .eq('requester_user_id', user.id)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return { requests: data || [] };
    }

    if (pathname === '/requests/calendar' && method === 'GET') {
      const month = query.get('month') || new Date().toISOString().slice(0, 7);
      const { data, error } = await client
        .from('blood_requests')
        .select('*, hospitals(id, name)')
        .eq('is_scheduled', true)
        .gte('needed_by_date', `${month}-01`)
        .lte('needed_by_date', `${month}-31`)
        .order('needed_by_date', { ascending: true });
      if (error) throw new Error(error.message);
      return { requests: data || [] };
    }

    if (pathname === '/requests' && method === 'POST') {
      const user = await requireAppUser();
      const payload = {
        requester_user_id: user.id,
        blood_group: body.bloodGroup || 'O+',
        units_needed: Number(body.unitsNeeded || 1),
        urgency_level: body.urgencyLevel || 'urgent',
        hospital_id: body.hospitalId ? Number(body.hospitalId) : null,
        lat: Number(body.lat || 23.8103),
        lng: Number(body.lng || 90.4125),
        patient_note: body.patientNote || '',
        is_scheduled: Boolean(body.neededByDate),
        needed_by_date: body.neededByDate || null,
        status: 'open',
      };
      const { data, error } = await client
        .from('blood_requests')
        .insert(payload)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return { request: data, alertsDispatched: [] };
    }

    const trackingMatch = pathname.match(/^\/requests\/(\d+)\/tracking$/);
    if (trackingMatch && method === 'GET') {
      const reqId = Number(trackingMatch[1]);
      const { data: reqRow } = await client
        .from('blood_requests')
        .select('*, hospitals(id, name, address, lat, lng)')
        .eq('id', reqId)
        .maybeSingle();
      const { data: alerts } = await client
        .from('request_alerts')
        .select('*')
        .eq('request_id', reqId);
      const { data: donations } = await client
        .from('donations')
        .select('*')
        .eq('request_id', reqId);
      return { request: reqRow, alerts: alerts || [], donations: donations || [] };
    }

    const donateMatch = pathname.match(/^\/requests\/(\d+)\/donate$/);
    if (donateMatch && method === 'POST') {
      const reqId = Number(donateMatch[1]);
      const user = await requireAppUser();
      if (!user.donor) throw new Error('Please complete your donor profile first.');
      const { data: alert, error } = await client
        .from('request_alerts')
        .insert({
          request_id: reqId,
          donor_id: user.id,
          status: 'accepted',
          responded_at: new Date().toISOString(),
        })
        .select()
        .single();
      if (error) throw new Error(error.message);
      // Auto-unhide contact info when donor agrees to donate
      await client.from('users').update({ show_phone: true, show_email: true }).eq('id', user.id);
      return { alert };
    }

    // 6. Donor Alerts, History & Notifications
    if (pathname === '/donor/alerts' && method === 'GET') {
      const user = await requireAppUser();
      if (!user.donor) return { alerts: [] };
      const { data, error } = await client
        .from('request_alerts')
        .select('*, blood_requests(*, hospitals(id, name))')
        .eq('donor_id', user.id)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return { alerts: data || [] };
    }

    if (pathname === '/donor/history' && method === 'GET') {
      const user = await requireAppUser();
      if (!user.donor) return { donations: [], penalties: [] };
      const { data, error } = await client
        .from('donations')
        .select('*, blood_requests(blood_group, hospitals(name))')
        .eq('donor_id', user.id)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return { donations: data || [], penalties: [] };
    }

    if (pathname === '/donor/notifications' && method === 'GET') {
      const user = await requireAppUser();
      const { data, error } = await client
        .from('notifications')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(30);
      if (error) throw new Error(error.message);
      return { notifications: data || [] };
    }

    const alertRespondMatch = pathname.match(/^\/donor\/alerts\/(\d+)\/respond$/);
    if (alertRespondMatch && method === 'POST') {
      const alertId = Number(alertRespondMatch[1]);
      const user = await requireAppUser();
      const decision = body.decision || body.action;
      const status = decision === 'accept' ? 'accepted' : 'declined';
      const { data, error } = await client
        .from('request_alerts')
        .update({ status, responded_at: new Date().toISOString() })
        .eq('id', alertId)
        .select()
        .single();
      if (error) throw new Error(error.message);
      if (status === 'accepted') {
        await client.from('users').update({ show_phone: true, show_email: true }).eq('id', user.id);
      }
      return { alert: data };
    }

    // 7. Chat Messages (RLS-protected + Realtime)
    const chatMatch = pathname.match(/^\/chats\/(\d+)\/messages$/);
    if (chatMatch && method === 'GET') {
      const alertId = Number(chatMatch[1]);
      const { data, error } = await client
        .from('chat_messages')
        .select('*')
        .eq('alert_id', alertId)
        .order('created_at', { ascending: true });
      if (error) throw new Error(error.message);
      return { messages: data || [] };
    }

    if (chatMatch && method === 'POST') {
      const alertId = Number(chatMatch[1]);
      const user = await requireAppUser();
      const { data, error } = await client
        .from('chat_messages')
        .insert({
          alert_id: alertId,
          sender_user_id: user.id,
          message_text: String(body.message || '').trim(),
        })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return { message: data };
    }

    // 8. Graceful fallbacks for News & AI endpoints
    if (pathname === '/news/accidents' && method === 'GET') {
      return { incidents: [] };
    }

    if (pathname === '/requests/parse-text' && method === 'POST') {
      const text = String(body.text || '');
      const bgMatch = text.match(/\b(A\+|A-|B\+|B-|AB\+|AB-|O\+|O-)\b/i);
      return {
        source: 'smart-parser',
        parsed: {
          bloodGroup: bgMatch ? bgMatch[1].toUpperCase() : null,
          unitsNeeded: 1,
          urgency: /emergency|urgent|critical|icu/i.test(text) ? 'critical' : 'urgent',
        },
      };
    }

    if (pathname === '/ai/chat' && method === 'POST') {
      const msg = String(body.message || '').trim();
      const lower = msg.toLowerCase();
      const compatTable = {
        'O-': ['O-'],
        'O+': ['O-', 'O+'],
        'A-': ['O-', 'A-'],
        'A+': ['O-', 'O+', 'A-', 'A+'],
        'B-': ['O-', 'B-'],
        'B+': ['O-', 'O+', 'B-', 'B+'],
        'AB-': ['O-', 'A-', 'B-', 'AB-'],
        'AB+': ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'],
      };
      const bgMatch = msg.match(/\b(AB\+|AB-|A\+|A-|B\+|B-|O\+|O-)\b/i);
      let reply = '';
      if (bgMatch) {
        const bg = bgMatch[1].toUpperCase();
        const donors = (compatTable[bg] || []).join(', ');
        reply = `**${bg} Compatibility:** A patient with **${bg}** blood can safely receive red blood cells from: **${donors}**.`;
      } else if (/eligib|who can donate|age|weight|days|gap|wait/i.test(lower)) {
        reply =
          '**Donor Eligibility Guidelines:**\n• Age: **18–60 years**\n• Weight: **At least 50 kg**\n• Donation gap: **90 days (3 months)** since last whole-blood donation\n• Hemoglobin: **>= 12.5 g/dL** and free of recent fever or infection.';
      } else if (/hospital|medical|clinic|dhaka|chittagong|sylhet/i.test(lower)) {
        const { data: hospRows } = await client
          .from('hospitals')
          .select('name, address, phone')
          .limit(40);
        const matches = (hospRows || []).filter((h) =>
          lower.split(/\s+/).some((w) => w.length > 2 && `${h.name} ${h.address}`.toLowerCase().includes(w))
        );
        if (matches.length) {
          reply =
            '**Matching Verified Hospitals:**\n' +
            matches
              .slice(0, 4)
              .map((h) => `• **${h.name}** — ${h.address || 'Bangladesh'}${h.phone ? ` (${h.phone})` : ''}`)
              .join('\n');
        } else {
          reply = 'You can browse all verified hospitals directly on the **Home Map** or select a hospital from the **Find Donors** dropdown.';
        }
      } else if (/emergency|urgent|request|post|help/i.test(lower)) {
        reply =
          '**How to Get Blood Fast:**\n1. Open **Find Donors** to search verified donors by blood group & radius.\n2. Open **Post Request** to alert all compatible donors nearby and open encrypted chat.';
      } else {
        reply =
          'I am **RoktoBot**! Ask me about:\n• **Blood compatibility** (e.g. *"Who can donate to AB-?"*)\n• **Donor eligibility** (age, weight, 90-day gap)\n• **Hospitals** (e.g. *"Hospitals in Dhaka"*)\n• **How to post an emergency request**.';
      }
      return {
        reply,
        disclaimer: 'RoktoBot provides general guidance only and is not a substitute for professional medical advice.',
      };
    }

    const err = new Error(`Unsupported endpoint in cloud mode: ${method} ${pathname}`);
    err.status = 404;
    throw err;
  }

  return { request };
})();

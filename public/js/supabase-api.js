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
    const { data: authData } = await client.auth.getUser();
    const authUser = authData?.user;
    if (!authUser) return null;

    const { data: userRow } = await client
      .from('users')
      .select('*, donors(*)')
      .eq('auth_user_id', authUser.id)
      .maybeSingle();

    if (!userRow) return null;
    const donor = Array.isArray(userRow.donors) ? userRow.donors[0] : userRow.donors;
    return {
      ...userRow,
      donor: donor || null,
      email_verified: Boolean(authUser.email_confirmed_at || userRow.is_verified_user),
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
      const { data, error } = await client
        .from('hospitals')
        .select('id, name, name_bn, address, lat, lng, phone, help_desk_phone, blood_bank_phone, category, is_verified, area_id, areas(id, name, name_bn, parent_id)')
        .eq('is_verified', true)
        .order('name', { ascending: true });
      if (!error && data && data.length > 0) {
        return {
          hospitals: data.map((h) => ({
            ...h,
            area_name: h.areas?.name || '',
            area_name_bn: h.areas?.name_bn || '',
            area_parent_id: h.areas?.parent_id || null,
          })),
        };
      }
      const fallback = await fetch('/data/hospitals.json').then((r) => r.json()).catch(() => []);
      return { hospitals: Array.isArray(fallback) ? fallback : fallback.hospitals || [] };
    }

    if (pathname === '/areas' && method === 'GET') {
      const { data, error } = await client
        .from('areas')
        .select('id, parent_id, level, name, name_bn, latitude, longitude')
        .order('name', { ascending: true });
      if (error) throw new Error(error.message);
      return { areas: data || [] };
    }

    if (pathname === '/stats' && method === 'GET') {
      const { data, error } = await client.rpc('get_public_stats');
      if (error) {
        return {
          totalDonors: 0,
          eligibleDonors: 0,
          openRequests: 0,
          fulfilledRequests: 0,
          totalDonations: 0,
        };
      }
      return data || {};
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
      if (body.phone !== undefined) userUpdates.phone_encrypted = body.phone;
      if (body.gender !== undefined) userUpdates.gender = body.gender;
      if (body.preferredLanguage !== undefined) userUpdates.preferred_language = body.preferredLanguage;
      if (body.privacySettings !== undefined) {
        if (body.privacySettings.hidePhone !== undefined) userUpdates.privacy_hide_phone = Boolean(body.privacySettings.hidePhone);
        if (body.privacySettings.hideEmail !== undefined) userUpdates.privacy_hide_email = Boolean(body.privacySettings.hideEmail);
        if (body.privacySettings.girlsOnlyShield !== undefined) userUpdates.girls_only_shield = Boolean(body.privacySettings.girlsOnlyShield);
      }

      if (Object.keys(userUpdates).length > 0) {
        const { error } = await client.from('users').update(userUpdates).eq('id', user.id);
        if (error) throw new Error(error.message);
      }

      if (body.donorProfile || body.bloodGroup) {
        const dp = body.donorProfile || {};
        const donorPayload = {
          user_id: user.id,
          blood_group: dp.bloodGroup || body.bloodGroup || user.donor?.blood_group || 'O+',
          is_available: dp.isAvailable !== undefined ? Boolean(dp.isAvailable) : (user.donor?.is_available ?? true),
          area_id: dp.areaId || user.donor?.area_id || null,
          lat: dp.lat !== undefined ? Number(dp.lat) : (user.donor?.lat ?? 23.8103),
          lng: dp.lng !== undefined ? Number(dp.lng) : (user.donor?.lng ?? 90.4125),
          last_donated_at: dp.lastDonatedAt || user.donor?.last_donated_at || null,
          willing_for_emergency: dp.willingForEmergency !== undefined ? Boolean(dp.willingForEmergency) : true,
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
      const email = String(body.email || '').trim();
      const password = String(body.password || '');
      const name = String(body.name || 'Donor').trim();
      const phone = String(body.phone || '').trim();
      const data = await window.RaktoSupabase.signUp({ email, password, name, phone });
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
        requiresEmailVerification: !data?.session,
        message: data?.session
          ? 'Registration complete!'
          : 'Verification email sent via Resend. Please check your inbox and verify before signing in.',
        user: data?.session ? await getCurrentAppUser() : null,
      };
    }

    if (pathname === '/auth/logout-all' && method === 'POST') {
      await window.RaktoSupabase.signOut();
      return { ok: true };
    }

    if (pathname === '/auth/otp/send' && method === 'POST') {
      return { sent: true, message: 'Please use the verification link sent to your email.' };
    }

    if (pathname === '/auth/otp/verify' && method === 'POST') {
      const user = await getCurrentAppUser();
      return { verified: Boolean(user?.email_verified), user };
    }

    // 4. Donor Search
    if (pathname === '/donors/search' && method === 'GET') {
      const { data, error } = await client.rpc('search_donors_safe', {
        p_blood_group: query.get('bloodGroup') || 'O+',
        p_lat: Number(query.get('lat') || 23.8103),
        p_lng: Number(query.get('lng') || 90.4125),
        p_radius_km: Number(query.get('radiusKm') || 20),
      });
      if (error) throw new Error(error.message);
      return { donors: data || [] };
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
      return { request: data };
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
          donor_id: user.donor.id,
          status: 'accepted',
          responded_at: new Date().toISOString(),
        })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return { alert };
    }

    // 6. Donor Alerts, History & Notifications
    if (pathname === '/donor/alerts' && method === 'GET') {
      const user = await requireAppUser();
      if (!user.donor) return { alerts: [] };
      const { data, error } = await client
        .from('request_alerts')
        .select('*, blood_requests(*, hospitals(id, name))')
        .eq('donor_id', user.donor.id)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return { alerts: data || [] };
    }

    if (pathname === '/donor/history' && method === 'GET') {
      const user = await requireAppUser();
      if (!user.donor) return { donations: [] };
      const { data, error } = await client
        .from('donations')
        .select('*, blood_requests(blood_group, hospitals(name))')
        .eq('donor_id', user.donor.id)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return { donations: data || [] };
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
      const status = body.action === 'accept' ? 'accepted' : 'declined';
      const { data, error } = await client
        .from('request_alerts')
        .update({ status, responded_at: new Date().toISOString() })
        .eq('id', alertId)
        .select()
        .single();
      if (error) throw new Error(error.message);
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
        parsed: {
          bloodGroup: bgMatch ? bgMatch[1].toUpperCase() : null,
          unitsNeeded: 1,
          urgencyLevel: /emergency|urgent|critical|icu/i.test(text) ? 'emergency' : 'urgent',
        },
      };
    }

    if (pathname === '/ai/chat' && method === 'POST') {
      return {
        reply:
          'RoktoBot is running in cloud mode. Use the Find Donors tab for live radius search, or Post Request to alert compatible donors.',
      };
    }

    const err = new Error(`Unsupported endpoint in cloud mode: ${method} ${pathname}`);
    err.status = 404;
    throw err;
  }

  return { request };
})();

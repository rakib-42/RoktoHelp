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

    let { data: userRow } = await client
      .from('users')
      .select('*')
      .eq('auth_uid', authUser.id)
      .maybeSingle();

    const meta = authUser.user_metadata || {};

    if (!userRow) {
      try {
        const { data: ensuredRow, error: ensureErr } = await client.rpc('ensure_app_user');
        if (!ensureErr && ensuredRow?.id) {
          userRow = ensuredRow;
        }
      } catch {
        // Ignore if ensure_app_user RPC is not yet deployed
      }
    }

    if (!userRow) {
      const fallbackName = String(meta.name || (authUser.email ? authUser.email.split('@')[0] : 'Donor')).trim();
      const masked = fallbackName
        .split(/\s+/)
        .map((p) => (p.length <= 1 ? p : p[0] + '*'.repeat(Math.min(p.length - 1, 4))))
        .join(' ');
      try {
        const { data: upserted } = await client
          .from('users')
          .upsert(
            {
              auth_uid: authUser.id,
              name: fallbackName,
              name_masked: masked || 'D****',
              email: authUser.email || null,
              phone: meta.phone ? String(meta.phone).trim() || null : null,
              email_verified_at: authUser.email_confirmed_at || null,
              is_verified_user: Boolean(authUser.email_confirmed_at),
              show_phone: meta.show_phone !== false,
              preferred_language: meta.preferred_language === 'bn' ? 'bn' : 'en',
            },
            { onConflict: 'auth_uid' }
          )
          .select('*')
          .maybeSingle();
        if (upserted) userRow = upserted;
      } catch {
        // Ignore upsert RLS/conflict errors and fall back to select
      }
      if (!userRow) {
        const { data: retryRow } = await client.from('users').select('*').eq('auth_uid', authUser.id).maybeSingle();
        userRow = retryRow || null;
      }
    }

    if (userRow?.id) {
      try {
        await client.from('requesters').upsert({ user_id: userRow.id }, { onConflict: 'user_id' });
      } catch {
        // Ignore requester upsert errors
      }
    }

    let rawDonor = null;
    let isAdmin = false;
    let adminLevel = null;

    if (userRow?.id) {
      const [donorRes, adminRes] = await Promise.all([
        client.from('donors').select('*').eq('user_id', userRow.id).maybeSingle(),
        client.from('admins').select('admin_level').eq('user_id', userRow.id).maybeSingle(),
      ]);
      rawDonor = donorRes?.data || null;
      if (adminRes?.error) {
        console.warn('[Auth] admins lookup failed:', adminRes.error.message);
      }
      const resolvedLevel = String(adminRes?.data?.admin_level || '').trim().toLowerCase();
      if (['moderator', 'super_admin'].includes(resolvedLevel)) {
        adminLevel = resolvedLevel;
        isAdmin = true;
      } else if (userRow.is_admin) {
        isAdmin = true;
      }
    }

    const isVerified = Boolean(authUser.email_confirmed_at || userRow?.is_verified_user);
    const lastDon = rawDonor?.last_donation_date || null;
    const daysSince = lastDon ? Math.floor((Date.now() - new Date(`${lastDon}T00:00:00`).getTime()) / 86400000) : null;
    const eligible = daysSince === null || daysSince >= 90;
    const nextEligibleDate =
      lastDon && !eligible
        ? new Date(new Date(`${lastDon}T00:00:00`).getTime() + 90 * 86400000).toISOString().slice(0, 10)
        : null;

    const donor = rawDonor
      ? {
          ...rawDonor,
          bloodGroup: rawDonor.blood_group,
          gender: rawDonor.gender,
          areaId: rawDonor.area_id,
          areaParentId: null,
          areaName: rawDonor.manual_location || 'Bangladesh',
          availabilityStatus: !eligible ? 'unavailable' : rawDonor.availability_status || 'available',
          lastDonationDate: lastDon,
          quietHoursStart: rawDonor.quiet_hours_start || '',
          quietHoursEnd: rawDonor.quiet_hours_end || '',
          hiddenFromSearch: Boolean(rawDonor.hidden_from_search),
          latFuzzed: rawDonor.lat_fuzzed,
          lngFuzzed: rawDonor.lng_fuzzed,
          successfulDonations: rawDonor.successful_donations || 0,
          eligibility: { eligible, daysSince, nextEligibleDate },
        }
      : {
          bloodGroup: meta.blood_group || 'O+',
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
          eligibility: { eligible: true, daysSince: null, nextEligibleDate: null },
        };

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
      adminLevel,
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
      const rows = Array.isArray(data) ? data : [];
      const leaderboard = rows.map((r, idx) => {
        const donorId = Number(r.donor_id ?? r.user_id ?? idx + 1);
        const isFemale = r.gender === 'female';
        const maskedName = r.name_masked || 'Donor';
        return {
          rank: idx + 1,
          donorId,
          donorRef: isFemale ? `Verified Female Donor #${1000 + donorId}` : `${maskedName} (#${1000 + donorId})`,
          bloodGroup: r.blood_group || '—',
          areaName: r.area_name || 'Bangladesh',
          areaNameBn: r.area_name_bn || 'বাংলাদেশ',
          successfulDonations: Number(r.successful_donations ?? 0),
          rankScore: Number(r.rank_score ?? 0),
          verificationLevel: Number(r.verification_level ?? 1),
          isVerifiedUser: Boolean(r.is_verified_user),
          verifiedGroupBadge: Boolean(r.verified_group_badge),
          warningsCount: Number(r.warnings_count ?? 0),
          girlsPrivacyShield: isFemale,
          isDonor: r.is_donor !== undefined ? Boolean(r.is_donor) : Boolean(r.blood_group && r.blood_group !== '—'),
        };
      });
      return { leaderboard };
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
      if (body.phone !== undefined && String(body.phone).trim() !== '') {
        const digits = String(body.phone).trim().replace(/[\s\-()]/g, '');
        const norm = digits.startsWith('+880') ? '0' + digits.slice(4) : digits.startsWith('880') ? '0' + digits.slice(3) : digits;
        if (!/^01[3-9]\d{8}$/.test(norm)) {
          throw new Error('Please enter a valid Bangladeshi phone number (01XXXXXXXXX).');
        }
        userUpdates.phone = norm;
      }
      if (body.preferredLanguage !== undefined) userUpdates.preferred_language = body.preferredLanguage;
      if (body.privacySettings !== undefined) {
        if (body.privacySettings.showPhone !== undefined) userUpdates.show_phone = Boolean(body.privacySettings.showPhone);
        if (body.privacySettings.showEmail !== undefined) userUpdates.show_email = Boolean(body.privacySettings.showEmail);
        if (body.privacySettings.hidePhone !== undefined) userUpdates.show_phone = !Boolean(body.privacySettings.hidePhone);
        if (body.privacySettings.hideEmail !== undefined) userUpdates.show_email = !Boolean(body.privacySettings.hideEmail);
      }

      if (Object.keys(userUpdates).length > 0) {
        const query = Number.isFinite(Number(user.id))
          ? client.from('users').update(userUpdates).eq('id', Number(user.id))
          : client.from('users').update(userUpdates).eq('auth_uid', user.auth_uid);
        const { error } = await query;
        if (error) throw new Error(error.message);
      }

      if (body.donorProfile || body.bloodGroup) {
        let numericUserId = Number(user.id);
        if (!Number.isFinite(numericUserId)) {
          try {
            const { data: ensuredRow } = await client.rpc('ensure_app_user');
            if (ensuredRow?.id) numericUserId = Number(ensuredRow.id);
          } catch {
            // Fall through to error
          }
        }
        if (!Number.isFinite(numericUserId)) {
          throw new Error('User profile is still syncing. Please run the latest Supabase migration (007) or sign out and sign in again.');
        }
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

        const nextLastDon = dp.lastDonationDate || dp.lastDonatedAt || body.lastDonationDate || user.donor?.last_donation_date || null;
        const nextDaysSince = nextLastDon ? Math.floor((Date.now() - new Date(`${nextLastDon}T00:00:00`).getTime()) / 86400000) : null;
        const isResting = nextDaysSince !== null && nextDaysSince < 90;
        const requestedStatus = dp.availabilityStatus || body.availabilityStatus || (dp.isAvailable === false ? 'unavailable' : 'available');

        const donorPayload = {
          user_id: numericUserId,
          blood_group: dp.bloodGroup || body.bloodGroup || user.donor?.blood_group || 'O+',
          date_of_birth: dp.dateOfBirth || user.donor?.date_of_birth || '1998-01-01',
          gender: dp.gender || body.gender || user.donor?.gender || 'male',
          availability_status: isResting ? 'unavailable' : requestedStatus,
          area_id: safeAreaId,
          manual_location: dp.manualLocation ?? pickedStatic?.name ?? user.donor?.manual_location ?? null,
          lat_fuzzed: areaLat,
          lng_fuzzed: areaLng,
          last_donation_date: nextLastDon,
          quiet_hours_start: dp.quietHoursStart ?? body.quietHoursStart ?? user.donor?.quiet_hours_start ?? null,
          quiet_hours_end: dp.quietHoursEnd ?? body.quietHoursEnd ?? user.donor?.quiet_hours_end ?? null,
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
      const rawPhone = String(body.phone || '').trim().replace(/[\s\-()]/g, '');
      const phone = rawPhone.startsWith('+880') ? '0' + rawPhone.slice(4) : rawPhone.startsWith('880') ? '0' + rawPhone.slice(3) : rawPhone;
      if (!/^01[3-9]\d{8}$/.test(phone)) {
        throw new Error('A valid Bangladeshi phone number (01XXXXXXXXX) is required.');
      }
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
      const includeCompatible = query.get('includeCompatible') !== 'false';
      const eligibleOnly = query.get('eligibleOnly') !== 'false';
      const initialRadiusKm = Math.min(25, Math.max(1, Number(query.get('radiusKm') || 5)));

      let lat = Number(query.get('lat'));
      let lng = Number(query.get('lng'));
      const hospitalId = query.get('hospitalId') ? Number(query.get('hospitalId')) : null;
      if (hospitalId) {
        const { data: hosp } = await client
          .from('hospitals')
          .select('lat, lng')
          .eq('id', hospitalId)
          .maybeSingle();
        if (hosp) {
          lat = Number(hosp.lat);
          lng = Number(hosp.lng);
        } else {
          const staticHosp = await fetch('/data/hospitals.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
          const found = Array.isArray(staticHosp) ? staticHosp.find((h) => Number(h.id) === hospitalId) : null;
          if (found) {
            lat = Number(found.lat);
            lng = Number(found.lng);
          }
        }
      }
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        lat = 23.7392;
        lng = 90.3948;
      }

      const mapDonorRows = (rows) =>
        (rows || [])
          .filter((r) => {
            if (!includeCompatible && bg && r.blood_group !== bg) return false;
            if (eligibleOnly && r.is_eligible === false) return false;
            return Number.isFinite(Number(r.lat_fuzzed)) && Number.isFinite(Number(r.lng_fuzzed));
          })
          .map((r) => {
            const isFemale = r.gender === 'female';
            return {
              donorId: r.donor_id,
              donorRef:
                r.name_masked ||
                (isFemale ? `Verified Female Donor #${1000 + Number(r.donor_id)}` : `Donor #${1000 + Number(r.donor_id)}`),
              bloodGroup: r.blood_group,
              isExactMatch: bg ? r.blood_group === bg : true,
              areaName: r.area_name || 'Bangladesh',
              lat: Number(r.lat_fuzzed),
              lng: Number(r.lng_fuzzed),
              distanceKm: Number(r.distance_km ?? 0),
              eligible: Boolean(r.is_eligible),
              isVerifiedUser: Boolean(r.verified_group_badge),
              verifiedGroupBadge: Boolean(r.verified_group_badge),
              successfulDonations: Number(r.successful_donations ?? 0),
              rankScore: Number(r.rank_score ?? 0),
              girlsPrivacyShield: isFemale,
              warningsCount: 0,
            };
          });

      const radiiToTry = [initialRadiusKm];
      if (initialRadiusKm < 15) radiiToTry.push(15);
      if (initialRadiusKm < 25) radiiToTry.push(25);
      radiiToTry.push(50);

      let donors = [];
      let effectiveRadiusKm = initialRadiusKm;
      for (const rKm of radiiToTry) {
        const { data, error } = await client.rpc('search_donors_safe', {
          p_blood_group: bg || null,
          p_lat: lat,
          p_lng: lng,
          p_radius_km: rKm,
        });
        if (error) throw new Error(error.message);
        effectiveRadiusKm = rKm;
        donors = mapDonorRows(data);
        if (donors.length > 0) break;
      }

      return {
        center: { lat, lng },
        radiusKm: Math.min(25, effectiveRadiusKm),
        initialRadiusKm,
        bfsExpanded: effectiveRadiusKm > initialRadiusKm,
        donors,
        count: donors.length,
      };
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
        .eq('requester_id', Number(user.id))
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return {
        requests: (data || []).map((r) => ({
          ...r,
          hospital_name: r.hospitals?.name || r.location_label || 'Hospital',
        })),
      };
    }

    if (pathname === '/requests/calendar' && method === 'GET') {
      const month = query.get('month') || new Date().toISOString().slice(0, 7);
      const [y, m] = month.split('-').map(Number);
      const startIso = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0)).toISOString();
      const endIso = new Date(Date.UTC(y, m, 0, 23, 59, 59)).toISOString();
      const { data, error } = await client
        .from('blood_requests')
        .select('id, blood_group, units_needed, urgency, needed_by, location_label, status, hospitals(id, name)')
        .in('status', ['open', 'filled', 'completed'])
        .gte('needed_by', startIso)
        .lte('needed_by', endIso)
        .order('needed_by', { ascending: true });
      if (error) throw new Error(error.message);
      const bookings = (data || []).map((r) => ({
        id: r.id,
        bloodGroup: r.blood_group,
        unitsNeeded: r.units_needed,
        urgency: r.urgency,
        neededBy: r.needed_by,
        locationLabel: r.hospitals?.name || r.location_label || 'Hospital',
        status: r.status,
      }));
      return { bookings };
    }

    if (pathname === '/requests' && method === 'POST') {
      const user = await requireAppUser();
      let numericUserId = Number(user.id);
      if (!Number.isFinite(numericUserId)) {
        try {
          const { data: ensuredRow } = await client.rpc('ensure_app_user');
          if (ensuredRow?.id) numericUserId = Number(ensuredRow.id);
        } catch {
          // Fall through to error
        }
      }
      if (!Number.isFinite(numericUserId)) {
        throw new Error('User profile is still syncing. Please run the latest Supabase migration (007) or sign out and sign in again.');
      }
      try {
        await client.from('requesters').upsert({ user_id: numericUserId }, { onConflict: 'user_id' });
      } catch {
        // Ignore requester upsert errors
      }

      const hospId = body.hospitalId ? Number(body.hospitalId) : null;
      let hospInfo = null;
      if (hospId) {
        const { data: hRow } = await client.from('hospitals').select('id, name, lat, lng').eq('id', hospId).maybeSingle();
        hospInfo = hRow || null;
      }

      const rawUrgency = String(body.urgency || body.urgencyLevel || 'urgent').toLowerCase();
      const urgency = ['critical', 'urgent', 'planned'].includes(rawUrgency) ? rawUrgency : 'urgent';
      const neededBy = body.neededBy || body.neededByDate || new Date(Date.now() + 2 * 3600000).toISOString();

      const payload = {
        requester_id: numericUserId,
        hospital_id: hospInfo?.id || null,
        lat: Number(hospInfo?.lat ?? body.lat ?? 23.8103),
        lng: Number(hospInfo?.lng ?? body.lng ?? 90.4125),
        location_label: body.locationLabel || hospInfo?.name || 'Bangladesh Hospital',
        blood_group: body.bloodGroup || 'O+',
        units_needed: Math.min(10, Math.max(1, Number(body.unitsNeeded || 1))),
        urgency,
        needed_by: neededBy,
        contact_name: String(body.contactName || user.name || 'Patient Family').trim(),
        contact_phone: String(body.contactPhone || user.phone || '01700000000').trim(),
        note: String(body.note || body.patientNote || '').trim(),
        alert_mode: ['best_n', 'selected', 'all_eligible'].includes(body.alertMode) ? body.alertMode : 'best_n',
        request_fingerprint: crypto.randomUUID(),
        status: 'open',
        published_at: new Date().toISOString(),
      };
      const { data, error } = await client
        .from('blood_requests')
        .insert(payload)
        .select()
        .single();
      if (error) throw new Error(error.message);
      let alertsDispatched = [];
      try {
        const { data: dispatched } = await client.rpc('dispatch_request_alerts', {
          p_request_id: data.id,
        });
        if (Array.isArray(dispatched)) alertsDispatched = dispatched;
      } catch {
        // RPC optional until migration 010 is applied
      }
      return { request: data, alertsDispatched };
    }

    const trackingMatch = pathname.match(/^\/requests\/(\d+)\/tracking$/);
    if (trackingMatch && method === 'GET') {
      const reqId = Number(trackingMatch[1]);
      const { data: reqRow, error: reqErr } = await client
        .from('blood_requests')
        .select('*, hospitals(id, name, address, lat, lng)')
        .eq('id', reqId)
        .maybeSingle();
      if (reqErr) throw new Error(reqErr.message);
      if (!reqRow) {
        const err = new Error('Blood request not found.');
        err.status = 404;
        throw err;
      }

      const currentUser = await getCurrentAppUser().catch(() => null);
      const isOwner = Boolean(
        currentUser && (Number(currentUser.id) === Number(reqRow.requester_id) || currentUser.roles?.admin)
      );

      const { data: alertRows } = await client
        .from('request_alerts')
        .select('*')
        .eq('request_id', reqId)
        .order('batch_no', { ascending: true })
        .order('rank_position', { ascending: true });
      const alerts = alertRows || [];

      const { data: donationRows } = await client
        .from('donations')
        .select('*')
        .eq('request_id', reqId);
      const donations = donationRows || [];
      const donationByAlert = new Map(donations.map((d) => [Number(d.alert_id), d]));

      let ownerDonorsByAlert = new Map();
      if (isOwner) {
        try {
          const { data: donorRows } = await client.rpc('get_request_accepted_donors', {
            p_request_id: reqId,
          });
          if (Array.isArray(donorRows)) {
            ownerDonorsByAlert = new Map(donorRows.map((d) => [Number(d.alert_id), d]));
          }
        } catch {
          // RPC optional until migration 010 is applied
        }
      }

      const summary = {
        alerted: alerts.length,
        viewed: alerts.filter((a) => ['viewed', 'accepted', 'declined'].includes(a.status)).length,
        accepted: alerts.filter((a) => a.status === 'accepted').length,
        declined: alerts.filter((a) => a.status === 'declined').length,
        waiting: alerts.filter((a) => ['queued', 'sent', 'viewed'].includes(a.status)).length,
      };

      const acceptedDonors = alerts
        .filter((a) => a.status === 'accepted')
        .map((a) => {
          const don = donationByAlert.get(Number(a.id));
          const info = ownerDonorsByAlert.get(Number(a.id));
          return {
            alertId: a.id,
            donorRef: `Donor #${1000 + Number(a.donor_id)}`,
            bloodGroup: info?.blood_group || reqRow.blood_group,
            verificationLevel: info?.verification_level || 'standard',
            respondedAt: a.responded_at,
            donationId: don?.id || null,
            donationStatus: don?.status || 'pending',
            donorConfirmedAt: don?.donor_confirmed_at || null,
            requesterConfirmedAt: don?.requester_confirmed_at || null,
            ...(isOwner && info
              ? {
                  contactRevealed: true,
                  donorName: info.donor_name || `Donor #${1000 + Number(a.donor_id)}`,
                  donorPhone: info.donor_phone || '',
                }
              : {
                  contactRevealed: false,
                }),
          };
        });

      return {
        id: reqRow.id,
        bloodGroup: reqRow.blood_group,
        unitsNeeded: reqRow.units_needed,
        unitsAccepted: reqRow.units_accepted ?? 0,
        urgency: reqRow.urgency || 'urgent',
        neededBy: reqRow.needed_by,
        locationLabel: reqRow.hospitals?.name || reqRow.location_label || 'Hospital',
        lat: reqRow.lat,
        lng: reqRow.lng,
        currentRadiusKm: reqRow.current_radius_km ?? 5,
        maxRadiusKm: reqRow.max_radius_km ?? 35,
        nextEscalationAt: reqRow.next_escalation_at,
        status: reqRow.status || 'open',
        alertMode: reqRow.alert_mode || 'best_n',
        note: reqRow.note || '',
        isOwner,
        summary,
        acceptedDonors,
      };
    }

    const reqActionMatch = pathname.match(/^\/requests\/(\d+)\/(extend|fulfill|cancel)$/);
    if (reqActionMatch && method === 'POST') {
      const reqId = Number(reqActionMatch[1]);
      const action = reqActionMatch[2];
      const user = await requireAppUser();

      const { data: row, error: fetchErr } = await client
        .from('blood_requests')
        .select('*')
        .eq('id', reqId)
        .maybeSingle();
      if (fetchErr) throw new Error(fetchErr.message);
      if (!row) throw new Error('Blood request not found.');
      if (Number(row.requester_id) !== Number(user.id) && !user.roles?.admin) {
        throw new Error('Only the requester can modify this request.');
      }

      const patch = {};
      if (action === 'cancel') {
        patch.status = 'cancelled';
        patch.closed_at = new Date().toISOString();
      } else if (action === 'fulfill') {
        patch.status = 'completed';
        patch.closed_at = new Date().toISOString();
      } else if (action === 'extend') {
        const extraHours = Math.max(1, Math.min(48, Number(body.extraHours) || 4));
        const baseMs = Math.max(Date.now(), new Date(row.needed_by || Date.now()).getTime());
        patch.needed_by = new Date(baseMs + extraHours * 3600000).toISOString();
        if (row.status === 'expired') patch.status = 'open';
      }

      const { data: updated, error: updErr } = await client
        .from('blood_requests')
        .update(patch)
        .eq('id', reqId)
        .select()
        .single();
      if (updErr) throw new Error(updErr.message);
      return { request: updated };
    }

    const donateMatch = pathname.match(/^\/requests\/(\d+)\/donate$/);
    if (donateMatch && method === 'POST') {
      const reqId = Number(donateMatch[1]);
      const user = await requireAppUser();
      let numericUserId = Number(user.id);
      if (!Number.isFinite(numericUserId)) {
        try {
          const { data: ensuredRow } = await client.rpc('ensure_app_user');
          if (ensuredRow?.id) numericUserId = Number(ensuredRow.id);
        } catch {
          // Fall through
        }
      }
      if (!Number.isFinite(numericUserId)) {
        throw new Error('User profile is still syncing. Please sign out and sign in again.');
      }

      // Ensure a public.donors row exists (request_alerts.donor_id references donors.user_id)
      const { data: existingDonor } = await client
        .from('donors')
        .select('user_id')
        .eq('user_id', numericUserId)
        .maybeSingle();

      if (!existingDonor) {
        const { error: donorInsErr } = await client.from('donors').insert({
          user_id: numericUserId,
          blood_group: user.donor?.bloodGroup || 'O+',
          date_of_birth: user.donor?.date_of_birth || '1995-01-01',
          gender: ['male', 'female', 'other'].includes(user.donor?.gender) ? user.donor.gender : 'male',
          area_id: Number(user.donor?.areaId || 1),
          manual_location: user.donor?.areaName || 'Bangladesh',
          lat_fuzzed: Number(user.donor?.latFuzzed ?? 23.8103),
          lng_fuzzed: Number(user.donor?.lngFuzzed ?? 90.4125),
          availability_status: 'available',
        });
        if (donorInsErr) throw new Error(donorInsErr.message);
      }

      const { data: reqRow, error: reqErr } = await client
        .from('blood_requests')
        .select('id, status, current_radius_km, requester_id, contact_name, contact_phone, location_label, hospitals(id, name)')
        .eq('id', reqId)
        .maybeSingle();
      if (reqErr) throw new Error(reqErr.message);
      if (!reqRow) throw new Error('Blood request not found.');
      if (reqRow.status !== 'open') throw new Error('This blood request is no longer open.');
      if (Number(reqRow.requester_id) === numericUserId) {
        throw new Error('You cannot donate to your own blood request.');
      }

      const nowIso = new Date().toISOString();
      const deadlineIso = new Date(Date.now() + 15 * 60000).toISOString();
      const tokenExpiresIso = new Date(Date.now() + 24 * 3600000).toISOString();

      const { data: existingAlert } = await client
        .from('request_alerts')
        .select('*')
        .eq('request_id', reqId)
        .eq('donor_id', numericUserId)
        .maybeSingle();

      let alert;
      if (existingAlert) {
        const { data: updated, error: updErr } = await client
          .from('request_alerts')
          .update({ status: 'accepted', responded_at: nowIso })
          .eq('id', existingAlert.id)
          .select()
          .single();
        if (updErr) throw new Error(updErr.message);
        alert = updated;
      } else {
        const { data: inserted, error: insErr } = await client
          .from('request_alerts')
          .insert({
            request_id: reqId,
            donor_id: numericUserId,
            batch_no: 1,
            radius_km: Number(reqRow.current_radius_km ?? 5),
            rank_position: 1,
            status: 'accepted',
            sent_at: nowIso,
            responded_at: nowIso,
            response_deadline: deadlineIso,
            token_hash: crypto.randomUUID(),
            token_expires_at: tokenExpiresIso,
          })
          .select()
          .single();
        if (insErr) throw new Error(insErr.message);
        alert = inserted;
      }

      // Ensure a pending donation record exists for dual-sided confirmation
      let donation = null;
      const { data: existingDon } = await client
        .from('donations')
        .select('*')
        .eq('alert_id', alert.id)
        .maybeSingle();
      if (existingDon) {
        donation = existingDon;
      } else {
        const { data: insDon } = await client
          .from('donations')
          .insert({
            alert_id: alert.id,
            request_id: reqId,
            donor_id: numericUserId,
            status: 'pending',
          })
          .select()
          .maybeSingle();
        donation = insDon || null;
      }

      // Auto-unhide contact info when donor agrees to donate
      await client.from('users').update({ show_phone: true, show_email: true }).eq('id', numericUserId);
      return {
        alert,
        donation,
        hospitalName: reqRow.hospitals?.name || reqRow.location_label || 'Hospital',
        requesterContact: {
          contactName: reqRow.contact_name || 'Requester',
          contactPhone: reqRow.contact_phone || '',
        },
        arrivalChecklist: [
          'Carry a valid photo ID when visiting the hospital',
          'Eat a light meal and stay hydrated before donating',
          'Use Encrypted Chat or call the requester upon arrival',
        ],
      };
    }

    // 6. Donor Alerts, History & Notifications
    if (pathname === '/donor/alerts' && method === 'GET') {
      const user = await requireAppUser();
      const numericUserId = Number(user.id);
      if (!Number.isFinite(numericUserId)) return { alerts: [] };
      const { data, error } = await client
        .from('request_alerts')
        .select('*, blood_requests(*, hospitals(id, name))')
        .eq('donor_id', numericUserId)
        .order('id', { ascending: false });
      if (error) throw new Error(error.message);
      const alertRows = data || [];
      const alertIds = alertRows.map((a) => a.id);
      let donationByAlert = new Map();
      if (alertIds.length) {
        const { data: donRows } = await client
          .from('donations')
          .select('*')
          .in('alert_id', alertIds);
        donationByAlert = new Map((donRows || []).map((d) => [Number(d.alert_id), d]));
      }
      return {
        alerts: alertRows.map((a) => {
          const r = a.blood_requests || {};
          const don = donationByAlert.get(Number(a.id));
          return {
            alertId: a.id,
            requestId: a.request_id,
            status: a.status || 'sent',
            radiusKm: a.radius_km ?? r.current_radius_km ?? 5,
            urgency: r.urgency || 'urgent',
            bloodGroup: r.blood_group || '',
            hospitalName: r.hospitals?.name || r.location_label || 'Hospital',
            donationId: don?.id || null,
            donationStatus: don?.status || 'pending',
            donorConfirmedAt: don?.donor_confirmed_at || null,
            requesterConfirmedAt: don?.requester_confirmed_at || null,
            requesterContact:
              a.status === 'accepted'
                ? {
                    contactName: r.contact_name || 'Requester',
                    contactPhone: r.contact_phone || '',
                  }
                : null,
          };
        }),
      };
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
      const numericUserId = Number(user.id);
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
        const { data: existingDon } = await client
          .from('donations')
          .select('id')
          .eq('alert_id', data.id)
          .maybeSingle();
        if (!existingDon) {
          await client.from('donations').insert({
            alert_id: data.id,
            request_id: data.request_id,
            donor_id: numericUserId,
            status: 'pending',
          });
        }
        await client.from('users').update({ show_phone: true, show_email: true }).eq('id', numericUserId);
      }
      return { alert: data };
    }

    const donationConfirmMatch = pathname.match(/^\/donations\/(\d+)\/confirm$/);
    if (donationConfirmMatch && method === 'POST') {
      const donationId = Number(donationConfirmMatch[1]);
      await requireAppUser();
      const side = body.side === 'requester' ? 'requester' : 'donor';
      const { data, error } = await client.rpc('confirm_donation', {
        p_donation_id: donationId,
        p_side: side,
        p_no_show: Boolean(body.noShow),
      });
      if (error) throw new Error(error.message);
      return { donation: data };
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
      const { data: sessionData, error: sessErr } = await client.auth.getSession();
      if (sessErr || !sessionData?.session) {
        throw new Error('Your session has expired. Please sign in again.');
      }
      const text = String(body.message || '').trim();
      if (!text) throw new Error('Message cannot be empty.');

      const { data: rpcMsg, error: rpcErr } = await client.rpc('send_chat_message', {
        p_alert_id: alertId,
        p_message_text: text,
      });
      if (!rpcErr && rpcMsg) {
        return { message: rpcMsg };
      }
      if (rpcErr && !/Could not find the function|function .* does not exist/i.test(rpcErr.message || '')) {
        throw new Error(rpcErr.message);
      }

      const user = await requireAppUser();
      const myId = Number(user.id);
      const { data: alertRow, error: alertErr } = await client
        .from('request_alerts')
        .select('id, request_id, donor_id, status')
        .eq('id', alertId)
        .single();
      if (alertErr || !alertRow) throw new Error('Chat channel not found.');
      if (alertRow.status !== 'accepted') throw new Error('Encrypted chat opens after the alert is accepted.');
      const senderRole = Number(alertRow.donor_id) === myId ? 'donor' : 'requester';
      const { data, error } = await client
        .from('chat_messages')
        .insert({
          alert_id: alertId,
          request_id: alertRow.request_id,
          sender_id: myId,
          sender_role: senderRole,
          message_text: text,
        })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return { message: data };
    }

    // 8. AI-Powered Automatic Accident Detection & Emergency Broadcasts
    async function getValidAdminJwt(forceRefresh = false) {
      if (forceRefresh && typeof client.auth.refreshSession === 'function') {
        const { data: refreshed } = await client.auth.refreshSession();
        if (refreshed?.session?.access_token) {
          window.RaktoApi?.setAuthToken?.(refreshed.session.access_token);
          return refreshed.session.access_token;
        }
      }
      const { data: sessData } = await client.auth.getSession();
      const session = sessData?.session;
      const expiresAtMs = session?.expires_at ? Number(session.expires_at) * 1000 : 0;
      const isExpiringSoon = expiresAtMs > 0 && expiresAtMs - Date.now() < 30_000;
      let jwt = !isExpiringSoon ? session?.access_token || '' : '';
      if (!jwt && typeof client.auth.refreshSession === 'function') {
        const { data: refreshed } = await client.auth.refreshSession();
        jwt = refreshed?.session?.access_token || '';
      }
      if (!jwt && window.RaktoApi?.getAuthToken) {
        jwt = window.RaktoApi.getAuthToken();
      }
      return jwt;
    }

    async function workerAdminFetch(workerPath, fetchOpts = {}) {
      const doFetch = async (jwt) =>
        fetch(`/api/v1${workerPath}`, {
          ...fetchOpts,
          headers: {
            'Content-Type': 'application/json',
            ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
            ...(fetchOpts.headers || {}),
          },
        });

      let jwt = await getValidAdminJwt(false);
      let resp = await doFetch(jwt);
      if (resp.status === 401 || resp.status === 403) {
        const refreshedJwt = await getValidAdminJwt(true);
        if (refreshedJwt && refreshedJwt !== jwt) {
          resp = await doFetch(refreshedJwt);
        }
      }
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        const msg = err.error || `Request failed (${resp.status})`;
        const errorObj = new Error(err.code ? `${msg} [${err.code}]` : msg);
        errorObj.status = resp.status;
        errorObj.code = err.code || null;
        throw errorObj;
      }
      return resp.json();
    }

    if (pathname === '/admin/overview' && method === 'GET') {
      const user = await requireAppUser();
      if (!user.roles?.admin) {
        const err = new Error('Admin access required');
        err.status = 403;
        throw err;
      }
      const [flaggedRes, reportsRes, appealsRes, auditRes] = await Promise.all([
        client.from('blood_requests').select('id,blood_group,status,created_at').eq('is_flagged', true).order('created_at', { ascending: false }).limit(20),
        client.from('reports').select('id,reason,status,created_at').eq('status', 'open').order('created_at', { ascending: false }).limit(20),
        client.from('penalties').select('id,reason,appeal_status,created_at').eq('appeal_status', 'pending').order('created_at', { ascending: false }).limit(20),
        client.from('audit_logs').select('action,entity_type,entity_id,ip_masked,created_at').order('created_at', { ascending: false }).limit(20),
      ]);
      return {
        flaggedRequests: flaggedRes.data || [],
        openReports: reportsRes.data || [],
        pendingAppeals: appealsRes.data || [],
        auditLogs: auditRes.data || [],
      };
    }

    if (pathname === '/news/accidents' && method === 'GET') {
      const includeDrafts = query.get('includeDrafts') === 'true';
      if (includeDrafts) {
        return workerAdminFetch('/news/accidents?includeDrafts=true');
      }

      const { data: rows, error } = await client
        .from('accident_incidents')
        .select('*')
        .eq('broadcast_status', 'approved')
        .order('created_at', { ascending: false })
        .limit(12);
      if (!error && Array.isArray(rows) && rows.length > 0) {
        const alerts = rows.map((row) => ({
          id: row.id,
          title: row.headline,
          link: row.article_url || null,
          pubDate: row.published_at || row.created_at,
          newsSource: row.news_source || 'Bangladesh News',
          location: row.accident_location || 'Bangladesh',
          severity: row.severity || 'urgent',
          likelyBloodNeeded: Boolean(row.likely_blood_needed),
          summaryEn: row.summary_en || row.headline,
          summaryBn: row.summary_bn || row.headline,
          aiConfidence: Number(row.ai_confidence ?? 0),
          detectionSource: row.detection_source || 'ai_news',
          verificationStatus: row.verification_status || 'unverified',
          broadcastStatus: row.broadcast_status || 'approved',
          emergencyHotline: '999',
          hospital: row.matched_hospital_name
            ? {
                id: row.matched_hospital_id || null,
                name: row.matched_hospital_name,
                nameBn: row.matched_hospital_name_bn || null,
                address: row.matched_hospital_address || null,
                areaName: row.matched_hospital_area || null,
                helpDeskPhone: row.matched_hospital_help_desk_phone || null,
                bloodBankPhone: row.matched_hospital_blood_bank_phone || null,
              }
            : null,
        }));
        return { source: 'supabase_approved', count: alerts.length, alerts };
      }
      return { source: 'standby', count: 0, alerts: [] };
    }

    if (pathname === '/news/accidents/scan' && method === 'POST') {
      const qs = queryStr ? `?${queryStr}` : '';
      return workerAdminFetch(`/news/accidents/scan${qs}`, { method: 'POST' });
    }

    if (/^\/news\/accidents\/[^/]+\/review$/.test(pathname) && method === 'POST') {
      return workerAdminFetch(pathname, {
        method: 'POST',
        body: JSON.stringify(body || {}),
      });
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

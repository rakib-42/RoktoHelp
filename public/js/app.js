(() => {
  const BLOOD_GROUPS = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];
  const COMPAT_MAP = {
    'O-': ['O-'],
    'O+': ['O+', 'O-'],
    'A-': ['A-', 'O-'],
    'A+': ['A+', 'A-', 'O+', 'O-'],
    'B-': ['B-', 'O-'],
    'B+': ['B+', 'B-', 'O+', 'O-'],
    'AB-': ['AB-', 'A-', 'B-', 'O-'],
    'AB+': ['AB+', 'AB-', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-'],
  };

  function toLocalDateStr(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function toLocalMonthStr(d = new Date()) {
    return toLocalDateStr(d).slice(0, 7);
  }

  function toLocalTimeStr(d = new Date()) {
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  const state = {
    lang: 'en',
    user: null,
    isGuest: false,
    hospitals: [],
    areas: [],
    termsDoc: null,
    verifiedCenter: null,
    searchCenter: { lat: 23.7392, lng: 90.3948 },
    termsVersion: '2026.2',
    activeChatAlertId: null,
    eventSource: null,
    calendarMonth: toLocalMonthStr(),
    calendarSelectedDate: toLocalDateStr(),
    calendarRequests: [],
    openRequests: [],
    avatarColor: null,
  };

  const AVATAR_PALETTE = [
    '#e11d48',
    '#059669',
    '#2563eb',
    '#7c3aed',
    '#d97706',
    '#0891b2',
    '#db2777',
    '#4f46e5',
    '#0d9488',
    '#ea580c',
  ];

  function getUserInitial(user) {
    const raw = (user?.name || user?.nameMasked || 'U').trim();
    const firstWord = raw.split(/\s+/)[0] || raw;
    return firstWord.charAt(0).toUpperCase() || 'U';
  }

  function getUserAvatarColor(user) {
    if (!user) return AVATAR_PALETTE[0];
    if (state.avatarColor && state.avatarColorUserId === user.id) {
      return state.avatarColor;
    }
    const randomColor = AVATAR_PALETTE[Math.floor(Math.random() * AVATAR_PALETTE.length)];
    state.avatarColor = randomColor;
    state.avatarColorUserId = user.id;
    return randomColor;
  }

  const ICONS = {
    check: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    shield: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/><path d="m9 12 2 2 4-4"/></svg>',
    warn: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
    phone: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
    mail: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>',
    award: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="6"/><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/></svg>',
    moon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
    sun: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>',
  };

  function normalizeBangladeshPhone(raw) {
    const digits = String(raw || '').trim().replace(/[\s\-()]/g, '');
    let normalized = digits;
    if (normalized.startsWith('+880')) normalized = '0' + normalized.slice(4);
    else if (normalized.startsWith('880')) normalized = '0' + normalized.slice(3);
    if (!/^01[3-9]\d{8}$/.test(normalized)) return null;
    return normalized;
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast-item toast-${type}`;
    el.textContent = String(message || '');
    container.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 260);
    }, 3800);
  }

  function applyLanguage(lang) {
    state.lang = lang;
    const dict = window.ROKTOHELP_I18N[lang] || window.ROKTOHELP_I18N.en;
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (dict[key]) el.textContent = dict[key];
    });
    renderTermsContent();
    if (typeof updateAuthUi === 'function') updateAuthUi();
  }

  function renderTermsContent() {
    const t = state.termsDoc;
    if (!t) return;
    const isBn = state.lang === 'bn';
    const disclaimer = isBn ? t.medicalDisclaimer : (t.medicalDisclaimerEn || t.medicalDisclaimer);
    const termsList = isBn ? t.termsAndConditions : (t.termsAndConditionsEn || t.termsAndConditions);
    const privacyList = isBn ? t.privacyCommitments : (t.privacyCommitmentsEn || t.privacyCommitments);
    const liability = isBn ? t.liabilityLimitation : (t.liabilityLimitationEn || t.liabilityLimitation);

    const gateDisc = document.getElementById('gate-disclaimer-text');
    if (gateDisc) gateDisc.textContent = disclaimer;

    const html = `
      <p><strong>${isBn ? 'চিকিৎসা সতর্কবার্তা:' : 'Medical Disclaimer:'}</strong> ${esc(disclaimer)}</p>
      <ul>${(termsList || []).map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
      <p><strong>${isBn ? 'গোপনীয়তা প্রতিশ্রুতি:' : 'Privacy Commitments:'}</strong></p>
      <ul>${(privacyList || []).map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
      <p><strong>${esc(liability)}</strong></p>
    `;

    const gateTermsEl = document.getElementById('gate-terms-list');
    if (gateTermsEl) gateTermsEl.innerHTML = html;
    const modalBody = document.getElementById('terms-modal-body');
    if (modalBody) modalBody.innerHTML = html;
  }

  function switchView(viewName, opts = {}) {
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    const target = document.getElementById(`view-${viewName}`);
    if (target) target.classList.add('active');

    document.querySelectorAll('[data-nav]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-nav') === viewName);
    });

    if (viewName === 'search') window.RaktoMap.invalidate();
    if (viewName === 'request') {
      loadTrackingList(opts.requestId || null);
      loadBookingCalendar();
    }
    if (viewName === 'leaderboard') loadLeaderboard();
    if (viewName === 'donate-blood') loadDonateBloodView();
    if (viewName === 'donor') loadDonorHub();
    if (viewName === 'stats') loadStatsView();
    if (viewName === 'admin') loadAdminView();
  }

  async function initGate() {
    const overlay = document.getElementById('access-gate-overlay');
    const terms = await window.RaktoApi.request('/access/terms').catch(() => null);
    if (terms) {
      state.termsDoc = terms;
      state.termsVersion = terms.version;
      renderTermsContent();
    }

    if (window.RaktoApi.getAccessToken()) {
      const status = await window.RaktoApi.request('/access/status').catch(() => ({ verified: false }));
      if (status.verified) {
        state.isGuest = Boolean(status.verification.isGuest);
        state.verifiedCenter = {
          lat: status.verification.latFuzzed,
          lng: status.verification.lngFuzzed,
          areaLabel: status.verification.areaLabel,
        };
        state.searchCenter = { lat: status.verification.latFuzzed, lng: status.verification.lngFuzzed };
        overlay.classList.add('hidden');
        showVerifiedPill(status.verification.areaLabel, state.isGuest);
        await bootstrapApp();
        return;
      }
      window.RaktoApi.setAccessToken('');
    }
    overlay.classList.remove('hidden');
  }

  function showVerifiedPill(areaLabel, isGuest = false) {
    const pill = document.getElementById('verified-location-pill');
    const clean = String(areaLabel || '').trim();
    const isPlaceholder = !clean || /^(verified area|verified|active)$/i.test(clean);
    pill.textContent = isGuest
      ? 'Guest Mode (No Location)'
      : isPlaceholder
        ? '✓ GPS Verified'
        : `✓ GPS: ${clean}`;
    pill.classList.remove('hidden');
  }

  async function handleGuestEnter() {
    const statusEl = document.getElementById('gate-status');
    const btn = document.getElementById('gate-guest-btn');
    btn.disabled = true;
    statusEl.textContent = 'Entering Guest Mode...';
    statusEl.style.color = 'var(--emerald-bright)';
    try {
      const data = await window.RaktoApi.request('/access/guest', {
        method: 'POST',
        body: JSON.stringify({
          acceptedTerms: true,
          termsVersion: state.termsVersion,
        }),
      });
      window.RaktoApi.setAccessToken(data.accessToken);
      const center = data?.fuzzedCenter || { lat: 23.8103, lng: 90.4125 };
      state.isGuest = true;
      state.verifiedCenter = {
        lat: center.lat,
        lng: center.lng,
        areaLabel: 'Guest Mode',
      };
      state.searchCenter = { lat: center.lat, lng: center.lng };
      document.getElementById('access-gate-overlay').classList.add('hidden');
      showVerifiedPill('Guest Mode', true);
      await bootstrapApp();
    } catch (err) {
      statusEl.textContent = err.message;
      statusEl.style.color = 'var(--crimson)';
    } finally {
      btn.disabled = false;
    }
  }

  async function handleGateVerify() {
    const checkbox = document.getElementById('gate-terms-checkbox');
    const statusEl = document.getElementById('gate-status');
    const btn = document.getElementById('gate-verify-btn');

    if (!checkbox.checked) {
      statusEl.textContent = 'Please check the Terms & Conditions and Medical Disclaimer box first.';
      statusEl.style.color = 'var(--crimson)';
      return;
    }

    if (!navigator.geolocation) {
      statusEl.textContent = 'Geolocation is not supported by your browser.';
      statusEl.style.color = 'var(--crimson)';
      return;
    }

    btn.disabled = true;
    statusEl.textContent = 'Requesting current GPS location for verification...';
    statusEl.style.color = 'var(--amber)';

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const data = await window.RaktoApi.request('/access/verify-location', {
            method: 'POST',
            body: JSON.stringify({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              acceptedTerms: true,
              termsVersion: state.termsVersion,
            }),
          });
          window.RaktoApi.setAccessToken(data.accessToken);
          const center = data?.fuzzedCenter || { lat: pos.coords.latitude, lng: pos.coords.longitude };
          state.verifiedCenter = {
            lat: center.lat,
            lng: center.lng,
            areaLabel: data.verifiedArea?.name || 'Verified',
          };
          state.searchCenter = { lat: center.lat, lng: center.lng };
          document.getElementById('access-gate-overlay').classList.add('hidden');
          showVerifiedPill(state.verifiedCenter.areaLabel);
          await bootstrapApp();
        } catch (err) {
          statusEl.textContent = err.message;
          statusEl.style.color = 'var(--crimson)';
        } finally {
          btn.disabled = false;
        }
      },
      (geoErr) => {
        btn.disabled = false;
        statusEl.textContent = `GPS permission failed (${geoErr.message}). You can allow location or select your Zila below to enter.`;
        statusEl.style.color = 'var(--crimson)';
        document.getElementById('gate-fallback-box')?.classList.remove('hidden');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function bootstrapApp() {
    renderCompatibilityGuide('O-');

    window.RaktoMap.init('roktohelp-map', {
      onHospitalPick: (hosp) => {
        document.getElementById('search-hospital').value = String(hosp.id);
        document.getElementById('search-hospital-text').value = hosp.name;
        state.searchCenter = { lat: hosp.lat, lng: hosp.lng };
        runDonorSearch();
      },
      onPinDrop: (lat, lng) => {
        document.getElementById('search-hospital').value = '';
        document.getElementById('search-hospital-text').value = '';
        state.searchCenter = { lat, lng };
        runDonorSearch();
      },
    });

    const [hospRes, areaRes, statsRes] = await Promise.allSettled([
      window.RaktoApi.request('/hospitals'),
      window.RaktoApi.request('/areas'),
      window.RaktoApi.request('/stats'),
    ]);

    let hospitals = hospRes.status === 'fulfilled' ? hospRes.value?.hospitals || [] : [];
    if (hospitals.length < 100) {
      const fallback = await fetch('/data/hospitals.json').then((r) => r.json()).catch(() => []);
      const staticHosp = Array.isArray(fallback) ? fallback : fallback.hospitals || [];
      if (staticHosp.length > hospitals.length) hospitals = staticHosp;
    }
    state.hospitals = hospitals;

    let areas = areaRes.status === 'fulfilled' ? areaRes.value?.areas || [] : [];
    if (!areas.some((a) => a.level === 'division')) {
      const fallbackAreas = await fetch('/data/areas.json').then((r) => r.json()).catch(() => []);
      const staticAreas = Array.isArray(fallbackAreas) ? fallbackAreas : fallbackAreas.areas || [];
      if (staticAreas.length) areas = staticAreas;
    }
    state.areas = areas;
    populateReferenceSelects();
    const initialRadius = Math.min(25, Math.max(1, Number(document.getElementById('search-radius')?.value || 5)));
    window.RaktoMap.renderHospitals(state.hospitals, state.searchCenter, initialRadius);

    const stats = statsRes.status === 'fulfilled' && statsRes.value ? statsRes.value : {};
    document.getElementById('stat-donors').textContent = stats.activeDonors ?? stats.totalDonors ?? 0;
    document.getElementById('stat-hospitals').textContent = Math.max(
      Number(stats.verifiedHospitals || 0),
      state.hospitals.length || 0
    );
    document.getElementById('stat-accept-time').textContent = `${stats.avgTimeToAcceptMinutes ?? 8}m`;

    await refreshCurrentUser().catch(() => null);
    await Promise.allSettled([loadTicker(), runDonorSearch()]);
    connectRealtimeStream();
    checkHashRoute();
  }

  let realtimeNotifTimer = null;
  function showRealtimeNotifBar(message, { urgent = false, actionLabel = 'View', onAction = null } = {}) {
    const bar = document.getElementById('realtime-notif-bar');
    const textEl = document.getElementById('realtime-notif-text');
    const actionBtn = document.getElementById('realtime-notif-action-btn');
    if (!bar || !textEl) return;

    textEl.textContent = message;
    bar.classList.toggle('is-urgent', Boolean(urgent));
    bar.classList.remove('hidden');

    if (actionBtn) {
      if (typeof onAction === 'function') {
        actionBtn.textContent = actionLabel;
        actionBtn.classList.remove('hidden');
        actionBtn.onclick = () => {
          onAction();
          bar.classList.add('hidden');
        };
      } else {
        actionBtn.classList.add('hidden');
        actionBtn.onclick = null;
      }
    }

    if (realtimeNotifTimer) clearTimeout(realtimeNotifTimer);
    realtimeNotifTimer = setTimeout(() => {
      bar.classList.add('hidden');
    }, 15000);
  }

  let supabaseBloodReqChannel = null;
  function connectRealtimeStream() {
    if (window.RaktoSupabase?.isSupabaseMode()) {
      const sb = window.RaktoSupabase.getClient();
      if (sb && !supabaseBloodReqChannel) {
        supabaseBloodReqChannel = sb
          .channel('live:blood_requests')
          .on(
            'postgres_changes',
            { event: 'INSERT', schema: 'public', table: 'blood_requests' },
            (payload) => {
              const r = payload?.new || {};
              const bg = r.blood_group || 'Blood';
              const place = r.location_label || 'a nearby hospital';
              showRealtimeNotifBar(`New ${bg} blood request at ${place} (${(r.urgency || 'urgent').toUpperCase()})`, {
                urgent: r.urgency === 'critical',
                actionLabel: 'Donate Blood',
                onAction: () => switchView('donate-blood'),
              });
              loadTicker();
              if (document.getElementById('view-donate-blood')?.classList.contains('active')) {
                loadDonateBloodView();
              }
              if (document.getElementById('view-request')?.classList.contains('active')) {
                loadTrackingList();
              }
            }
          )
          .on(
            'postgres_changes',
            { event: 'UPDATE', schema: 'public', table: 'blood_requests' },
            () => {
              loadTicker();
              if (document.getElementById('view-donate-blood')?.classList.contains('active')) {
                loadDonateBloodView();
              }
              if (document.getElementById('view-request')?.classList.contains('active')) {
                loadTrackingList();
              }
            }
          )
          .subscribe();
      }

      const numericUserId = Number(state.user?.id);
      if (Number.isFinite(numericUserId)) {
        window.RaktoSupabase.subscribeToNotifications(numericUserId, (notif) => {
          const title = notif?.title || 'New RoktoHelp Notification';
          const body = notif?.body ? ` — ${notif.body}` : '';
          showRealtimeNotifBar(`${title}${body}`, {
            urgent: notif?.type === 'alert',
            actionLabel: 'Open Donate Blood',
            onAction: () => switchView('donate-blood'),
          });
          if (document.getElementById('view-donor')?.classList.contains('active')) loadDonorHub();
          if (document.getElementById('view-donate-blood')?.classList.contains('active')) loadDonateBloodView();
          if (document.getElementById('view-request')?.classList.contains('active')) loadTrackingList();
        });
      }
      return;
    }
    const token = window.RaktoApi.getAccessToken();
    if (!token || typeof EventSource === 'undefined') return;
    if (state.eventSource) {
      state.eventSource.close();
      state.eventSource = null;
    }

    const es = new EventSource(`/api/v1/stream?accessToken=${encodeURIComponent(token)}`);
    state.eventSource = es;

    es.addEventListener('requests_updated', () => {
      loadTicker();
      showRealtimeNotifBar('Live blood request feed updated.', {
        actionLabel: 'Donate Blood',
        onAction: () => switchView('donate-blood'),
      });
      if (document.getElementById('view-request')?.classList.contains('active')) {
        loadTrackingList();
      }
      if (document.getElementById('view-donor')?.classList.contains('active')) {
        loadDonorHub();
      }
      if (document.getElementById('view-donate-blood')?.classList.contains('active')) {
        loadDonateBloodView();
      }
    });

    es.addEventListener('donor_notified', () => {
      showRealtimeNotifBar('New emergency blood alert received!', {
        urgent: true,
        actionLabel: 'View Alert',
        onAction: () => switchView('donate-blood'),
      });
      if (document.getElementById('view-donor')?.classList.contains('active')) {
        loadDonorHub();
      }
      if (document.getElementById('view-donate-blood')?.classList.contains('active')) {
        loadDonateBloodView();
      }
    });

    es.addEventListener('chat_message', (ev) => {
      try {
        const data = JSON.parse(ev.data || '{}');
        if (state.activeChatAlertId && Number(data.alertId) === Number(state.activeChatAlertId)) {
          loadChatMessages(state.activeChatAlertId);
        }
      } catch {
        // Ignore malformed SSE payload
      }
    });
  }

  function populateZilaAndUpazila(zilaEl, upazilaEl, includeAllOption = false) {
    if (!zilaEl || !upazilaEl) return;
    const zilas = state.areas.filter((a) => a.level === 'district');
    zilaEl.innerHTML = includeAllOption ? '<option value="">All Bangladesh</option>' : '';
    zilas.forEach((z) => {
      zilaEl.add(new Option(`${z.name}${z.name_bn ? ` (${z.name_bn})` : ''}`, z.id));
    });

    const updateChildren = () => {
      const zId = Number(zilaEl.value);
      const children = zId
        ? state.areas.filter((a) => Number(a.parent_id) === zId)
        : state.areas.filter((a) => a.level === 'upazila' || a.level === 'area');

      upazilaEl.innerHTML = includeAllOption ? '<option value="">Select Area / Upazila</option>' : '';
      const list = children.length ? children : (zId ? [state.areas.find((a) => a.id === zId)].filter(Boolean) : []);
      list.forEach((c) => {
        upazilaEl.add(new Option(`${c.name}${c.name_bn ? ` (${c.name_bn})` : ''}`, c.id));
      });
    };

    zilaEl.onchange = updateChildren;
    updateChildren();
  }

  function populateBibhagZilaArea(bibhagEl, zilaEl, areaEl) {
    if (!bibhagEl || !zilaEl || !areaEl) return;
    const divisions = state.areas.filter((a) => a.level === 'division');
    bibhagEl.innerHTML = '';
    divisions.forEach((d) => {
      bibhagEl.add(new Option(`${d.name}${d.name_bn ? ` (${d.name_bn})` : ''}`, d.id));
    });

    const updateAreas = () => {
      const zId = Number(zilaEl.value);
      const children = zId ? state.areas.filter((a) => Number(a.parent_id) === zId) : [];
      const list = children.length ? children : (zId ? [state.areas.find((a) => a.id === zId)].filter(Boolean) : []);
      areaEl.innerHTML = '';
      list.forEach((c) => {
        areaEl.add(new Option(`${c.name}${c.name_bn ? ` (${c.name_bn})` : ''}`, c.id));
      });
    };

    const updateZilas = () => {
      const divId = Number(bibhagEl.value);
      const districts = divId
        ? state.areas.filter((a) => a.level === 'district' && Number(a.parent_id) === divId)
        : state.areas.filter((a) => a.level === 'district');
      const list = districts.length ? districts : state.areas.filter((a) => a.level === 'district');
      zilaEl.innerHTML = '';
      list.forEach((z) => {
        zilaEl.add(new Option(`${z.name}${z.name_bn ? ` (${z.name_bn})` : ''}`, z.id));
      });
      updateAreas();
    };

    bibhagEl.onchange = updateZilas;
    zilaEl.onchange = updateAreas;
    updateZilas();
  }

  function populateReferenceSelects() {
    const searchHosp = document.getElementById('search-hospital');
    const reqHosp = document.getElementById('req-hospital');
    const datalist = document.getElementById('hospital-datalist');

    searchHosp.innerHTML = '<option value="">Or pick from all Bangladesh hospitals...</option>';
    reqHosp.innerHTML = '<option value="">Select a hospital...</option>';
    if (datalist) datalist.innerHTML = '';

    state.hospitals.forEach((h) => {
      searchHosp.add(new Option(`${h.name} (${h.area_name})`, h.id));
      reqHosp.add(new Option(`${h.name} — ${h.area_name}`, h.id));
      if (datalist) {
        const opt = document.createElement('option');
        opt.value = h.name;
        datalist.appendChild(opt);
      }
    });
    if (typeof syncReqHospitalDisplay === 'function') syncReqHospitalDisplay();

    populateZilaAndUpazila(document.getElementById('search-zila'), document.getElementById('search-upazila'), true);
    populateBibhagZilaArea(
      document.getElementById('reg-bibhag'),
      document.getElementById('reg-zila'),
      document.getElementById('reg-area')
    );
    populateZilaAndUpazila(document.getElementById('dp-zila'), document.getElementById('dp-upazila'), false);
  }

  async function refreshCurrentUser() {
    if (window.RaktoSupabase?.isSupabaseMode()) {
      const sbToken = await window.RaktoSupabase.getAccessToken().catch(() => '');
      if (sbToken) {
        window.RaktoApi.setAuthToken(sbToken);
      } else {
        window.RaktoApi.setAuthToken('');
        state.user = null;
        updateAuthUi();
        return;
      }
    }
    if (!window.RaktoApi.getAuthToken()) {
      state.user = null;
      updateAuthUi();
      return;
    }
    try {
      const { user } = await window.RaktoApi.request('/me');
      state.user = user;
    } catch {
      window.RaktoApi.setAuthToken('');
      state.user = null;
    }
    updateAuthUi();
  }

  function updateAuthUi() {
    const btn = document.getElementById('auth-open-btn');
    const profileBtn = document.getElementById('topbar-profile-btn');
    const profileAvatar = document.getElementById('topbar-profile-avatar');
    const profileName = document.getElementById('topbar-profile-name');
    const donorHeroAvatar = document.getElementById('donor-profile-avatar');
    const donorHeroDefaultSvg = document.getElementById('donor-hero-default-svg');
    const adminNav = document.getElementById('nav-admin-btn');
    const adminDrawerNav = document.getElementById('nav-admin-drawer-btn');
    const guestOtpBox = document.getElementById('guest-otp-box');
    const signInGate = document.getElementById('search-signin-gate');
    const listEl = document.getElementById('donor-results-list');
    const registerPitch = document.getElementById('donor-register-pitch');
    const activeDonatePanel = document.getElementById('donor-active-donate-panel');
    const heroDonorBgBadge = document.getElementById('hero-donor-bg-badge');

    if (state.user) {
      const badge = state.user.isVerifiedUser ? ' ✓' : '';
      const initial = getUserInitial(state.user);
      const avatarBg = getUserAvatarColor(state.user);
      const firstName = String(state.user.name || state.user.nameMasked || 'User').trim().split(/\s+/)[0];

      if (profileBtn && profileAvatar && profileName) {
        profileAvatar.textContent = initial;
        profileAvatar.style.background = avatarBg;
        profileName.textContent = `${firstName}${badge}`;
        profileBtn.classList.remove('hidden');
      }
      if (donorHeroAvatar && donorHeroDefaultSvg) {
        donorHeroAvatar.textContent = initial;
        donorHeroAvatar.style.background = avatarBg;
        donorHeroAvatar.classList.remove('hidden');
        donorHeroDefaultSvg.classList.add('hidden');
      }

      btn.textContent = 'Sign Out';
      btn.classList.add('btn-signout');
      adminNav.classList.toggle('hidden', !state.user.roles?.admin);
      adminDrawerNav?.classList.toggle('hidden', !state.user.roles?.admin);
      guestOtpBox.classList.add('hidden');
      if (signInGate) signInGate.classList.add('hidden');
      if (listEl) listEl.classList.remove('hidden');

      const isDonor = Boolean(state.user.roles?.donor || state.user.donor);
      if (registerPitch) registerPitch.classList.toggle('hidden', isDonor);
      if (activeDonatePanel) activeDonatePanel.classList.toggle('hidden', !isDonor);
      if (heroDonorBgBadge) {
        const myBg = state.user.donor?.bloodGroup || state.user.donor?.blood_group;
        if (isDonor && myBg) {
          heroDonorBgBadge.textContent = myBg;
          heroDonorBgBadge.classList.remove('hidden');
        } else {
          heroDonorBgBadge.classList.add('hidden');
        }
      }
    } else {
      state.avatarColor = null;
      state.avatarColorUserId = null;
      if (profileBtn) profileBtn.classList.add('hidden');
      if (donorHeroAvatar && donorHeroDefaultSvg) {
        donorHeroAvatar.classList.add('hidden');
        donorHeroDefaultSvg.classList.remove('hidden');
      }
      btn.textContent = (window.ROKTOHELP_I18N[state.lang] || window.ROKTOHELP_I18N.en).navAuth;
      btn.classList.remove('btn-signout');
      adminNav.classList.add('hidden');
      adminDrawerNav?.classList.add('hidden');
      guestOtpBox.classList.remove('hidden');
      if (signInGate) signInGate.classList.remove('hidden');
      if (listEl) listEl.innerHTML = '';
      document.getElementById('results-count-badge').textContent = 'Sign in required';
      if (registerPitch) registerPitch.classList.remove('hidden');
      if (activeDonatePanel) activeDonatePanel.classList.add('hidden');
      if (heroDonorBgBadge) heroDonorBgBadge.classList.add('hidden');
    }

    renderHomeDonateRequests();
  }

  function openAccidentModal(alertItem) {
    const modal = document.getElementById('accident-modal');
    const body = document.getElementById('accident-modal-body');
    if (!modal || !body) return;

    const h = alertItem.hospital || {};
    const sev = String(alertItem.severity || 'urgent').toLowerCase();
    const sevLabel = sev === 'critical' ? 'CRITICAL' : sev === 'moderate' ? 'MODERATE' : 'URGENT';
    const isVerified = alertItem.verificationStatus === 'verified';
    const sourceTag =
      alertItem.detectionSource === 'manual'
        ? 'Manual Broadcast'
        : isVerified
          ? 'AI-Detected • Verified'
          : 'AI-Detected • Unverified';
    const helpDesk = h.helpDeskPhone || h.phone || null;
    const bloodBank = h.bloodBankPhone || h.helpDeskPhone || h.phone || null;

    body.innerHTML = `
      <div class="accident-headline-card">
        <div class="accident-source-row">
          <div class="accident-badge-group">
            <span class="badge badge-red">${esc(sevLabel)}</span>
            <span class="badge ${isVerified ? 'badge-emerald' : 'badge-amber'}">${esc(sourceTag)}</span>
            ${alertItem.likelyBloodNeeded ? '<span class="badge badge-red">Blood May Be Needed</span>' : ''}
          </div>
          <small class="muted-note">${esc(alertItem.newsSource || 'Bangladesh News')} • ${esc(String(alertItem.pubDate || '').slice(0, 22))}</small>
        </div>
        <h4>${esc(alertItem.title)}</h4>
        ${alertItem.location ? `<div class="muted-note" style="margin-bottom:6px;"><strong>Location:</strong> ${esc(alertItem.location)}</div>` : ''}
        ${alertItem.summaryEn && alertItem.summaryEn !== alertItem.title ? `<p class="accident-summary-text">${esc(alertItem.summaryEn)}</p>` : ''}
        ${alertItem.summaryBn && alertItem.summaryBn !== alertItem.summaryEn ? `<p class="accident-summary-text accident-summary-bn">${esc(alertItem.summaryBn)}</p>` : ''}
        ${alertItem.link ? `<a href="${esc(alertItem.link)}" target="_blank" rel="noopener noreferrer" class="accident-news-link">Read full news report &rarr;</a>` : ''}
      </div>

      ${
        h.name
          ? `<div class="accident-hospital-card">
               <div class="accident-hosp-head">
                 <div>
                   <small class="muted-note">Matched Destination / Nearest Trauma Hospital</small>
                   <h4>${esc(h.name)}</h4>
                   ${h.nameBn ? `<div class="muted-note">${esc(h.nameBn)}</div>` : ''}
                   ${h.address ? `<div class="muted-note">${esc(h.address)}</div>` : ''}
                   ${h.areaName ? `<div class="muted-note">${esc(h.areaName)}</div>` : ''}
                 </div>
               </div>
               <div class="accident-phone-grid">
                 ${
                   helpDesk
                     ? `<a class="accident-phone-box" href="tel:${esc(helpDesk)}">
                          <small>Hospital Help Desk</small>
                          <strong>${esc(helpDesk)}</strong>
                        </a>`
                     : '<div class="accident-phone-box"><small>Hospital Help Desk</small><strong>Not listed</strong></div>'
                 }
                 ${
                   bloodBank
                     ? `<a class="accident-phone-box accident-phone-blood" href="tel:${esc(bloodBank)}">
                          <small>Hospital Blood Bank</small>
                          <strong>${esc(bloodBank)}</strong>
                        </a>`
                     : '<div class="accident-phone-box accident-phone-blood"><small>Hospital Blood Bank</small><strong>Not listed</strong></div>'
                 }
                 <a class="accident-phone-box accident-phone-999" href="tel:999">
                   <small>National Emergency</small>
                   <strong>999</strong>
                 </a>
               </div>
               <button type="button" id="accident-create-req-btn" class="btn btn-primary btn-block mt-12">Create Emergency Blood Request for This Hospital</button>
             </div>`
          : ''
      }
    `;

    document.getElementById('accident-create-req-btn')?.addEventListener('click', () => {
      if (h.id) {
        document.getElementById('req-hospital').value = String(h.id);
        syncReqHospitalDisplay();
      }
      modal.classList.add('hidden');
      switchView('request');
    });

    modal.classList.remove('hidden');
  }

  async function loadTicker() {
    const [reqRes, newsRes] = await Promise.allSettled([
      window.RaktoApi.request('/requests/open'),
      window.RaktoApi.request('/news/accidents'),
    ]);
    const requests = reqRes.status === 'fulfilled' ? reqRes.value.requests || [] : [];
    const newsAlerts = newsRes.status === 'fulfilled' ? newsRes.value.alerts || [] : [];
    state.openRequests = requests;
    renderHomeDonateRequests();

    const container = document.getElementById('ticker-items');
    const heroList = document.getElementById('hero-live-requests');
    const heroBadge = document.getElementById('hero-open-count-badge');

    if (heroBadge) heroBadge.textContent = `● ${requests.length} Active`;

    if (!requests.length && !newsAlerts.length) {
      container.textContent = 'All emergency requests currently filled. Stay ready to save lives.';
      if (heroList) heroList.innerHTML = '<div class="muted-note">No urgent requests right now.</div>';
      return;
    }

    container.innerHTML = '';
    const tickerReqs = requests.slice(0, 8);
    const buildTickerPill = (r) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ticker-pill ticker-pill-${r.urgency || 'urgent'}`;
      btn.innerHTML = `
        <span class="ticker-bg-chip">${esc(r.blood_group)}</span>
        <svg class="ticker-pill-hosp-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 6v4"/><path d="M14 14h-4"/><path d="M18 12h2a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h2"/><path d="M18 22V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v18"/>
        </svg>
        <span class="ticker-hosp-name">${esc(r.hospital_name || r.location_label)}</span>
        <span class="ticker-units-tag">${r.units_accepted}/${r.units_needed}</span>
      `;
      btn.addEventListener('click', () => {
        switchView('request', { requestId: r.id });
      });
      return btn;
    };

    const buildNewsPill = (a) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ticker-pill ticker-pill-news';
      const hospLabel = a.hospital?.name ? ` → ${a.hospital.name}` : a.location ? ` (${a.location})` : '';
      const shortTitle = a.title.length > 48 ? `${a.title.slice(0, 45)}...` : a.title;
      const sevTag = String(a.severity || 'urgent').toUpperCase();
      const unverifiedTag = a.verificationStatus === 'verified' ? '' : ' • AI';
      btn.innerHTML = `
        <span class="ticker-news-chip">${esc(sevTag)}${unverifiedTag}</span>
        <span class="ticker-hosp-name">${esc(shortTitle)}${esc(hospLabel)}</span>
        ${a.hospital?.bloodBankPhone ? `<span class="ticker-units-tag">BB: ${esc(a.hospital.bloodBankPhone)}</span>` : ''}
      `;
      btn.addEventListener('click', () => openAccidentModal(a));
      return btn;
    };

    const allNodes = [];
    newsAlerts.slice(0, 3).forEach((a) => allNodes.push(buildNewsPill(a)));
    tickerReqs.forEach((r) => allNodes.push(buildTickerPill(r)));

    allNodes.forEach((node) => container.appendChild(node));
    // Duplicate pills for seamless continuous marquee loop when multiple items exist
    if (allNodes.length > 1) {
      container.classList.add('is-marquee');
      newsAlerts.slice(0, 3).forEach((a) => {
        const clone = buildNewsPill(a);
        clone.setAttribute('aria-hidden', 'true');
        clone.tabIndex = -1;
        container.appendChild(clone);
      });
      tickerReqs.forEach((r) => {
        const clone = buildTickerPill(r);
        clone.setAttribute('aria-hidden', 'true');
        clone.tabIndex = -1;
        container.appendChild(clone);
      });
    } else {
      container.classList.remove('is-marquee');
    }

    if (heroList) {
      heroList.innerHTML = requests
        .slice(0, 3)
        .map(
          (r) => `
        <div class="hsc-req-item" data-hero-req="${r.id}">
          <div class="hsc-bg-pill">${esc(r.blood_group)}</div>
          <div>
            <strong>${esc(r.hospital_name || r.location_label)}</strong>
            <small>${r.units_accepted}/${r.units_needed} bag(s) • ${esc(r.urgency)}</small>
          </div>
          ${
            r.status === 'open'
              ? `<button class="hsc-req-donate-btn" type="button" data-hero-donate="${r.id}">Donate</button>`
              : '<span class="badge badge-green">Filled</span>'
          }
        </div>`
        )
        .join('');
      heroList.querySelectorAll('[data-hero-req]').forEach((el) => {
        el.addEventListener('click', () => {
          openRequestDetailsModal(Number(el.getAttribute('data-hero-req')));
        });
      });
      heroList.querySelectorAll('[data-hero-donate]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          handleDonateToRequest(Number(btn.getAttribute('data-hero-donate')));
        });
      });
    }
  }

  function renderHomeDonateRequests() {
    const listEl = document.getElementById('home-donate-requests-list');
    if (!listEl) return;

    const bgFilter = document.getElementById('home-req-bg-filter')?.value || '';
    const compatOnly = document.getElementById('home-req-compat-only')?.checked || false;
    const myBloodGroup = state.user?.donor?.bloodGroup || state.user?.donor?.blood_group || null;

    let items = (state.openRequests || []).filter((r) => r.status === 'open');
    if (bgFilter) {
      items = items.filter((r) => r.blood_group === bgFilter);
    }
    if (compatOnly && myBloodGroup) {
      items = items.filter((r) => (COMPAT_MAP[r.blood_group] || []).includes(myBloodGroup));
    }

    if (!items.length) {
      listEl.innerHTML =
        '<div class="muted-note home-req-empty">No matching open blood requests right now. Check back soon or adjust your filter.</div>';
      return;
    }

    listEl.innerHTML = items
      .map((r) => {
        const urgencyBadge =
          r.urgency === 'critical'
            ? '<span class="badge badge-red">Critical</span>'
            : r.urgency === 'urgent'
            ? '<span class="badge badge-amber">Urgent</span>'
            : '<span class="badge badge-green">Planned</span>';
        const neededLabel = r.needed_by ? new Date(r.needed_by).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : 'ASAP';
        const isCompat = myBloodGroup ? (COMPAT_MAP[r.blood_group] || []).includes(myBloodGroup) : null;
        return `
          <div class="home-req-row" data-home-row="${r.id}">
            <div class="home-req-row-main">
              <div class="hsc-bg-pill">${esc(r.blood_group)}</div>
              <div class="home-req-row-info">
                <strong>${esc(r.hospital_name || r.location_label)}</strong>
                <small>#${r.id} &bull; ${r.units_accepted}/${r.units_needed} units &bull; Needed: ${esc(neededLabel)}</small>
                <div class="home-req-meta">
                  ${urgencyBadge}
                  ${isCompat === true ? '<span class="badge badge-green">Compatible with you</span>' : ''}
                </div>
              </div>
            </div>
            <div class="home-req-actions">
              <button class="btn btn-emerald btn-sm" type="button" data-home-donate="${r.id}">Select &amp; Donate</button>
              <button class="btn btn-outline btn-sm" type="button" data-home-track="${r.id}">Details</button>
            </div>
          </div>`;
      })
      .join('');

    listEl.querySelectorAll('[data-home-donate]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        handleDonateToRequest(Number(btn.getAttribute('data-home-donate')));
      });
    });
    listEl.querySelectorAll('[data-home-track]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openRequestDetailsModal(Number(btn.getAttribute('data-home-track')));
      });
    });
  }

  async function openRequestDetailsModal(requestId) {
    const modal = document.getElementById('request-details-modal');
    const titleEl = document.getElementById('req-details-title');
    const bodyEl = document.getElementById('request-details-body');
    if (!modal || !bodyEl) return;

    modal.classList.remove('hidden');
    if (titleEl) titleEl.textContent = `Request #${requestId}`;
    bodyEl.innerHTML = '<p class="muted-note">Loading request details...</p>';

    try {
      const openItem = (state.openRequests || []).find((r) => Number(r.id) === Number(requestId));
      const t = await window.RaktoApi.request(`/requests/${requestId}/tracking`);
      const myBloodGroup = state.user?.donor?.bloodGroup || state.user?.donor?.blood_group || null;
      const isCompat = myBloodGroup ? (COMPAT_MAP[t.bloodGroup] || []).includes(myBloodGroup) : null;
      const urgencyClass = t.urgency === 'critical' ? 'badge-red' : t.urgency === 'urgent' ? 'badge-amber' : 'badge-green';
      const neededLabel = openItem?.needed_by ? new Date(openItem.needed_by).toLocaleString() : 'ASAP';
      const noteText = openItem?.note || t.note || '';

      if (titleEl) {
        titleEl.textContent = `${t.bloodGroup} Blood Needed • Request #${t.id}`;
      }

      bodyEl.innerHTML = `
        <div class="req-details-summary">
          <div class="req-details-top">
            <div class="hsc-bg-pill">${esc(t.bloodGroup)}</div>
            <div>
              <strong>${esc(openItem?.hospital_name || t.locationLabel)}</strong>
              <div class="muted-note">${esc(t.locationLabel)} &bull; Radius ${t.currentRadiusKm} km</div>
            </div>
            <div class="req-details-badges">
              <span class="badge ${urgencyClass}">${esc((t.urgency || 'urgent').toUpperCase())}</span>
              <span class="badge">${esc((t.status || 'open').toUpperCase())}</span>
              ${isCompat === true ? '<span class="badge badge-green">Compatible with you</span>' : ''}
            </div>
          </div>

          <div class="dash-cards mt-12">
            <div class="stat-card"><small>Units Filled</small><strong>${t.unitsAccepted} / ${t.unitsNeeded}</strong></div>
            <div class="stat-card"><small>Alerted</small><strong>${t.summary.alerted}</strong></div>
            <div class="stat-card"><small>Accepted</small><strong>${t.summary.accepted}</strong></div>
          </div>

          <div class="req-details-meta mt-12">
            <div><strong>Needed By:</strong> ${esc(neededLabel)}</div>
            ${noteText ? `<div><strong>Patient / Case Note:</strong> ${esc(noteText)}</div>` : ''}
          </div>
        </div>

        <div class="mt-16">
          <h4 style="margin:0 0 8px;">Accepted Donors (${t.acceptedDonors.length})</h4>
          <div class="stack-list">
            ${
              t.acceptedDonors.length === 0
                ? '<p class="muted-note">No donors have accepted yet. Be the first to pledge!</p>'
                : t.acceptedDonors
                    .map(
                      (d) => `
                <div class="item-row">
                  <div>
                    <strong>${esc(d.donorRef)} (${esc(d.bloodGroup)})</strong>
                    <div class="muted-note">Status: ${esc(d.donationStatus || 'pending')}</div>
                  </div>
                </div>`
                    )
                    .join('')
            }
          </div>
        </div>

        <div class="req-details-actions mt-16">
          ${
            t.status === 'open'
              ? `<button id="modal-donate-now-btn" class="btn btn-emerald" type="button">Select &amp; Donate Now</button>`
              : ''
          }
          <button id="modal-full-tracking-btn" class="btn btn-outline" type="button">Open Full Tracking</button>
        </div>
      `;

      document.getElementById('modal-donate-now-btn')?.addEventListener('click', async () => {
        modal.classList.add('hidden');
        await handleDonateToRequest(t.id);
      });
      document.getElementById('modal-full-tracking-btn')?.addEventListener('click', () => {
        modal.classList.add('hidden');
        switchView('request', { requestId: t.id });
      });
    } catch (err) {
      bodyEl.innerHTML = `<p class="muted-note" style="color:var(--crimson);">${esc(err.message || 'Could not load request details.')}</p>`;
    }
  }

  async function handleDonateToRequest(requestId, targetBannerId = 'home-donate-result-banner') {
    if (!state.user) {
      toast('Please sign in or register as a donor to select a blood request.', 'info');
      document.getElementById('auth-modal')?.classList.remove('hidden');
      return;
    }
    if (!state.user.roles?.donor) {
      toast('Please register or enable your Donor profile in My Profile & Hub first.', 'info');
      switchView('donor');
      return;
    }

    const bannerEl = document.getElementById(targetBannerId) || document.getElementById('home-donate-result-banner');
    try {
      const res = await window.RaktoApi.request(`/requests/${requestId}/donate`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (res.outcome === 'already_filled') {
        toast(res.message || 'This request is already filled.', 'info');
        await loadTicker();
        return;
      }

      toast('Donation request sent, waiting for response.', 'success');
      if (bannerEl) {
        const alertId = res.alert?.id || res.alertId || null;
        const donationId = res.donation?.id || res.donationId || null;
        bannerEl.className = 'card arrival-box mt-12';
        bannerEl.innerHTML = `
          <div class="section-head">
            <div>
              <span class="hsc-tag-green">DONATION REQUEST SENT — WAITING FOR RESPONSE</span>
              <h4>${esc(res.hospitalName || 'Selected Hospital')}</h4>
            </div>
            <button id="${targetBannerId}-close" class="icon-pill" type="button" aria-label="Dismiss">&times;</button>
          </div>
          <p class="muted-note" style="margin:6px 0;">Your donation request has been sent to the requester. You can coordinate via Encrypted Chat or confirm once you donate.</p>
          <p><strong>Requester Contact:</strong> ${esc(res.requesterContact?.contactName || 'Requester')} &bull; <a href="tel:${esc(res.requesterContact?.contactPhone || '')}">${esc(res.requesterContact?.contactPhone || '')}</a></p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0;">
            ${alertId ? `<button class="btn btn-outline btn-sm" type="button" data-banner-chat="${alertId}">Open Encrypted Chat</button>` : ''}
            ${donationId ? `<button class="btn btn-primary btn-sm" type="button" data-banner-confirm="${donationId}">Confirm I Donated</button>` : ''}
          </div>
          <ul class="checklist">
            ${(res.arrivalChecklist || []).map((item) => `<li>${esc(item)}</li>`).join('')}
          </ul>
        `;
        document.getElementById(`${targetBannerId}-close`)?.addEventListener('click', () => {
          bannerEl.classList.add('hidden');
        });
        bannerEl.querySelector('[data-banner-chat]')?.addEventListener('click', (e) => {
          openChatModal(Number(e.currentTarget.getAttribute('data-banner-chat')));
        });
        bannerEl.querySelector('[data-banner-confirm]')?.addEventListener('click', async (e) => {
          const donId = Number(e.currentTarget.getAttribute('data-banner-confirm'));
          await window.RaktoApi.request(`/donations/${donId}/confirm`, {
            method: 'POST',
            body: JSON.stringify({ side: 'donor' }),
          });
          toast('Donation confirmation recorded!', 'success');
          await Promise.allSettled([refreshCurrentUser(), loadDonorHub(), loadDonateBloodView()]);
        });
        bannerEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      await Promise.allSettled([loadTicker(), loadStatsView(), loadDonorHub(), loadDonateBloodView()]);
    } catch (err) {
      toast(err.message || 'Could not send donation request.', 'error');
    }
  }

  async function runDonorSearch() {
    const listEl = document.getElementById('donor-results-list');
    const signInGate = document.getElementById('search-signin-gate');

    const radiusKm = String(Math.min(25, Math.max(1, Number(document.getElementById('search-radius')?.value || 5))));
    window.RaktoMap.renderHospitals(state.hospitals, state.searchCenter, Number(radiusKm));

    if (!state.user) {
      if (signInGate) signInGate.classList.remove('hidden');
      listEl.innerHTML = '';
      document.getElementById('results-count-badge').textContent = 'Sign in required';
      return;
    }
    if (signInGate) signInGate.classList.add('hidden');

    const bg = document.getElementById('search-blood-group').value;
    const hospitalId = document.getElementById('search-hospital').value;
    const includeCompatible = document.getElementById('filter-compatible').checked;
    const eligibleOnly = document.getElementById('filter-eligible').checked;
    const verifiedOnly = document.getElementById('filter-verified').checked;

    const params = new URLSearchParams({
      radiusKm,
      includeCompatible: String(includeCompatible),
      eligibleOnly: String(eligibleOnly),
      verifiedOnly: String(verifiedOnly),
    });
    if (bg) params.set('bloodGroup', bg);
    if (hospitalId) {
      params.set('hospitalId', hospitalId);
    } else {
      params.set('lat', String(state.searchCenter.lat));
      params.set('lng', String(state.searchCenter.lng));
    }

    const data = await window.RaktoApi.request(`/donors/search?${params.toString()}`);
    window.RaktoMap.renderSearchResults(data);

    const foundCount = data.count ?? (Array.isArray(data.donors) ? data.donors.length : 0);
    document.getElementById('results-count-badge').textContent = data.bfsExpanded
      ? `${foundCount} found (BFS ${data.initialRadiusKm}→${data.radiusKm} km)`
      : `${foundCount} found`;
    if (!data.donors.length) {
      listEl.innerHTML = '<div class="muted-note">No donors matched inside this radius. Try widening the radius slider or enabling compatible blood groups.</div>';
      return;
    }

    listEl.innerHTML = data.donors
      .map(
        (d) => `
      <div class="donor-card animate-float-in">
        <div class="blood-badge">${esc(d.bloodGroup)}</div>
        <div class="donor-meta">
          <strong>${esc(d.donorRef)} &bull; ${d.distanceKm} km ${d.isVerifiedUser ? `<span class="tag tag-green">${ICONS.check} Verified</span>` : ''}</strong>
          <small>${esc(d.areaName)} &bull; Rank ${d.rankScore} &bull; ${d.successfulDonations} donations ${d.warningsCount ? `&bull; ${ICONS.warn} ${d.warningsCount}/2 warnings` : ''}</small>
          <div class="donor-tags">
            <span class="tag ${d.eligible ? 'tag-green' : 'tag-amber'}">${d.eligible ? 'Eligible' : `Rest until ${esc(d.nextEligibleDate || 'later')}`}</span>
            <span class="tag">${d.isExactMatch ? 'Exact Match' : 'Compatible'}</span>
            ${d.girlsPrivacyShield ? `<span class="tag tag-green">${ICONS.shield} Girls Privacy Shield</span>` : ''}
          </div>
          ${d.directPhone ? `<div class="direct-contact-pill">${ICONS.phone} <a href="tel:${esc(d.directPhone)}">${esc(d.directPhone)}</a></div>` : ''}
          ${d.directEmail ? `<div class="direct-contact-pill">${ICONS.mail} ${esc(d.directEmail)}</div>` : ''}
        </div>
        <div class="donor-actions-col">
          <button class="btn btn-emerald btn-sm" type="button" data-notify-donor="${d.donorId}" data-notify-bg="${esc(d.bloodGroup)}">Notify (Email/SMS)</button>
          <button class="btn btn-outline btn-sm" type="button" data-untrust-donor="${d.donorId}">Untrust</button>
        </div>
      </div>`
      )
      .join('');

    listEl.querySelectorAll('[data-notify-donor]').forEach((b) => {
      b.addEventListener('click', async () => {
        const donorId = Number(b.getAttribute('data-notify-donor'));
        const donorBg = b.getAttribute('data-notify-bg');
        b.disabled = true;
        try {
          const res = await window.RaktoApi.request(`/donors/${donorId}/notify`, {
            method: 'POST',
            body: JSON.stringify({
              hospitalId: hospitalId ? Number(hospitalId) : null,
              bloodGroup: bg || donorBg,
            }),
          });
          b.textContent = '✓ Notified';
          toast(res.message || 'Donor notified!', 'success');
        } catch (err) {
          toast(err.message, 'error');
          b.disabled = false;
        }
      });
    });

    listEl.querySelectorAll('[data-untrust-donor]').forEach((b) => {
      b.addEventListener('click', async () => {
        const donorId = Number(b.getAttribute('data-untrust-donor'));
        if (!window.confirm('Report this donor as Untrust (promised to donate but did not show up)? After 2 warnings, their account will be banned.')) return;
        try {
          const res = await window.RaktoApi.request(`/donors/${donorId}/untrust`, {
            method: 'POST',
            body: JSON.stringify({ reason: 'Did not show up after promising to donate' }),
          });
          toast(res.message || 'Untrust report recorded.', 'info');
          await runDonorSearch();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  }

  async function loadLeaderboard() {
    const podiumEl = document.getElementById('leaderboard-podium');
    const listEl = document.getElementById('leaderboard-list');
    let leaderboard = [];
    try {
      const res = await window.RaktoApi.request('/leaderboard');
      leaderboard = Array.isArray(res?.leaderboard) ? res.leaderboard : [];
    } catch (err) {
      podiumEl.innerHTML = `<p class="muted-note">Could not load leaderboard: ${esc(err.message)}</p>`;
      listEl.innerHTML = '';
      toast(err.message, 'error');
      return;
    }
    if (!leaderboard.length) {
      podiumEl.innerHTML = '<p class="muted-note">No donors ranked yet.</p>';
      listEl.innerHTML = '';
      return;
    }

    const bloodWatermarkSvg = (bg) => `
      <svg class="lb-blood-watermark" viewBox="0 0 80 100" aria-hidden="true">
        <path d="M40 4 C40 4 8 42 8 64 C8 82 22 96 40 96 C58 96 72 82 72 64 C72 42 40 4 40 4 Z" fill="currentColor" opacity="0.10" stroke="currentColor" stroke-width="2" stroke-opacity="0.22"/>
        <text x="40" y="68" text-anchor="middle" font-size="22" font-weight="800" fill="currentColor" opacity="0.28">${esc(bg)}</text>
      </svg>`;

    const transparentBloodChip = (bg) => `
      <span class="lb-blood-drop-chip" title="Blood Group ${esc(bg)}">
        <svg class="lb-chip-drop-svg" viewBox="0 0 24 28" aria-hidden="true">
          <path d="M12 1.5C12 1.5 3.5 11.2 3.5 17a8.5 8.5 0 0 0 17 0c0-5.8-8.5-15.5-8.5-15.5Z" fill="rgba(225,29,72,0.14)" stroke="rgba(225,29,72,0.55)" stroke-width="1.6"/>
        </svg>
        <span>${esc(bg)}</span>
      </span>`;

    const medalColors = ['#F59E0B', '#3B82F6', '#EA580C'];
    const rankLabels = ['#1 Champion', '#2 Silver Hero', '#3 Bronze Hero'];
    const trophySvg = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>`;
    const pinSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>`;
    const heartDropSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/></svg>`;

    const top3 = leaderboard.slice(0, 3);
    const podiumOrder = top3.length === 3 ? [top3[1], top3[0], top3[2]] : top3;
    podiumEl.innerHTML = podiumOrder
      .map((d) => {
        const pos = top3.indexOf(d);
        return `
      <div class="podium-card podium-${pos + 1} animate-float-in">
        ${bloodWatermarkSvg(d.bloodGroup)}
        <span class="podium-rank-pill">${rankLabels[pos]}</span>
        <div class="podium-medal" style="color:${medalColors[pos]}">${trophySvg}</div>
        <h3>${esc(d.donorRef)}</h3>
        <div class="podium-blood-wrap">${transparentBloodChip(d.bloodGroup)}</div>
        <p class="muted-note podium-meta">${pinSvg} ${esc(d.areaName)} &bull; ${d.isVerifiedUser ? `${ICONS.check} Verified` : 'Unverified'}</p>
        <div class="podium-stat-pill">${heartDropSvg} ${d.successfulDonations} Confirmed Donations</div>
        <div class="muted-note" style="margin-top:6px;">Hero Score: <strong>${d.rankScore}</strong></div>
      </div>`;
      })
      .join('');

    listEl.innerHTML = leaderboard
      .map(
        (d) => `
      <div class="item-row lb-user-row ${d.rank <= 3 ? 'lb-row-top' : ''}">
        ${bloodWatermarkSvg(d.bloodGroup)}
        <div class="lb-row-left">
          <span class="lb-rank-badge ${d.rank <= 3 ? `lb-rank-${d.rank}` : ''}">#${d.rank}</span>
          ${transparentBloodChip(d.bloodGroup)}
          <div class="lb-user-info">
            <strong class="lb-user-name">${esc(d.donorRef)}</strong>
            <div class="muted-note lb-user-meta">
              <span>${pinSvg} ${esc(d.areaName)}</span>
              <span>&bull;</span>
              <span>${heartDropSvg} ${d.successfulDonations} donations</span>
              <span>&bull;</span>
              <span>Score ${d.rankScore}</span>
              ${d.warningsCount ? `<span>&bull; ${ICONS.warn} ${d.warningsCount}/2 warnings</span>` : ''}
            </div>
          </div>
        </div>
        <div class="lb-row-actions">
          ${d.girlsPrivacyShield ? `<span class="tag tag-green">${ICONS.shield} Girls Privacy</span>` : ''}
          ${d.isVerifiedUser ? `<span class="tag tag-green">${ICONS.check} Verified</span>` : ''}
          ${state.user && d.isDonor !== false ? `<button class="btn btn-outline btn-sm" data-lb-untrust="${d.donorId}">Untrust</button>` : ''}
        </div>
      </div>`
      )
      .join('');

    listEl.querySelectorAll('[data-lb-untrust]').forEach((b) => {
      b.addEventListener('click', async () => {
        const donorId = Number(b.getAttribute('data-lb-untrust'));
        if (!window.confirm('Report Untrust for no-show? 2 warnings will permanently ban this donor.')) return;
        try {
          const res = await window.RaktoApi.request(`/donors/${donorId}/untrust`, {
            method: 'POST',
            body: JSON.stringify({ reason: 'Did not show up after promising to donate' }),
          });
          toast(res.message || 'Untrust report recorded.', 'info');
          loadLeaderboard();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  }

  function renderCompatibilityGuide(selectedBg) {
    const pillsEl = document.getElementById('compat-selector');
    const outEl = document.getElementById('compat-matrix-output');
    pillsEl.innerHTML = '';
    BLOOD_GROUPS.forEach((bg) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `compat-pill ${bg === selectedBg ? 'active' : ''}`;
      btn.textContent = bg;
      btn.addEventListener('click', () => renderCompatibilityGuide(bg));
      pillsEl.appendChild(btn);
    });

    const compatSet = new Set(COMPAT_MAP[selectedBg] || []);
    outEl.innerHTML = BLOOD_GROUPS.map((bg) => {
      const isExact = bg === selectedBg;
      const canGive = compatSet.has(bg);
      return `
        <div class="compat-cell ${isExact ? 'exact-match' : canGive ? 'can-give' : ''}">
          <strong>${bg}</strong>
          <small>${isExact ? 'Exact' : canGive ? 'Safe' : 'Incompatible'}</small>
        </div>
      `;
    }).join('');
  }

  async function loadBookingCalendar() {
    const grid = document.getElementById('booking-calendar-grid');
    if (!grid) return;
    try {
      const data = await window.RaktoApi.request(`/requests/calendar?month=${encodeURIComponent(state.calendarMonth)}`);
      const localByDate = {};
      (data.bookings || []).forEach((b) => {
        const dt = new Date(b.neededBy);
        const key = Number.isNaN(dt.getTime()) ? String(b.date || '') : toLocalDateStr(dt);
        if (!key) return;
        if (!localByDate[key]) localByDate[key] = [];
        localByDate[key].push(b);
      });
      state.calendarBookingsByDate = localByDate;
    } catch {
      state.calendarBookingsByDate = {};
    }
    renderBookingCalendar();
  }

  function renderBookingCalendar() {
    const grid = document.getElementById('booking-calendar-grid');
    const label = document.getElementById('cal-month-label');
    if (!grid || !label) return;

    const [year, month] = state.calendarMonth.split('-').map(Number);
    const firstDay = new Date(year, month - 1, 1);
    const daysInMonth = new Date(year, month, 0).getDate();
    const startWeekday = firstDay.getDay();
    const todayStr = toLocalDateStr();

    label.textContent = firstDay.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    grid.innerHTML = '';

    for (let i = 0; i < startWeekday; i += 1) {
      const empty = document.createElement('div');
      empty.className = 'calendar-cell is-empty';
      grid.appendChild(empty);
    }

    const byDate = state.calendarBookingsByDate || {};
    for (let d = 1; d <= daysInMonth; d += 1) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const items = byDate[dateStr] || [];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'calendar-cell';
      if (dateStr === todayStr) btn.classList.add('is-today');
      if (dateStr === state.calendarSelectedDate) btn.classList.add('is-selected');
      if (items.length) btn.classList.add('has-bookings');
      btn.innerHTML = `
        <span class="calendar-day-num">${d}</span>
        ${items.length ? `<span class="calendar-badge">${items.length}</span>` : ''}
      `;
      btn.addEventListener('click', () => {
        state.calendarSelectedDate = dateStr;
        renderBookingCalendar();
        renderCalendarDayDetail(dateStr);
      });
      grid.appendChild(btn);
    }

    renderCalendarDayDetail(state.calendarSelectedDate);
  }

  function renderCalendarDayDetail(dateStr) {
    const box = document.getElementById('booking-calendar-day-detail');
    if (!box) return;
    const items = (state.calendarBookingsByDate || {})[dateStr] || [];
    const todayStr = toLocalDateStr();
    const isPast = dateStr < todayStr;

    box.innerHTML = `
      <div class="panel-head" style="margin-bottom:0">
        <strong>${esc(dateStr)}</strong>
        ${!isPast ? `<button id="cal-book-date-btn" class="btn btn-primary btn-sm" type="button">Book Blood for ${esc(dateStr)}</button>` : '<span class="muted-note">Past date</span>'}
      </div>
      ${
        items.length
          ? items
              .map(
                (b) => `
            <div class="calendar-booking-item">
              <div>
                <strong>${esc(b.bloodGroup)} • ${b.unitsNeeded} unit(s)</strong>
                <div class="muted-note">${esc(b.locationLabel)} • ${new Date(b.neededBy).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} • ${esc(b.urgency)}</div>
              </div>
              <button class="btn btn-outline btn-sm" type="button" data-cal-track="${b.id}">Track</button>
            </div>`
              )
              .join('')
          : '<p class="muted-note">No blood bookings scheduled for this date yet.</p>'
      }
    `;

    document.getElementById('cal-book-date-btn')?.addEventListener('click', () => {
      const dateInput = document.getElementById('req-needed-date');
      const urgSelect = document.getElementById('req-urgency');
      if (dateInput) dateInput.value = dateStr;
      if (urgSelect) urgSelect.value = 'planned';
      syncReqDateTime({ autoAdjustTime: true });
      document.getElementById('blood-request-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    box.querySelectorAll('[data-cal-track]').forEach((btn) => {
      btn.addEventListener('click', () => {
        loadTrackingDetail(Number(btn.getAttribute('data-cal-track')));
      });
    });
  }

  async function loadTrackingList(preferredId = null) {
    const select = document.getElementById('tracking-request-select');
    const open = await window.RaktoApi.request('/requests/open');
    let mine = { requests: [] };
    if (state.user) {
      mine = await window.RaktoApi.request('/requests/mine').catch(() => ({ requests: [] }));
    }
    const merged = new Map();
    [...mine.requests, ...open.requests].forEach((r) => merged.set(r.id, r));
    const current = preferredId ? String(preferredId) : select.value;
    select.innerHTML = '';
    Array.from(merged.values()).forEach((r) => {
      select.add(new Option(`#${r.id} • ${r.blood_group} (${r.units_accepted}/${r.units_needed}) • ${r.hospital_name || r.location_label}`, r.id));
    });
    if (select.options.length > 0) {
      const targetId = current && merged.has(Number(current)) ? current : select.options[0].value;
      select.value = targetId;
      await loadTrackingDetail(Number(targetId));
    } else {
      const emptyOpt = new Option('No active requests to track yet', '');
      emptyOpt.disabled = true;
      emptyOpt.selected = true;
      select.add(emptyOpt);
      const box = document.getElementById('tracking-detail-card');
      if (box) {
        box.innerHTML = '<p class="muted-note">No active blood requests found. Publish a request on the left to track live donor responses here.</p>';
      }
    }
  }

  async function loadTrackingDetail(requestId) {
    const box = document.getElementById('tracking-detail-card');
    const select = document.getElementById('tracking-request-select');
    if (select) select.value = String(requestId);
    const t = await window.RaktoApi.request(`/requests/${requestId}/tracking`);

    box.innerHTML = `
      <div class="item-row">
        <div>
          <strong>Request #${t.id} • ${esc(t.bloodGroup)} (${t.unitsAccepted}/${t.unitsNeeded} units)</strong>
          <div class="muted-note">${esc(t.locationLabel)} • Radius ${t.currentRadiusKm} km • Status: <strong>${esc((t.status || 'open').toUpperCase())}</strong></div>
        </div>
        <span class="badge ${t.urgency === 'critical' ? 'badge-red' : ''}">${esc((t.urgency || 'urgent').toUpperCase())}</span>
      </div>
      <div class="dash-cards mt-16">
        <div class="stat-card"><small>Alerted</small><strong>${t.summary.alerted}</strong></div>
        <div class="stat-card"><small>Waiting</small><strong>${t.summary.waiting}</strong></div>
        <div class="stat-card"><small>Accepted</small><strong>${t.summary.accepted}</strong></div>
      </div>
      <h4>Accepted Donors (Contact Revealed Only After Acceptance)</h4>
      <div class="stack-list">
        ${
          t.acceptedDonors.length === 0
            ? '<p class="muted-note">Waiting for matching donors to accept...</p>'
            : t.acceptedDonors
                .map(
                  (d) => `
          <div class="item-row">
            <div>
              <strong>${esc(d.donorRef)} (${esc(d.bloodGroup)})</strong>
              ${
                d.contactRevealed
                  ? `<div style="color:var(--green);font-weight:700;">${esc(d.donorName || d.donorRef)} — ${
                      d.donorPhone
                        ? `<a href="tel:${esc(d.donorPhone)}">${esc(d.donorPhone)}</a>`
                        : '<span class="muted-note">Phone not provided</span>'
                    }</div>`
                  : `<div class="muted-note">Contact revealed only to the verified requester.</div>`
              }
              <div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                ${
                  d.donationStatus === 'confirmed'
                    ? '<span class="badge badge-green">Donation Confirmed ✓</span>'
                    : d.donationStatus === 'no_show'
                    ? '<span class="badge badge-red">No-Show</span>'
                    : d.donorConfirmedAt
                    ? '<span class="badge badge-amber">Donor Confirmed Donated — Awaiting Your Confirmation</span>'
                    : '<span class="badge">Accepted — Waiting for Donation</span>'
                }
              </div>
            </div>
            ${
              t.isOwner && d.alertId
                ? `<div style="display:flex;gap:6px;flex-wrap:wrap;">
                     <button class="btn btn-outline btn-sm" data-open-chat="${d.alertId}">Encrypted Chat</button>
                     ${
                       d.donationId && d.donationStatus === 'pending' && !d.requesterConfirmedAt
                         ? `<button class="btn btn-accept btn-sm" data-confirm-don="${d.donationId}">Confirm Donated</button>
                            <button class="btn btn-outline btn-sm" data-noshow-don="${d.donationId}">Untrust / No-Show</button>`
                         : ''
                     }
                   </div>`
                : ''
            }
          </div>`
                )
                .join('')
        }
      </div>
      ${
        t.isOwner && t.status === 'open'
          ? `<div class="danger-zone mt-16">
               <button class="btn btn-outline btn-sm" data-req-action="extend" data-req-id="${t.id}">+4h Extend</button>
               <button class="btn btn-accept btn-sm" data-req-action="fulfill" data-req-id="${t.id}">Mark Fulfilled</button>
               <button class="btn btn-danger btn-sm" data-req-action="cancel" data-req-id="${t.id}">Cancel Request</button>
             </div>`
          : ''
      }
    `;

    box.querySelectorAll('[data-open-chat]').forEach((b) => {
      b.addEventListener('click', () => openChatModal(Number(b.getAttribute('data-open-chat'))));
    });

    box.querySelectorAll('[data-confirm-don]').forEach((b) => {
      b.addEventListener('click', async () => {
        if (b.disabled) return;
        b.disabled = true;
        b.textContent = 'Confirming...';
        try {
          await window.RaktoApi.request(`/donations/${b.getAttribute('data-confirm-don')}/confirm`, {
            method: 'POST',
            body: JSON.stringify({ side: 'requester' }),
          });
          toast('Donation confirmed!', 'success');
          await loadTrackingDetail(t.id);
        } catch (err) {
          toast(err.message || 'Could not confirm donation.', 'error');
          b.disabled = false;
          b.textContent = 'Confirm Donated';
        }
      });
    });
    box.querySelectorAll('[data-noshow-don]').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!window.confirm('Mark donor as No-Show? This issues an Untrust warning (2 warnings = automatic ban).')) return;
        await window.RaktoApi.request(`/donations/${b.getAttribute('data-noshow-don')}/confirm`, {
          method: 'POST',
          body: JSON.stringify({ side: 'requester', noShow: true }),
        });
        await loadTrackingDetail(t.id);
      });
    });
    box.querySelectorAll('[data-req-action]').forEach((b) => {
      b.addEventListener('click', async () => {
        await window.RaktoApi.request(`/requests/${b.getAttribute('data-req-id')}/${b.getAttribute('data-req-action')}`, {
          method: 'POST',
          body: JSON.stringify({ extraHours: 4 }),
        });
        await Promise.all([loadTrackingList(), loadTicker()]);
      });
    });
  }

  function renderDonateBloodOpenRequests() {
    const listEl = document.getElementById('db-open-requests-list');
    if (!listEl) return;

    const bgFilter = document.getElementById('db-req-bg-filter')?.value || '';
    const compatOnly = document.getElementById('db-req-compat-only')?.checked || false;
    const myBloodGroup = state.user?.donor?.bloodGroup || state.user?.donor?.blood_group || null;

    let items = (state.openRequests || []).filter((r) => r.status === 'open');
    if (bgFilter) {
      items = items.filter((r) => r.blood_group === bgFilter);
    }
    if (compatOnly && myBloodGroup) {
      items = items.filter((r) => (COMPAT_MAP[r.blood_group] || []).includes(myBloodGroup));
    }

    if (!items.length) {
      listEl.innerHTML = '<div class="muted-note">No matching open blood requests right now.</div>';
      return;
    }

    listEl.innerHTML = items
      .map((r) => {
        const urgencyBadge =
          r.urgency === 'critical'
            ? '<span class="badge badge-red">Critical</span>'
            : r.urgency === 'urgent'
            ? '<span class="badge badge-amber">Urgent</span>'
            : '<span class="badge badge-green">Planned</span>';
        const neededLabel = r.needed_by ? new Date(r.needed_by).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : 'ASAP';
        const isCompat = myBloodGroup ? (COMPAT_MAP[r.blood_group] || []).includes(myBloodGroup) : null;
        return `
          <div class="home-req-row" data-db-row="${r.id}">
            <div class="home-req-row-main">
              <div class="hsc-bg-pill">${esc(r.blood_group)}</div>
              <div class="home-req-row-info">
                <strong>${esc(r.hospital_name || r.location_label)}</strong>
                <small>#${r.id} &bull; ${r.units_accepted ?? 0}/${r.units_needed} units &bull; Needed: ${esc(neededLabel)}</small>
                <div class="home-req-meta">
                  ${urgencyBadge}
                  ${isCompat === true ? '<span class="badge badge-green">Compatible with you</span>' : ''}
                </div>
              </div>
            </div>
            <div class="home-req-actions">
              <button class="btn btn-emerald btn-sm" type="button" data-db-donate="${r.id}">Select &amp; Donate</button>
              <button class="btn btn-outline btn-sm" type="button" data-db-track="${r.id}">Details</button>
            </div>
          </div>`;
      })
      .join('');

    listEl.querySelectorAll('[data-db-donate]').forEach((btn) => {
      btn.addEventListener('click', () => handleDonateToRequest(Number(btn.getAttribute('data-db-donate')), 'db-donate-result-banner'));
    });
    listEl.querySelectorAll('[data-db-track]').forEach((btn) => {
      btn.addEventListener('click', () => openHomeDonateModal(Number(btn.getAttribute('data-db-track'))));
    });
  }

  async function loadDonateBloodView() {
    const statusText = document.getElementById('donate-blood-status-text');
    const alertsEl = document.getElementById('db-alerts-list');
    const notifEl = document.getElementById('db-notifications-list');
    const histEl = document.getElementById('db-history-list');

    try {
      const openRes = await window.RaktoApi.request('/requests/open');
      state.openRequests = openRes.requests || [];
    } catch {
      // Keep cached openRequests
    }
    renderDonateBloodOpenRequests();

    if (!state.user) {
      if (statusText) statusText.textContent = 'Sign in to see your blood group, eligibility, and incoming alerts.';
      if (alertsEl) alertsEl.innerHTML = '<p class="muted-note">Sign in to view your active alerts and confirm donations.</p>';
      if (notifEl) notifEl.innerHTML = '';
      if (histEl) histEl.innerHTML = '';
      return;
    }

    const d = state.user.donor;
    if (statusText) {
      statusText.innerHTML = d
        ? `Blood Group: <strong>${esc(d.bloodGroup || d.blood_group || 'O+')}</strong> &bull; Availability: <strong>${esc(d.availabilityStatus || 'available')}</strong> &bull; Eligible: <strong>${d.eligibility?.eligible !== false ? 'Yes' : `Wait until ${esc(d.eligibility?.nextEligibleDate)}`}</strong>`
        : 'Complete your donor profile in My Profile & Hub to receive targeted blood alerts.';
    }

    const [{ alerts }, { donations, penalties }, { notifications }] = await Promise.all([
      window.RaktoApi.request('/donor/alerts').catch(() => ({ alerts: [] })),
      window.RaktoApi.request('/donor/history').catch(() => ({ donations: [], penalties: [] })),
      window.RaktoApi.request('/donor/notifications').catch(() => ({ notifications: [] })),
    ]);

    if (alertsEl) {
      alertsEl.innerHTML = !(alerts && alerts.length)
        ? '<p class="muted-note">No active alerts yet. Select an open blood request on the left to donate.</p>'
        : alerts
            .map(
              (a) => `
          <div class="item-row">
            <div>
              <strong>${esc((a.urgency || 'urgent').toUpperCase())} • ${esc(a.bloodGroup)} at ${esc(a.hospitalName)}</strong>
              <div class="muted-note">Status: ${esc(a.status)} • Radius ${a.radiusKm} km</div>
              ${
                a.donationId
                  ? `<div style="margin-top:4px;">${
                      a.donationStatus === 'confirmed'
                        ? '<span class="badge badge-green">Donation Confirmed ✓</span>'
                        : a.donorConfirmedAt
                        ? '<span class="badge badge-amber">Confirmed by You — Awaiting Requester</span>'
                        : '<span class="badge">Pending Donation Confirmation</span>'
                    }</div>`
                  : ''
              }
              ${
                a.requesterContact
                  ? `<div style="color:var(--green);font-weight:700;">Contact: ${esc(a.requesterContact.contactName)} (${esc(a.requesterContact.contactPhone)})</div>`
                  : ''
              }
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${
                ['sent', 'viewed'].includes(a.status)
                  ? `<button class="btn btn-accept btn-sm" data-db-alert-resp="accept" data-db-alert-id="${a.alertId}">Accept</button>
                     <button class="btn btn-outline btn-sm" data-db-alert-resp="decline" data-db-alert-id="${a.alertId}">Decline</button>`
                  : ''
              }
              ${
                a.status === 'accepted'
                  ? `<button class="btn btn-outline btn-sm" data-db-open-chat="${a.alertId}">Encrypted Chat</button>`
                  : ''
              }
              ${
                a.donationId && a.donationStatus === 'pending' && !a.donorConfirmedAt
                  ? `<button class="btn btn-primary btn-sm" data-db-confirm="${a.donationId}">Confirm I Donated</button>`
                  : ''
              }
            </div>
          </div>`
            )
            .join('');

      alertsEl.querySelectorAll('[data-db-open-chat]').forEach((b) => {
        b.addEventListener('click', () => openChatModal(Number(b.getAttribute('data-db-open-chat'))));
      });
      alertsEl.querySelectorAll('[data-db-alert-resp]').forEach((b) => {
        b.addEventListener('click', async () => {
          await window.RaktoApi.request(`/donor/alerts/${b.getAttribute('data-db-alert-id')}/respond`, {
            method: 'POST',
            body: JSON.stringify({ decision: b.getAttribute('data-db-alert-resp') }),
          });
          await loadDonateBloodView();
        });
      });
      alertsEl.querySelectorAll('[data-db-confirm]').forEach((b) => {
        b.addEventListener('click', async () => {
          if (b.disabled) return;
          b.disabled = true;
          b.textContent = 'Confirming...';
          try {
            await window.RaktoApi.request(`/donations/${b.getAttribute('data-db-confirm')}/confirm`, {
              method: 'POST',
              body: JSON.stringify({ side: 'donor' }),
            });
            toast('Donation confirmation recorded! Requester has been notified.', 'success');
            await Promise.allSettled([refreshCurrentUser(), loadDonateBloodView(), loadDonorHub()]);
          } catch (err) {
            toast(err.message || 'Could not confirm donation.', 'error');
            b.disabled = false;
            b.textContent = 'Confirm I Donated';
          }
        });
      });
    }

    if (notifEl) {
      notifEl.innerHTML = !(notifications && notifications.length)
        ? '<p class="muted-note">No notifications yet.</p>'
        : notifications
            .slice(0, 6)
            .map(
              (n) => `
          <div class="notif-card">
            <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
              <strong>${esc(n.title)}</strong>
              <span class="badge">${esc((n.channel || 'in_app').toUpperCase())}</span>
            </div>
            <pre>${esc(n.body)}</pre>
          </div>`
            )
            .join('');
    }

    if (histEl) {
      const items = [
        ...(donations || []).map(
          (dn) => `<div class="item-row"><span><strong>${esc(dn.blood_group || dn.blood_requests?.blood_group || '')}</strong> at ${esc(dn.hospital_name || dn.blood_requests?.hospitals?.name || dn.location_label || 'Hospital')}</span><span class="badge">${esc(dn.status)}</span></div>`
        ),
        ...(penalties || []).map(
          (p) => `<div class="item-row"><span><strong>Warning/Penalty:</strong> ${esc(p.type)} (${esc(p.reason)})</span><span class="badge badge-red">${esc(p.appeal_status)}</span></div>`
        ),
      ];
      histEl.innerHTML = items.length ? items.join('') : '<p class="muted-note">No past donations recorded yet.</p>';
    }
  }

  async function loadDonorHub() {
    const prompt = document.getElementById('donor-auth-prompt');
    const content = document.getElementById('donor-dashboard-content');
    if (!state.user) {
      prompt.classList.remove('hidden');
      content.classList.add('hidden');
      return;
    }
    prompt.classList.add('hidden');
    content.classList.remove('hidden');

    const d = state.user.donor || {
      bloodGroup: 'O+',
      gender: 'male',
      areaId: 1,
      areaParentId: null,
      availabilityStatus: 'available',
      lastDonationDate: '',
      quietHoursStart: '',
      quietHoursEnd: '',
      hiddenFromSearch: false,
      successfulDonations: 0,
      eligibility: { eligible: true, daysSince: null, nextEligibleDate: null },
    };
    const calcEligibility = (lastDonDate) => {
      if (!lastDonDate) return { eligible: true, daysSince: null, nextEligibleDate: null };
      const parsed = new Date(`${lastDonDate}T00:00:00`);
      if (Number.isNaN(parsed.getTime())) return { eligible: true, daysSince: null, nextEligibleDate: null };
      const daysSince = Math.max(0, Math.floor((Date.now() - parsed.getTime()) / 86400000));
      const eligible = daysSince >= 90;
      const nextDt = new Date(parsed.getTime() + 90 * 86400000);
      return { eligible, daysSince, nextEligibleDate: nextDt.toISOString().slice(0, 10) };
    };
    const formatBdDate = (isoDate) => {
      if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
      const [y, m, day] = isoDate.split('-');
      return `${day}/${m}/${y}`;
    };
    const elig = d.lastDonationDate ? calcEligibility(d.lastDonationDate) : d.eligibility;
    const effectiveStatus = !elig.eligible ? 'unavailable' : d.availabilityStatus;

    document.getElementById('donor-summary-cards').innerHTML = `
      <div class="stat-card"><small>Verification</small><strong style="color:${state.user.isVerifiedUser ? 'var(--green)' : 'var(--amber)'}">${state.user.isVerifiedUser ? '✓ Verified' : 'Pending OTP'}</strong></div>
      <div class="stat-card"><small>Eligibility</small><strong style="color:${elig.eligible ? 'var(--green)' : 'var(--amber)'}">${elig.eligible ? 'Eligible' : `Resting (${elig.daysSince}/90d)`}</strong></div>
      <div class="stat-card"><small>Blood &amp; Donations</small><strong>${esc(d.bloodGroup)} (${d.successfulDonations})</strong></div>
      <div class="stat-card"><small>Trust Warnings</small><strong style="color:${state.user.warningsCount > 0 ? 'var(--crimson)' : 'var(--green)'}">${state.user.warningsCount || 0} / 2</strong></div>
    `;

    document.getElementById('dp-name').value = state.user.name || '';
    const dpPhoneEl = document.getElementById('dp-phone');
    if (dpPhoneEl) dpPhoneEl.value = state.user.phone || '';
    document.getElementById('dp-bg').value = d.bloodGroup;
    if (d.areaParentId) {
      document.getElementById('dp-zila').value = String(d.areaParentId);
      document.getElementById('dp-zila').dispatchEvent(new Event('change'));
    }
    document.getElementById('dp-upazila').value = String(d.areaId);
    const availEl = document.getElementById('dp-availability');
    availEl.value = effectiveStatus;
    availEl.disabled = !elig.eligible;
    const lastDonInput = document.getElementById('dp-last-donation');
    const lastDonBdEl = document.getElementById('dp-last-donation-bd');
    lastDonInput.value = d.lastDonationDate || '';
    const updateLastDonHint = (val) => {
      const eInfo = calcEligibility(val);
      if (availEl) {
        if (!eInfo.eligible) {
          availEl.value = 'unavailable';
          availEl.disabled = true;
        } else {
          availEl.disabled = false;
        }
      }
      if (!lastDonBdEl) return;
      if (!val) {
        lastDonBdEl.textContent = 'Format: DD/MM/YYYY (Leave blank if never donated)';
      } else if (!eInfo.eligible) {
        lastDonBdEl.textContent = `${formatBdDate(val)} • ${eInfo.daysSince} days ago (Resting: ${90 - eInfo.daysSince}d left until ${formatBdDate(eInfo.nextEligibleDate)})`;
      } else {
        lastDonBdEl.textContent = `${formatBdDate(val)} • ${eInfo.daysSince} days ago (90+ days recovered — Eligible)`;
      }
    };
    updateLastDonHint(lastDonInput.value);
    lastDonInput.onchange = () => updateLastDonHint(lastDonInput.value);
    document.getElementById('dp-quiet-start').value = d.quietHoursStart || '';
    document.getElementById('dp-quiet-end').value = d.quietHoursEnd || '';
    document.getElementById('dp-show-phone').checked = Boolean(state.user.showPhone);
    document.getElementById('dp-show-email').checked = Boolean(state.user.showEmail);
    document.getElementById('dp-hidden-search').checked = Boolean(d.hiddenFromSearch);
    document.getElementById('dp-girls-shield-note').classList.toggle('hidden', d.gender !== 'female');

    const [{ alerts }, { donations, penalties }, { notifications }] = await Promise.all([
      window.RaktoApi.request('/donor/alerts').catch(() => ({ alerts: [] })),
      window.RaktoApi.request('/donor/history').catch(() => ({ donations: [], penalties: [] })),
      window.RaktoApi.request('/donor/notifications').catch(() => ({ notifications: [] })),
    ]);

    const alertsEl = document.getElementById('donor-alerts-list');
    alertsEl.innerHTML = !(alerts && alerts.length)
      ? '<div class="empty-state-box"><p class="muted-note">No active blood alerts in your area right now. Whenever a nearby patient needs your blood group, it will appear here.</p></div>'
      : alerts
          .map(
            (a) => `
        <div class="item-row">
          <div>
            <strong>${esc((a.urgency || 'urgent').toUpperCase())} • ${esc(a.bloodGroup)} at ${esc(a.hospitalName)}</strong>
            <div class="muted-note">Status: ${esc(a.status)} • Radius ${a.radiusKm} km</div>
            ${
              a.requesterContact
                ? `<div style="color:var(--green);font-weight:700;">Contact: ${esc(a.requesterContact.contactName)} (${esc(a.requesterContact.contactPhone)})</div>`
                : ''
            }
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${
              ['sent', 'viewed'].includes(a.status)
                ? `<button class="btn btn-accept btn-sm" data-alert-resp="accept" data-alert-id="${a.alertId}">Accept</button>
                   <button class="btn btn-outline btn-sm" data-alert-resp="decline" data-alert-id="${a.alertId}">Decline</button>`
                : ''
            }
            ${
              a.status === 'accepted'
                ? `<button class="btn btn-outline btn-sm" data-open-chat="${a.alertId}">Encrypted Chat</button>`
                : ''
            }
            ${
              a.donationId && a.donationStatus === 'pending' && !a.donorConfirmedAt
                ? `<button class="btn btn-primary btn-sm" data-donor-confirm="${a.donationId}">Confirm I Donated</button>`
                : ''
            }
          </div>
        </div>`
          )
          .join('');

    alertsEl.querySelectorAll('[data-open-chat]').forEach((b) => {
      b.addEventListener('click', () => openChatModal(Number(b.getAttribute('data-open-chat'))));
    });

    alertsEl.querySelectorAll('[data-alert-resp]').forEach((b) => {
      b.addEventListener('click', async () => {
        await window.RaktoApi.request(`/donor/alerts/${b.getAttribute('data-alert-id')}/respond`, {
          method: 'POST',
          body: JSON.stringify({ decision: b.getAttribute('data-alert-resp') }),
        });
        await loadDonorHub();
      });
    });

    alertsEl.querySelectorAll('[data-donor-confirm]').forEach((b) => {
      b.addEventListener('click', async () => {
        if (b.disabled) return;
        b.disabled = true;
        b.textContent = 'Confirming...';
        try {
          await window.RaktoApi.request(`/donations/${b.getAttribute('data-donor-confirm')}/confirm`, {
            method: 'POST',
            body: JSON.stringify({ side: 'donor' }),
          });
          toast('Donation confirmation recorded! Requester has been notified.', 'success');
          await Promise.allSettled([refreshCurrentUser(), loadDonorHub(), loadDonateBloodView()]);
        } catch (err) {
          toast(err.message || 'Could not confirm donation.', 'error');
          b.disabled = false;
          b.textContent = 'Confirm I Donated';
        }
      });
    });

    const notifEl = document.getElementById('donor-notifications-list');
    if (notifEl) {
      notifEl.innerHTML = !(notifications && notifications.length)
        ? '<div class="notif-card"><div style="display:flex;justify-content:space-between;gap:8px;align-items:center;"><strong>Automated Post-Donation Recovery Care</strong><span class="badge">STANDBY</span></div><p class="muted-note" style="margin:6px 0 0;">No health advice mails yet. After your next confirmed donation, recovery &amp; iron-rich nutrition guidance will be delivered here automatically.</p></div>'
        : notifications
            .map(
              (n) => `
          <div class="notif-card ${n.channel === 'email' && /Health|Recovery/i.test(n.title) ? 'advice' : ''}">
            <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
              <strong>${esc(n.title)}</strong>
              <span class="badge">${esc((n.channel || 'in_app').toUpperCase())}</span>
            </div>
            <pre>${esc(n.body)}</pre>
          </div>`
            )
            .join('');
    }

    const histEl = document.getElementById('donor-history-list');
    const items = [
      ...donations.map((dn) => `<div class="item-row"><span><strong>${esc(dn.blood_group)}</strong> at ${esc(dn.hospital_name || dn.location_label)}</span><span class="badge">${esc(dn.status)}</span></div>`),
      ...penalties.map((p) => `<div class="item-row"><span><strong>Warning/Penalty:</strong> ${esc(p.type)} (${esc(p.reason)})</span><span class="badge badge-red">${esc(p.appeal_status)}</span></div>`),
    ];
    histEl.innerHTML = items.length ? items.join('') : '<p class="muted-note">No donations or warnings recorded yet.</p>';
  }

  async function loadStatsView() {
    const gridEl = document.getElementById('stats-grid');
    const barsEl = document.getElementById('stats-area-bars');
    const updatedEl = document.getElementById('stats-last-updated');
    try {
      const s = await window.RaktoApi.request('/stats');
      const areas = Array.isArray(s.activeDonorsByArea) ? s.activeDonorsByArea : [];
      gridEl.innerHTML = `
        <div class="stat-card"><small>Open Requests</small><strong>${s.openRequests ?? 0}</strong><span class="stat-card-sub">Active emergency calls</span></div>
        <div class="stat-card"><small>Filled / Completed</small><strong>${s.filledRequests ?? 0}</strong><span class="stat-card-sub">Confirmed blood matches</span></div>
        <div class="stat-card"><small>Active Donors</small><strong>${s.activeDonors ?? 0}</strong><span class="stat-card-sub">Verified &amp; ready</span></div>
        <div class="stat-card"><small>Verified Hospitals</small><strong>${s.verifiedHospitals ?? 0}</strong><span class="stat-card-sub">Partnered blood banks</span></div>
        <div class="stat-card"><small>Avg Time to Accept</small><strong>${s.avgTimeToAcceptMinutes ?? 8} min</strong><span class="stat-card-sub">Median donor response</span></div>
      `;
      if (!areas.length) {
        barsEl.innerHTML = '<p class="muted-note">No regional donor counts recorded yet.</p>';
      } else {
        const maxCnt = Math.max(1, ...areas.map((a) => Number(a.donor_count) || 0));
        barsEl.innerHTML = areas
          .map(
            (a) => `
          <div class="bar-row">
            <span>${esc(a.name)}</span>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.round(((Number(a.donor_count) || 0) / maxCnt) * 100)}%"></div></div>
            <strong>${Number(a.donor_count) || 0}</strong>
          </div>`
          )
          .join('');
      }
      if (updatedEl) {
        updatedEl.textContent = `Updated ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
      }
    } catch (err) {
      gridEl.innerHTML = `<p class="muted-note">Could not load live stats: ${esc(err.message)}</p>`;
      barsEl.innerHTML = '';
      if (updatedEl) updatedEl.textContent = 'Sync unavailable';
    }
  }

  async function loadAdminView() {
    const el = document.getElementById('admin-overview-body');
    if (!state.user?.roles?.admin) {
      el.innerHTML = '<p class="muted-note">Admin role required.</p>';
      return;
    }
    const [overviewRes, accRes] = await Promise.allSettled([
      window.RaktoApi.request('/admin/overview'),
      window.RaktoApi.request('/news/accidents?includeDrafts=true'),
    ]);
    const data = overviewRes.status === 'fulfilled'
      ? overviewRes.value
      : { flaggedRequests: [], openReports: [], pendingAppeals: [], auditLogs: [] };
    const incidents = accRes.status === 'fulfilled' ? accRes.value.alerts || [] : [];
    const accError = accRes.status === 'rejected' ? accRes.reason?.message || 'Failed to load AI accident queue.' : '';

    el.innerHTML = `
      <div class="dash-cards">
        <div class="stat-card"><small>Flagged Requests</small><strong>${data.flaggedRequests.length}</strong></div>
        <div class="stat-card"><small>Open Reports</small><strong>${data.openReports.length}</strong></div>
        <div class="stat-card"><small>Pending Appeals</small><strong>${data.pendingAppeals.length}</strong></div>
        <div class="stat-card"><small>AI Accident Queue</small><strong>${incidents.length}</strong></div>
      </div>

      <div class="admin-accident-head">
        <div>
          <h3>AI-Detected Accident Broadcast Queue</h3>
          <small class="muted-note">Google News RSS + Cloudflare Workers AI drafts. Automatic alerts remain labelled AI-Detected &amp; Unverified until confirmed.</small>
        </div>
        <button id="admin-scan-accidents-btn" class="btn btn-primary btn-sm" type="button">Scan News Now (AI)</button>
      </div>
      <div id="admin-accident-list" class="stack-list" style="margin-bottom:18px;">
        ${
          incidents.length
            ? incidents
                .map((inc) => {
                  const statusBadge =
                    inc.broadcastStatus === 'approved'
                      ? inc.verificationStatus === 'verified'
                        ? '<span class="badge badge-emerald">VERIFIED &amp; APPROVED</span>'
                        : '<span class="badge badge-amber">APPROVED (AI UNVERIFIED)</span>'
                      : inc.broadcastStatus === 'rejected'
                        ? '<span class="badge">REJECTED</span>'
                        : '<span class="badge badge-red">DRAFT (NEEDS REVIEW)</span>';
                  return `
                    <div class="item-row admin-accident-row">
                      <div class="admin-accident-info">
                        <div class="accident-badge-group">
                          <span class="badge badge-red">${esc(String(inc.severity || 'urgent').toUpperCase())}</span>
                          ${statusBadge}
                          <small class="muted-note">AI Conf: ${Math.round((inc.aiConfidence || 0) * 100)}%</small>
                        </div>
                        <strong>${esc(inc.title)}</strong>
                        <small class="muted-note">${esc(inc.location || 'Bangladesh')} • ${esc(inc.hospital?.name || 'No hospital matched')}</small>
                        ${inc.summaryEn ? `<small>${esc(inc.summaryEn)}</small>` : ''}
                      </div>
                      <div class="admin-accident-actions">
                        ${inc.broadcastStatus !== 'approved' ? `<button type="button" class="btn btn-outline btn-sm" data-acc-review="${esc(inc.id)}" data-acc-decision="approve">Approve</button>` : ''}
                        ${inc.verificationStatus !== 'verified' ? `<button type="button" class="btn btn-emerald btn-sm" data-acc-review="${esc(inc.id)}" data-acc-decision="verify">Verify &amp; Approve</button>` : ''}
                        ${inc.broadcastStatus !== 'rejected' ? `<button type="button" class="btn btn-outline btn-sm" data-acc-review="${esc(inc.id)}" data-acc-decision="reject">Reject</button>` : ''}
                      </div>
                    </div>
                  `;
                })
                .join('')
            : accError
              ? `<p class="muted-note" style="color:var(--crimson);">${esc(accError)}</p>`
              : '<p class="muted-note">No AI-detected accident drafts in queue. Click "Scan News Now (AI)" to fetch latest Bangladesh accident news.</p>'
        }
      </div>

      <h3>Recent Audit Log (IP Masked, Append-Only)</h3>
      <div class="stack-list">
        ${data.auditLogs
          .slice(0, 12)
          .map((l) => `<div class="item-row"><span><code>${esc(l.action)}</code> on ${esc(l.entity_type)} #${l.entity_id ?? '-'}</span><small class="muted-note">${esc(l.ip_masked || '')} • ${esc(l.created_at)}</small></div>`)
          .join('')}
      </div>
    `;

    document.getElementById('admin-scan-accidents-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Scanning...';
      try {
        const res = await window.RaktoApi.request('/news/accidents/scan?refresh=true', { method: 'POST' });
        toast(`AI scan complete: ${res.inserted || 0} new draft(s) created.`, 'success');
        await Promise.allSettled([loadAdminView(), loadTicker()]);
      } catch (err) {
        toast(err.message || 'Accident scan failed', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Scan News Now (AI)';
      }
    });

    el.querySelectorAll('[data-acc-review]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-acc-review');
        const decision = btn.getAttribute('data-acc-decision');
        btn.disabled = true;
        try {
          await window.RaktoApi.request(`/news/accidents/${encodeURIComponent(id)}/review`, {
            method: 'POST',
            body: JSON.stringify({ decision }),
          });
          toast(`Incident ${decision}d.`, 'success');
          await Promise.allSettled([loadAdminView(), loadTicker()]);
        } catch (err) {
          toast(err.message || 'Review failed', 'error');
          btn.disabled = false;
        }
      });
    });
  }

  async function checkHashRoute() {
    const hash = window.location.hash || '';
    if (hash.startsWith('#alert/')) {
      const token = hash.slice(7);
      const card = document.getElementById('one-tap-alert-card');
      switchView('one-tap-alert');
      try {
        const a = await window.RaktoApi.request(`/alerts/token/${encodeURIComponent(token)}`);
        card.innerHTML = `
          <span class="badge badge-red">${esc((a.urgency || 'urgent').toUpperCase())}</span>
          <h2>${esc(a.bloodGroup)} Blood Needed</h2>
          <p><strong>${esc(a.hospitalName)}</strong> • ~${a.distanceKm} km from you</p>
          <p class="muted-note">Units remaining: ${a.unitsRemaining} • Status: ${esc(a.status)}</p>
          ${
            a.requesterContact
              ? `<div class="privacy-banner"><strong>Contact Revealed:</strong> ${esc(a.requesterContact.contactName)} (${esc(a.requesterContact.contactPhone)})</div>`
              : `<div style="display:grid;gap:10px;margin-top:16px;">
                   <button id="onetap-accept" class="btn btn-accept btn-lg" type="button">ACCEPT &amp; SHARE CONTACT</button>
                   <button id="onetap-decline" class="btn btn-outline" type="button">Decline (No Penalty)</button>
                 </div>
                 <p class="muted-note mt-16">Your name and phone remain hidden unless you tap Accept.</p>`
          }
        `;
        document.getElementById('onetap-accept')?.addEventListener('click', async () => {
          await window.RaktoApi.request(`/alerts/token/${encodeURIComponent(token)}/respond`, {
            method: 'POST',
            body: JSON.stringify({ decision: 'accept' }),
          });
          checkHashRoute();
        });
        document.getElementById('onetap-decline')?.addEventListener('click', async () => {
          await window.RaktoApi.request(`/alerts/token/${encodeURIComponent(token)}/respond`, {
            method: 'POST',
            body: JSON.stringify({ decision: 'decline' }),
          });
          checkHashRoute();
        });
      } catch (err) {
        card.innerHTML = `<p class="muted-note">${esc(err.message)}</p>`;
      }
    }
  }

  function wireEvents() {
    document.getElementById('gate-verify-btn').addEventListener('click', handleGateVerify);
    document.getElementById('gate-guest-btn')?.addEventListener('click', handleGuestEnter);
    document.getElementById('gate-fallback-btn')?.addEventListener('click', async () => {
      const checkbox = document.getElementById('gate-terms-checkbox');
      const statusEl = document.getElementById('gate-status');
      if (!checkbox.checked) {
        statusEl.textContent = 'Please check the Terms & Conditions box first.';
        statusEl.style.color = 'var(--crimson)';
        return;
      }
      const [lat, lng] = document.getElementById('gate-fallback-zila').value.split(',').map(Number);
      try {
        const data = await window.RaktoApi.request('/access/verify-location', {
          method: 'POST',
          body: JSON.stringify({ lat, lng, acceptedTerms: true, termsVersion: state.termsVersion }),
        });
        window.RaktoApi.setAccessToken(data.accessToken);
        const center = data?.fuzzedCenter || { lat: 23.8103, lng: 90.4125 };
        state.verifiedCenter = { lat: center.lat, lng: center.lng, areaLabel: data.verifiedArea?.name || 'Verified' };
        state.searchCenter = { lat: center.lat, lng: center.lng };
        document.getElementById('access-gate-overlay').classList.add('hidden');
        showVerifiedPill(state.verifiedCenter.areaLabel);
        await bootstrapApp();
      } catch (err) {
        statusEl.textContent = err.message;
        statusEl.style.color = 'var(--crimson)';
      }
    });
    document.addEventListener('roktohelp:gate-required', () => {
      document.getElementById('access-gate-overlay').classList.remove('hidden');
    });

    const toggleLang = () => applyLanguage(state.lang === 'en' ? 'bn' : 'en');
    document.getElementById('lang-toggle-btn').addEventListener('click', toggleLang);
    document.getElementById('gate-lang-btn').addEventListener('click', toggleLang);

    const themeBtn = document.getElementById('theme-toggle-btn');
    themeBtn.addEventListener('click', () => {
      const isDark = document.body.classList.toggle('dark-duty');
      themeBtn.setAttribute('aria-checked', String(isDark));
    });

    document.getElementById('topbar-profile-btn')?.addEventListener('click', () => {
      switchView('donor');
    });

    document.getElementById('req-details-close-btn')?.addEventListener('click', () => {
      document.getElementById('request-details-modal')?.classList.add('hidden');
    });
    document.getElementById('request-details-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'request-details-modal') {
        e.currentTarget.classList.add('hidden');
      }
    });

    const hamburgerBtn = document.getElementById('nav-hamburger-btn');
    const mobileDrawer = document.getElementById('mobile-nav-drawer');
    const closeMobileDrawer = () => {
      if (mobileDrawer && !mobileDrawer.classList.contains('hidden')) {
        mobileDrawer.classList.add('hidden');
        hamburgerBtn?.setAttribute('aria-expanded', 'false');
      }
    };
    hamburgerBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = mobileDrawer?.classList.contains('hidden');
      mobileDrawer?.classList.toggle('hidden', !willOpen);
      hamburgerBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });
    document.addEventListener('click', (e) => {
      if (mobileDrawer && !mobileDrawer.classList.contains('hidden')) {
        if (!mobileDrawer.contains(e.target) && !hamburgerBtn?.contains(e.target)) {
          closeMobileDrawer();
        }
      }
    });

    document.querySelectorAll('[data-nav]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        const v = el.getAttribute('data-nav');
        if (v === 'home') switchView('search');
        else switchView(v);
        closeMobileDrawer();
      });
    });

    // Hero CTAs
    document.getElementById('hero-need-blood-btn')?.addEventListener('click', () => switchView('request'));
    document.getElementById('hero-see-all-btn')?.addEventListener('click', () => switchView('request'));
    document.getElementById('hero-want-donate-btn')?.addEventListener('click', () => {
      if (state.user) {
        switchView('donor');
      } else {
        document.getElementById('auth-modal').classList.remove('hidden');
        document.querySelector('.auth-tab[data-auth-tab="register"]')?.click();
      }
    });
    document.getElementById('realtime-notif-close-btn')?.addEventListener('click', () => {
      document.getElementById('realtime-notif-bar')?.classList.add('hidden');
    });

    document.getElementById('donate-blood-refresh-btn')?.addEventListener('click', loadDonateBloodView);
    document.getElementById('donate-blood-profile-btn')?.addEventListener('click', () => switchView('donor'));
    document.getElementById('db-req-bg-filter')?.addEventListener('change', renderDonateBloodOpenRequests);
    document.getElementById('db-req-compat-only')?.addEventListener('change', (e) => {
      const myBg = state.user?.donor?.bloodGroup || state.user?.donor?.blood_group;
      if (e.target.checked && !myBg) {
        e.target.checked = false;
        toast('Sign in as a donor to filter by your blood group compatibility.', 'info');
        return;
      }
      renderDonateBloodOpenRequests();
    });

    document.getElementById('home-req-bg-filter')?.addEventListener('change', renderHomeDonateRequests);
    document.getElementById('home-req-compat-only')?.addEventListener('change', (e) => {
      const myBg = state.user?.donor?.bloodGroup || state.user?.donor?.blood_group;
      if (e.target.checked && !myBg) {
        e.target.checked = false;
        toast('Sign in as a donor to filter by your blood group compatibility.', 'info');
        return;
      }
      renderHomeDonateRequests();
    });

    // Terms modal
    document.getElementById('open-terms-modal-btn')?.addEventListener('click', () => {
      renderTermsContent();
      document.getElementById('terms-modal').classList.remove('hidden');
    });
    document.getElementById('terms-close-btn')?.addEventListener('click', () => {
      document.getElementById('terms-modal').classList.add('hidden');
    });

    // Search controls
    const radiusSlider = document.getElementById('search-radius');
    radiusSlider.addEventListener('input', () => {
      const r = Math.min(25, Math.max(1, Number(radiusSlider.value) || 5));
      document.getElementById('radius-value-label').textContent = `${r} km`;
      window.RaktoMap.renderHospitals(state.hospitals, state.searchCenter, r);
    });
    radiusSlider.addEventListener('change', runDonorSearch);
    document.getElementById('run-search-btn').addEventListener('click', runDonorSearch);

    document.getElementById('search-hospital').addEventListener('change', (e) => {
      const h = state.hospitals.find((x) => String(x.id) === e.target.value);
      if (h) {
        document.getElementById('search-hospital-text').value = h.name;
        state.searchCenter = { lat: h.lat, lng: h.lng };
        window.RaktoMap.focusArea(h.lat, h.lng, h.name);
      }
      runDonorSearch();
    });

    document.getElementById('search-hospital-text').addEventListener('change', (e) => {
      const q = e.target.value.trim().toLowerCase();
      if (!q) return;
      const match = state.hospitals.find((h) => h.name.toLowerCase().includes(q) || (h.name_bn && h.name_bn.includes(q)));
      if (match) {
        document.getElementById('search-hospital').value = String(match.id);
        state.searchCenter = { lat: match.lat, lng: match.lng };
        window.RaktoMap.focusArea(match.lat, match.lng, match.name);
        runDonorSearch();
      }
    });

    document.getElementById('search-upazila').addEventListener('change', (e) => {
      const areaId = Number(e.target.value);
      const area = state.areas.find((a) => a.id === areaId);
      if (area) {
        document.getElementById('search-hospital').value = '';
        document.getElementById('search-hospital-text').value = '';
        state.searchCenter = { lat: area.latitude, lng: area.longitude };
        window.RaktoMap.focusArea(area.latitude, area.longitude, area.name);
        runDonorSearch();
      }
    });

    document.getElementById('use-gps-center-btn').addEventListener('click', () => {
      document.getElementById('search-hospital').value = '';
      document.getElementById('search-hospital-text').value = '';
      if (state.verifiedCenter) {
        state.searchCenter = { lat: state.verifiedCenter.lat, lng: state.verifiedCenter.lng };
        window.RaktoMap.focusArea(state.verifiedCenter.lat, state.verifiedCenter.lng, 'My Verified GPS');
      }
      runDonorSearch();
    });

    document.getElementById('jump-to-request-btn').addEventListener('click', () => {
      const h = document.getElementById('search-hospital').value;
      if (h) {
        document.getElementById('req-hospital').value = h;
        syncReqHospitalDisplay();
      }
      const bg = document.getElementById('search-blood-group').value;
      if (bg) {
        const reqBg = document.getElementById('req-blood-group');
        reqBg.value = bg;
        reqBg.dispatchEvent(new Event('change'));
      }
      switchView('request');
    });

    document.getElementById('search-signin-btn')?.addEventListener('click', () => {
      document.getElementById('auth-modal').classList.remove('hidden');
    });

    // Free-text request parser
    document.getElementById('parse-text-btn').addEventListener('click', async () => {
      const text = document.getElementById('free-text-input').value;
      const out = await window.RaktoApi.request('/requests/parse-text', {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
      const p = out.parsed || {};
      if (p.bloodGroup) {
        const reqBg = document.getElementById('req-blood-group');
        reqBg.value = p.bloodGroup;
        reqBg.dispatchEvent(new Event('change'));
      }
      if (p.unitsNeeded) document.getElementById('req-units').value = p.unitsNeeded;
      if (p.urgency) document.getElementById('req-urgency').value = p.urgency;
      if (p.hospitalId) {
        document.getElementById('req-hospital').value = String(p.hospitalId);
        syncReqHospitalDisplay();
      }
      if (p.contactPhone) document.getElementById('req-contact-phone').value = p.contactPhone;
      if (p.note) document.getElementById('req-note').value = p.note;
      document.getElementById('parse-status').textContent = `Parsed (${out.source}). Please confirm fields below.`;
    });

    // Guest OTP (Email only)
    document.getElementById('guest-send-otp-btn').addEventListener('click', async () => {
      const target = document.getElementById('guest-otp-target').value.trim();
      const prev = document.getElementById('guest-otp-preview');
      try {
        const res = await window.RaktoApi.request('/auth/otp/send', {
          method: 'POST',
          body: JSON.stringify({ target, purpose: 'guest_request' }),
        });
        if (res.devOtpPreview) {
          prev.textContent = `Dev OTP preview: ${res.devOtpPreview}`;
          prev.classList.remove('hidden');
        } else if (res.emailDelivery?.sent) {
          prev.textContent = `✓ Verification code sent to ${res.targetMasked || target}. Check your inbox.`;
          prev.classList.remove('hidden');
        } else {
          prev.textContent = `OTP generated for ${res.targetMasked || target}.`;
          prev.classList.remove('hidden');
        }
      } catch (err) {
        toast(err.message || 'Could not send email OTP.', 'error');
      }
    });
    document.getElementById('guest-verify-otp-btn').addEventListener('click', async () => {
      const target = document.getElementById('guest-otp-target').value;
      const code = document.getElementById('guest-otp-code').value;
      const res = await window.RaktoApi.request('/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify({ target, code, purpose: 'guest_request' }),
      });
      window.RaktoApi.setGuestOtpToken(res.guestOtpToken);
      document.getElementById('guest-otp-preview').textContent = '✓ Guest contact verified for request submission.';
      document.getElementById('guest-otp-preview').classList.remove('hidden');
    });

    // Publish Blood Request
    const reqDateEl = document.getElementById('req-needed-date');
    if (reqDateEl) reqDateEl.min = new Date().toISOString().slice(0, 10);

    document.getElementById('cal-prev-btn')?.addEventListener('click', () => {
      const [y, m] = state.calendarMonth.split('-').map(Number);
      const prev = new Date(y, m - 2, 1);
      state.calendarMonth = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
      loadBookingCalendar();
    });
    document.getElementById('cal-next-btn')?.addEventListener('click', () => {
      const [y, m] = state.calendarMonth.split('-').map(Number);
      const next = new Date(y, m, 1);
      state.calendarMonth = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
      loadBookingCalendar();
    });
    document.getElementById('cal-today-btn')?.addEventListener('click', () => {
      const now = new Date();
      state.calendarMonth = now.toISOString().slice(0, 7);
      state.calendarSelectedDate = now.toISOString().slice(0, 10);
      loadBookingCalendar();
    });

    document.getElementById('blood-request-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msgEl = document.getElementById('req-form-msg');
      msgEl.textContent = '';
      try {
        const reqHospEl = document.getElementById('req-hospital');
        const reqHospTextEl = document.getElementById('req-hospital-text');
        if (!reqHospEl.value && reqHospTextEl?.value.trim()) {
          const q = reqHospTextEl.value.trim().toLowerCase();
          const match = state.hospitals.find(
            (h) => h.name.toLowerCase() === q || h.name.toLowerCase().includes(q) || (h.name_bn && h.name_bn.includes(q))
          );
          if (match) {
            reqHospEl.value = String(match.id);
            syncReqHospitalDisplay();
          }
        }
        const hospitalId = Number(reqHospEl.value);
        if (!hospitalId) {
          msgEl.textContent = 'Please search and select a hospital from the list.';
          msgEl.style.color = 'var(--crimson)';
          reqHospTextEl?.focus();
          return;
        }

        const dateVal = document.getElementById('req-needed-date')?.value;
        const timeVal = document.getElementById('req-needed-time')?.value || '10:00';
        const neededBy = dateVal ? new Date(`${dateVal}T${timeVal}`).toISOString() : undefined;

        const res = await window.RaktoApi.request('/requests', {
          method: 'POST',
          body: JSON.stringify({
            bloodGroup: document.getElementById('req-blood-group').value,
            unitsNeeded: Number(document.getElementById('req-units').value),
            urgency: document.getElementById('req-urgency').value,
            neededBy,
            alertMode: document.getElementById('req-alert-mode').value,
            hospitalId,
            contactName: document.getElementById('req-contact-name').value,
            contactPhone: document.getElementById('req-contact-phone').value,
            note: document.getElementById('req-note').value,
          }),
        });
        msgEl.textContent = `Request #${res.request.id} published! Alerted ${res.alertsDispatched.length} eligible donor(s).`;
        msgEl.style.color = 'var(--green)';
        if (dateVal) {
          state.calendarMonth = dateVal.slice(0, 7);
          state.calendarSelectedDate = dateVal;
        }
        await Promise.all([loadTicker(), loadTrackingList(), loadBookingCalendar()]);
        await loadTrackingDetail(res.request.id);
      } catch (err) {
        msgEl.textContent = err.message;
        msgEl.style.color = 'var(--crimson)';
      }
    });

    document.getElementById('tracking-request-select').addEventListener('change', (e) => {
      if (e.target.value) loadTrackingDetail(Number(e.target.value));
    });
    document.getElementById('refresh-tracking-btn').addEventListener('click', loadTrackingList);
    document.getElementById('refresh-leaderboard-btn')?.addEventListener('click', loadLeaderboard);
    document.getElementById('refresh-stats-btn').addEventListener('click', loadStatsView);
    const toggleReviewBtn = document.getElementById('toggle-review-form-btn');
    const demoReviewForm = document.getElementById('demo-review-form');
    if (toggleReviewBtn && demoReviewForm) {
      toggleReviewBtn.addEventListener('click', () => {
        demoReviewForm.classList.toggle('hidden');
      });
      demoReviewForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = document.getElementById('demo-review-name')?.value.trim();
        const area = document.getElementById('demo-review-area')?.value.trim();
        const role = document.getElementById('demo-review-role')?.value || 'রক্তগ্রহীতা';
        const bg = document.getElementById('demo-review-bg')?.value || 'O+';
        const text = document.getElementById('demo-review-text')?.value.trim();
        const grid = document.getElementById('pulse-reviews-grid');
        if (!name || !area || !text || !grid) return;

        const card = document.createElement('article');
        card.className = 'review-card animate-float-in';
        card.innerHTML = `
          <div class="review-card-top">
            <div>
              <strong>${esc(name)}</strong>
              <div class="muted-note review-meta">${esc(area)} &bull; ${esc(role)}</div>
            </div>
            <span class="tag ${role.includes('রক্তদাতা') ? 'tag-green' : 'tag-red'}">${esc(bg)}</span>
          </div>
          <div class="review-stars" aria-label="5 stars">&#9733;&#9733;&#9733;&#9733;&#9733;</div>
          <p class="review-text">&ldquo;${esc(text)}&rdquo;</p>
          <div class="review-date muted-note">এইমাত্র</div>
        `;
        grid.prepend(card);
        demoReviewForm.reset();
        demoReviewForm.classList.add('hidden');
        toast('Preview review added to the showcase!', 'success');
      });
    }
    document.getElementById('refresh-admin-btn').addEventListener('click', loadAdminView);

    // Profile & Privacy Settings form
    document.getElementById('donor-privacy-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msgEl = document.getElementById('dp-save-msg');
      try {
        const areaId = Number(document.getElementById('dp-upazila').value);
        const rawProfilePhone = document.getElementById('dp-phone')?.value || '';
        const normalizedProfilePhone = normalizeBangladeshPhone(rawProfilePhone);
        if (!normalizedProfilePhone) {
          throw new Error('Please enter a valid Bangladeshi phone number (01XXXXXXXXX).');
        }
        const { user } = await window.RaktoApi.request('/me/profile', {
          method: 'PATCH',
          body: JSON.stringify({
            name: document.getElementById('dp-name').value,
            phone: normalizedProfilePhone,
            bloodGroup: document.getElementById('dp-bg').value,
            areaId,
            availabilityStatus: document.getElementById('dp-availability').value,
            lastDonationDate: document.getElementById('dp-last-donation').value || null,
            quietHoursStart: document.getElementById('dp-quiet-start').value || null,
            quietHoursEnd: document.getElementById('dp-quiet-end').value || null,
            showPhone: document.getElementById('dp-show-phone').checked,
            showEmail: document.getElementById('dp-show-email').checked,
            hiddenFromSearch: document.getElementById('dp-hidden-search').checked,
          }),
        });
        state.user = user;
        msgEl.textContent = '✓ Profile, location & privacy settings saved!';
        msgEl.style.color = 'var(--green)';
        if (user.donor?.latFuzzed && user.donor?.lngFuzzed) {
          window.RaktoMap.focusArea(user.donor.latFuzzed, user.donor.lngFuzzed, user.donor.areaName);
        }
        await loadDonorHub();
      } catch (err) {
        msgEl.textContent = err.message;
        msgEl.style.color = 'var(--crimson)';
      }
    });

    document.getElementById('logout-all-btn').addEventListener('click', async () => {
      await window.RaktoApi.request('/auth/logout-all', { method: 'POST' });
      window.RaktoApi.setAuthToken('');
      await refreshCurrentUser();
      loadDonorHub();
    });

    document.getElementById('delete-account-btn').addEventListener('click', async () => {
      if (!window.confirm('Permanently delete and anonymize all your personal details?')) return;
      await window.RaktoApi.request('/me', { method: 'DELETE' });
      window.RaktoApi.setAuthToken('');
      await refreshCurrentUser();
      loadDonorHub();
    });

    // Auth Modal
    const modal = document.getElementById('auth-modal');
    const ensureRegAreas = async () => {
      const regBibhag = document.getElementById('reg-bibhag');
      const regZila = document.getElementById('reg-zila');
      const regArea = document.getElementById('reg-area');
      if (!regBibhag || (regBibhag.options.length > 0 && regZila?.options.length > 0 && regArea?.options.length > 0)) {
        return;
      }
      if (!state.areas || !state.areas.length) {
        const fallbackAreas = await fetch('/data/areas.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
        const staticAreas = Array.isArray(fallbackAreas) ? fallbackAreas : fallbackAreas.areas || [];
        if (staticAreas.length) state.areas = staticAreas;
      }
      populateBibhagZilaArea(regBibhag, regZila, regArea);
    };

    const openAuth = async () => {
      if (state.user) {
        if (window.RaktoSupabase?.isSupabaseMode()) {
          await window.RaktoSupabase.signOut();
        }
        window.RaktoApi.setAuthToken('');
        refreshCurrentUser();
        loadDonorHub();
        return;
      }
      modal.classList.remove('hidden');
      ensureRegAreas();
    };
    document.getElementById('auth-open-btn').addEventListener('click', openAuth);
    document.getElementById('donor-login-cta').addEventListener('click', () => {
      modal.classList.remove('hidden');
      ensureRegAreas();
    });
    document.getElementById('auth-close-btn').addEventListener('click', () => modal.classList.add('hidden'));

    document.querySelectorAll('.auth-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.auth-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        const mode = tab.getAttribute('data-auth-tab');
        document.getElementById('login-form').classList.toggle('hidden', mode !== 'login');
        document.getElementById('register-form').classList.toggle('hidden', mode !== 'register');
        document.getElementById('register-otp-verify').classList.add('hidden');
        document.getElementById('forgot-password-form')?.classList.add('hidden');
        document.getElementById('reset-password-form')?.classList.add('hidden');
        document.getElementById('auth-msg').textContent = '';
        if (mode === 'register') ensureRegAreas();
      });
    });

    document.getElementById('forgot-password-link')?.addEventListener('click', () => {
      document.getElementById('login-form').classList.add('hidden');
      document.getElementById('forgot-password-form')?.classList.remove('hidden');
      document.getElementById('auth-msg').textContent = '';
    });

    document.getElementById('back-to-login-btn')?.addEventListener('click', () => {
      document.getElementById('forgot-password-form')?.classList.add('hidden');
      document.getElementById('login-form').classList.remove('hidden');
      document.getElementById('auth-msg').textContent = '';
    });

    document.getElementById('forgot-password-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = document.getElementById('auth-msg');
      msg.textContent = '';
      const email = document.getElementById('forgot-email').value.trim();
      try {
        if (window.RaktoSupabase?.isSupabaseMode()) {
          await window.RaktoSupabase.sendPasswordReset(email);
          msg.textContent = 'Password reset link sent! Check your email inbox.';
          msg.style.color = 'var(--emerald)';
        } else {
          msg.textContent = 'Password reset via email is active in Supabase production mode.';
          msg.style.color = 'var(--amber)';
        }
      } catch (err) {
        msg.textContent = err.message;
        msg.style.color = 'var(--crimson)';
      }
    });

    document.getElementById('reset-password-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = document.getElementById('auth-msg');
      msg.textContent = '';
      const newPassword = document.getElementById('reset-new-password').value;
      try {
        if (window.RaktoSupabase?.isSupabaseMode()) {
          await window.RaktoSupabase.updatePassword(newPassword);
          msg.textContent = 'Password updated! You can now sign in.';
          msg.style.color = 'var(--emerald)';
          document.getElementById('reset-password-form').classList.add('hidden');
          document.getElementById('login-form').classList.remove('hidden');
        }
      } catch (err) {
        msg.textContent = err.message;
        msg.style.color = 'var(--crimson)';
      }
    });

    if (window.RaktoSupabase?.isSupabaseMode()) {
      window.RaktoSupabase.initAuthListener({
        onPasswordRecovery: () => {
          modal.classList.remove('hidden');
          document.getElementById('login-form').classList.add('hidden');
          document.getElementById('register-form').classList.add('hidden');
          document.getElementById('forgot-password-form')?.classList.add('hidden');
          document.getElementById('reset-password-form')?.classList.remove('hidden');
        },
      });
    }

    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = document.getElementById('auth-msg');
      msg.textContent = '';
      try {
        const res = await window.RaktoApi.request('/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            identifier: document.getElementById('login-identifier').value.trim(),
            password: document.getElementById('login-password').value,
          }),
        });
        window.RaktoApi.setAuthToken(res.token);
        state.user = res.user;
        if (window.RaktoSupabase?.isSupabaseMode() && state.user?.id) {
          window.RaktoSupabase.subscribeToNotifications(state.user.id, () => loadDonorHub());
        }
        updateAuthUi();
        modal.classList.add('hidden');
        await Promise.all([runDonorSearch(), loadDonorHub()]);
      } catch (err) {
        msg.textContent = err.message;
        msg.style.color = 'var(--crimson)';
      }
    });

    let pendingRegTarget = '';
    let pendingRegDonorProfile = null;
    const OTP_COOLDOWN_SEC = 60;
    const OTP_MAX_RESENDS = 2;
    let otpTimerId = null;

    function getOtpRateState(email) {
      try {
        const raw = sessionStorage.getItem(`roktohelp_otp_limit_${email}`);
        return raw ? JSON.parse(raw) : { count: 0, nextAllowedAt: 0 };
      } catch (_) {
        return { count: 0, nextAllowedAt: 0 };
      }
    }

    function setOtpRateState(email, nextState) {
      try {
        sessionStorage.setItem(`roktohelp_otp_limit_${email}`, JSON.stringify(nextState));
      } catch (_) {}
    }

    function updateResendButtonTimer(email) {
      const btn = document.getElementById('reg-otp-resend-btn');
      if (!btn) return;
      if (otpTimerId) {
        clearInterval(otpTimerId);
        otpTimerId = null;
      }

      const tick = () => {
        const rate = getOtpRateState(email);
        if (rate.count >= OTP_MAX_RESENDS) {
          btn.disabled = true;
          btn.textContent = 'Resend Limit Reached';
          if (otpTimerId) {
            clearInterval(otpTimerId);
            otpTimerId = null;
          }
          return;
        }
        const remaining = Math.ceil((rate.nextAllowedAt - Date.now()) / 1000);
        if (remaining > 0) {
          btn.disabled = true;
          btn.textContent = `Resend OTP (${remaining}s)`;
        } else {
          btn.disabled = false;
          btn.textContent = `Resend OTP (${OTP_MAX_RESENDS - rate.count} left)`;
          if (otpTimerId) {
            clearInterval(otpTimerId);
            otpTimerId = null;
          }
        }
      };

      tick();
      otpTimerId = setInterval(tick, 1000);
    }
    const regPhoneInput = document.getElementById('reg-phone');
    const regSmsNotice = document.getElementById('reg-sms-notice');
    const showSmsNotice = () => {
      regSmsNotice?.classList.remove('hidden');
    };
    regPhoneInput?.addEventListener('input', () => {
      if (regPhoneInput.value.trim().length > 0) {
        showSmsNotice();
      } else {
        regSmsNotice?.classList.add('hidden');
      }
    });
    document.getElementById('reg-phone-verify-btn')?.addEventListener('click', () => {
      showSmsNotice();
      toast('SMS verification is under work and will be updated soon. Email verification is active.', 'info');
    });

    let regSubmitting = false;
    const knownExistingEmails = new Set();
    const regEmailInput = document.getElementById('reg-email');
    const regEmailExistsWarn = document.getElementById('reg-email-exists-warn');
    const regSubmitBtn = document.getElementById('reg-submit-btn');

    const setEmailExistsWarning = (exists, email = '') => {
      if (exists && email) knownExistingEmails.add(email);
      if (regEmailExistsWarn) regEmailExistsWarn.classList.toggle('hidden', !exists);
      if (regSubmitBtn && !regSubmitting) {
        regSubmitBtn.disabled = Boolean(exists);
      }
    };

    regEmailInput?.addEventListener('input', () => {
      const normalized = regEmailInput.value.trim().toLowerCase();
      setEmailExistsWarning(Boolean(normalized && knownExistingEmails.has(normalized)), normalized);
    });

    regEmailInput?.addEventListener('blur', async () => {
      const normalized = regEmailInput.value.trim().toLowerCase();
      if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return;
      if (knownExistingEmails.has(normalized)) {
        setEmailExistsWarning(true, normalized);
        return;
      }
      if (window.RaktoSupabase?.isSupabaseMode() && typeof window.RaktoSupabase.checkEmailExists === 'function') {
        const exists = await window.RaktoSupabase.checkEmailExists(normalized);
        if (regEmailInput.value.trim().toLowerCase() === normalized && exists) {
          setEmailExistsWarning(true, normalized);
        }
      }
    });

    document.getElementById('reg-switch-signin-btn')?.addEventListener('click', () => {
      const email = regEmailInput?.value.trim().toLowerCase() || '';
      const loginTab = document.querySelector('.auth-tab[data-auth-tab="login"]');
      loginTab?.click();
      const loginInput = document.getElementById('login-identifier');
      if (loginInput && email) loginInput.value = email;
      document.getElementById('login-password')?.focus();
    });

    document.getElementById('register-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (regSubmitting) return;
      const emailVal = (regEmailInput?.value || '').trim().toLowerCase();
      if (emailVal && knownExistingEmails.has(emailVal)) {
        setEmailExistsWarning(true, emailVal);
        const msgEl = document.getElementById('auth-msg');
        msgEl.textContent = 'An account with this email already exists. Please Sign In instead.';
        msgEl.style.color = 'var(--crimson)';
        return;
      }
      regSubmitting = true;
      const msg = document.getElementById('auth-msg');
      const submitBtn = document.getElementById('reg-submit-btn') || e.target.querySelector('button[type="submit"]');
      const originalBtnText = submitBtn ? submitBtn.textContent : '';
      msg.textContent = '';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Creating Account & Sending Verification...';
      }
      try {
        await ensureRegAreas();
        const email = document.getElementById('reg-email').value;
        const rawPhone = document.getElementById('reg-phone').value;
        const phone = normalizeBangladeshPhone(rawPhone);
        const hideContact = Boolean(document.getElementById('reg-hide-contact')?.checked);
        if (!email.trim()) {
          throw new Error('Email is mandatory for verification.');
        }
        if (!phone) {
          throw new Error('A valid Bangladeshi phone number (01XXXXXXXXX) is required.');
        }
        pendingRegTarget = email.trim().toLowerCase();
        const manualLocation = document.getElementById('reg-manual-location')?.value.trim() || '';
        const selectedAreaId = Number(document.getElementById('reg-area')?.value || document.getElementById('reg-zila')?.value || 0);
        const donorProfile = {
          bloodGroup: document.getElementById('reg-bg').value,
          gender: document.getElementById('reg-gender').value,
          dateOfBirth: document.getElementById('reg-dob').value,
          healthDeclared: document.getElementById('reg-health').checked,
          areaId: selectedAreaId || undefined,
          manualLocation: manualLocation || undefined,
        };
        pendingRegDonorProfile = donorProfile;

        const res = await window.RaktoApi.request('/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            name: document.getElementById('reg-name').value.trim(),
            email: pendingRegTarget,
            phone: phone.trim(),
            password: document.getElementById('reg-password').value,
            role: 'donor',
            preferredLanguage: state.lang || 'en',
            showPhone: !hideContact,
            donorProfile,
          }),
        });

        if (res.token && res.user && !res.otpRequired && !res.requiresEmailVerification) {
          window.RaktoApi.setAuthToken(res.token);
          state.user = res.user;
          updateAuthUi();
          modal.classList.add('hidden');
          await Promise.all([runDonorSearch(), loadDonorHub()]);
          return;
        }

        document.getElementById('register-form').classList.add('hidden');
        document.getElementById('register-otp-verify').classList.remove('hidden');
        const rate = getOtpRateState(pendingRegTarget);
        setOtpRateState(pendingRegTarget, {
          count: rate.count,
          nextAllowedAt: Date.now() + OTP_COOLDOWN_SEC * 1000,
        });
        updateResendButtonTimer(pendingRegTarget);
        msg.textContent = 'An OTP code has been sent to your email. Please enter it below.';
        msg.style.color = 'var(--emerald)';
        if (res.devOtpPreview) {
          const p = document.getElementById('reg-otp-preview');
          p.textContent = `Dev Email OTP preview: ${res.devOtpPreview}`;
          p.classList.remove('hidden');
        }
      } catch (err) {
        const isExistingEmail = err?.code === 'EMAIL_EXISTS' || /already (registered|exists)/i.test(err?.message || '');
        if (isExistingEmail) {
          const normalized = (regEmailInput?.value || '').trim().toLowerCase();
          if (normalized) knownExistingEmails.add(normalized);
          setEmailExistsWarning(true, normalized);
        }
        msg.textContent = err.message;
        msg.style.color = 'var(--crimson)';
      } finally {
        regSubmitting = false;
        const normalized = (regEmailInput?.value || '').trim().toLowerCase();
        const blockedByExisting = Boolean(normalized && knownExistingEmails.has(normalized));
        if (submitBtn) {
          submitBtn.disabled = blockedByExisting;
          submitBtn.textContent = originalBtnText || 'Create Account & Send Email Verification';
        }
      }
    });

    document.getElementById('reg-otp-confirm-btn').addEventListener('click', async () => {
      const msg = document.getElementById('auth-msg');
      msg.textContent = '';
      try {
        const res = await window.RaktoApi.request('/auth/otp/verify', {
          method: 'POST',
          body: JSON.stringify({
            target: pendingRegTarget,
            purpose: 'register',
            code: document.getElementById('reg-otp-code').value.trim(),
            donorProfile: pendingRegDonorProfile,
          }),
        });
        window.RaktoApi.setAuthToken(res.token);
        state.user = res.user;
        updateAuthUi();
        modal.classList.add('hidden');
        toast('Email verified! Welcome to RoktoHelp.', 'success');
        await Promise.all([runDonorSearch(), loadDonorHub()]);
      } catch (err) {
        msg.textContent = err.message;
        msg.style.color = 'var(--crimson)';
      }
    });

    document.getElementById('reg-otp-resend-btn')?.addEventListener('click', async () => {
      const msg = document.getElementById('auth-msg');
      msg.textContent = '';
      const rate = getOtpRateState(pendingRegTarget);
      if (rate.count >= OTP_MAX_RESENDS) {
        msg.textContent = 'Resend limit reached (max 2 resends). Please check your spam folder.';
        msg.style.color = 'var(--crimson)';
        updateResendButtonTimer(pendingRegTarget);
        return;
      }
      if (Date.now() < rate.nextAllowedAt) {
        updateResendButtonTimer(pendingRegTarget);
        return;
      }
      try {
        const res = await window.RaktoApi.request('/auth/otp/send', {
          method: 'POST',
          body: JSON.stringify({
            target: pendingRegTarget,
            purpose: 'register',
          }),
        });
        setOtpRateState(pendingRegTarget, {
          count: rate.count + 1,
          nextAllowedAt: Date.now() + OTP_COOLDOWN_SEC * 1000,
        });
        updateResendButtonTimer(pendingRegTarget);
        msg.textContent = res.message || 'A new OTP code has been sent to your email.';
        msg.style.color = 'var(--emerald)';
        if (res.devOtpPreview) {
          const p = document.getElementById('reg-otp-preview');
          p.textContent = `Dev Email OTP preview: ${res.devOtpPreview}`;
          p.classList.remove('hidden');
        }
      } catch (err) {
        msg.textContent = err.message;
        msg.style.color = 'var(--crimson)';
      }
    });

    // Encrypted Chat Modal
    document.getElementById('chat-close-btn')?.addEventListener('click', () => {
      state.activeChatAlertId = null;
      if (window.RaktoSupabase?.isSupabaseMode()) {
        window.RaktoSupabase.unsubscribeChat();
      }
      document.getElementById('chat-modal')?.classList.add('hidden');
    });

    let chatSending = false;
    document.getElementById('chat-send-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!state.activeChatAlertId || chatSending) return;
      const input = document.getElementById('chat-input');
      const errEl = document.getElementById('chat-msg-error');
      const sendBtn = e.target.querySelector('button[type="submit"]');
      errEl.textContent = '';
      const text = input.value.trim();
      if (!text) return;

      chatSending = true;
      if (sendBtn) sendBtn.disabled = true;
      try {
        if (window.RaktoSupabase?.isSupabaseMode()) {
          const sb = window.RaktoSupabase.getClient();
          const { data: sessionData, error: sessErr } = await sb.auth.getSession();
          if (sessErr || !sessionData?.session) {
            throw new Error('Your session has expired. Please sign in again.');
          }

          const alertId = Number(state.activeChatAlertId);
          let sentMsg = null;
          let recipientUserId = null;

          const { data: rpcMsg, error: rpcErr } = await sb.rpc('send_chat_message', {
            p_alert_id: alertId,
            p_message_text: text,
          });

          if (!rpcErr && rpcMsg) {
            sentMsg = rpcMsg;
          } else if (rpcErr && !/Could not find the function|function .* does not exist/i.test(rpcErr.message || '')) {
            throw new Error(rpcErr.message);
          } else {
            // Fallback if migration 013 hasn't been applied yet
            const { data: alertRow, error: alertErr } = await sb
              .from('request_alerts')
              .select('id, request_id, donor_id, status, blood_requests(requester_id)')
              .eq('id', alertId)
              .single();
            if (alertErr || !alertRow) throw new Error('Chat channel not found.');
            if (alertRow.status !== 'accepted') {
              throw new Error('Encrypted chat opens only after the alert is accepted.');
            }
            const { data: ensured } = await sb.rpc('ensure_app_user');
            const myId = Number(ensured?.id ?? state.user?.id);
            if (!Number.isFinite(myId)) throw new Error('User profile is still syncing. Please refresh.');
            if (state.user) state.user.id = myId;

            const isDonor = Number(alertRow.donor_id) === myId;
            const isRequester = Number(alertRow.blood_requests?.requester_id) === myId;
            if (!isDonor && !isRequester) {
              throw new Error('You are not authorized to send messages in this conversation.');
            }
            const senderRole = isDonor ? 'donor' : 'requester';
            recipientUserId = isDonor ? alertRow.blood_requests?.requester_id : alertRow.donor_id;

            const { data: insertedMsg, error: insertErr } = await sb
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
            if (insertErr) throw insertErr;
            sentMsg = insertedMsg;
          }

          input.value = '';
          if (sentMsg?.sender_id && state.user && !Number.isFinite(Number(state.user.id))) {
            state.user.id = Number(sentMsg.sender_id);
          }
          if (recipientUserId) {
            window.RaktoSupabase.dispatchEmailNotification({
              recipientUserId,
              type: 'message',
              title: 'New Secure Message on RoktoHelp',
              body: text.slice(0, 140),
            }).catch(() => {});
          }
          await loadChatMessages(state.activeChatAlertId);
          return;
        }
        await window.RaktoApi.request(`/chats/${state.activeChatAlertId}/messages`, {
          method: 'POST',
          body: JSON.stringify({ message: text }),
        });
        input.value = '';
        await loadChatMessages(state.activeChatAlertId);
      } catch (err) {
        errEl.textContent = err.message || 'Failed to send message.';
        errEl.style.color = 'var(--crimson)';
      } finally {
        chatSending = false;
        if (sendBtn) sendBtn.disabled = false;
      }
    });
  }

  async function openChatModal(alertId) {
    state.activeChatAlertId = alertId;
    const modal = document.getElementById('chat-modal');
    const errEl = document.getElementById('chat-msg-error');
    if (errEl) errEl.textContent = '';
    modal?.classList.remove('hidden');
    await loadChatMessages(alertId);
    if (window.RaktoSupabase?.isSupabaseMode()) {
      window.RaktoSupabase.subscribeToChat(alertId, () => loadChatMessages(alertId));
    }
    document.getElementById('chat-input')?.focus();
  }

  async function loadChatMessages(alertId) {
    const listEl = document.getElementById('chat-messages-list');
    const subEl = document.getElementById('chat-modal-subtitle');
    if (!listEl) return;
    try {
      let data;
      if (window.RaktoSupabase?.isSupabaseMode()) {
        const sb = window.RaktoSupabase.getClient();
        const { data: rows, error } = await sb
          .from('chat_messages')
          .select('id, alert_id, request_id, sender_id, sender_role, message_text, created_at')
          .eq('alert_id', Number(alertId))
          .order('id', { ascending: true })
          .limit(200);
        if (error) throw error;
        data = {
          bloodGroup: '',
          hospitalName: 'Verified Channel',
          encryption: 'Supabase RLS + TLS',
          myRole: 'participant',
          messages: (rows || []).map((m) => ({
            id: m.id,
            senderRole: m.sender_role,
            isMine: Number(m.sender_id) === Number(state.user?.id),
            text: m.message_text,
            createdAt: m.created_at,
          })),
        };
      } else {
        data = await window.RaktoApi.request(`/chats/${alertId}/messages`);
      }
      if (subEl) {
        subEl.textContent = `${data.bloodGroup} • ${data.hospitalName} • ${data.encryption} (${data.myRole})`;
      }
      listEl.innerHTML = !data.messages.length
        ? '<p class="muted-note" style="margin:auto;text-align:center;">No messages yet. Coordinate hospital arrival details securely.</p>'
        : data.messages
            .map(
              (m) => `
          <div class="chat-bubble ${m.isMine ? 'mine' : 'theirs'}">
            <div>${esc(m.text)}</div>
            <div class="chat-bubble-meta">
              <span>${m.isMine ? 'You' : esc(m.senderRole)}</span>
              <span>${esc(String(m.createdAt || '').slice(11, 16))}</span>
            </div>
          </div>`
            )
            .join('');
      listEl.scrollTop = listEl.scrollHeight;
    } catch (err) {
      listEl.innerHTML = `<p class="muted-note" style="color:var(--crimson);">${esc(err.message)}</p>`;
    }
  }

  function initBloodGroupPills() {
    const pairs = [
      { containerId: 'search-bg-pills', selectId: 'search-blood-group', includeAll: true, onPick: () => runDonorSearch() },
      { containerId: 'req-bg-pills', selectId: 'req-blood-group', includeAll: false, onPick: null },
    ];

    pairs.forEach(({ containerId, selectId, includeAll, onPick }) => {
      const container = document.getElementById(containerId);
      const select = document.getElementById(selectId);
      if (!container || !select) return;

      const options = includeAll ? ['', ...BLOOD_GROUPS] : [...BLOOD_GROUPS];
      const syncActive = () => {
        const val = select.value;
        container.querySelectorAll('.bg-pill').forEach((btn) => {
          btn.classList.toggle('active', btn.getAttribute('data-bg') === val);
        });
      };

      container.innerHTML = '';
      options.forEach((bg) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bg-pill';
        btn.setAttribute('data-bg', bg);
        btn.textContent = bg || 'All';
        btn.addEventListener('click', () => {
          select.value = bg;
          syncActive();
          if (onPick) onPick();
        });
        container.appendChild(btn);
      });

      select.addEventListener('change', syncActive);
      syncActive();
    });
  }

  function syncReqHospitalDisplay() {
    const select = document.getElementById('req-hospital');
    const textInput = document.getElementById('req-hospital-text');
    const clearBtn = document.getElementById('req-hospital-clear');
    const badge = document.getElementById('req-hospital-selected-badge');
    if (!select || !textInput) return;

    const hosp = state.hospitals.find((h) => String(h.id) === String(select.value));
    if (hosp) {
      textInput.value = hosp.name;
      textInput.title = `${hosp.name} — ${hosp.area_name}`;
      clearBtn?.classList.remove('hidden');
      if (badge) {
        badge.innerHTML = `<span class="hospital-pill-dot"></span><span>Selected: <strong>${esc(hosp.name)}</strong> (${esc(hosp.area_name)})</span>`;
        badge.classList.remove('hidden');
      }
    } else {
      clearBtn?.classList.add('hidden');
      badge?.classList.add('hidden');
    }
  }

  function initHospitalCombobox() {
    const combobox = document.getElementById('req-hospital-combobox');
    const textInput = document.getElementById('req-hospital-text');
    const select = document.getElementById('req-hospital');
    const dropdown = document.getElementById('req-hospital-dropdown');
    const clearBtn = document.getElementById('req-hospital-clear');
    const toggleBtn = document.getElementById('req-hospital-toggle');
    if (!combobox || !textInput || !select || !dropdown) return;

    let activeIdx = -1;
    let filtered = [];

    const closeDropdown = () => {
      dropdown.classList.add('hidden');
      textInput.setAttribute('aria-expanded', 'false');
      activeIdx = -1;
    };

    const pickHospital = (hosp) => {
      select.value = String(hosp.id);
      syncReqHospitalDisplay();
      closeDropdown();
    };

    const renderList = (query = '') => {
      const q = query.trim().toLowerCase();
      filtered = !q
        ? state.hospitals
        : state.hospitals.filter(
            (h) =>
              h.name.toLowerCase().includes(q) ||
              (h.area_name && h.area_name.toLowerCase().includes(q)) ||
              (h.name_bn && h.name_bn.includes(query.trim()))
          );

      activeIdx = filtered.length ? 0 : -1;
      if (!filtered.length) {
        dropdown.innerHTML = `<div class="hospital-option-empty">No matching hospital found for "${esc(query.trim())}"</div>`;
      } else {
        dropdown.innerHTML = filtered
          .map(
            (h, idx) => `
            <button type="button" class="hospital-option${String(h.id) === String(select.value) ? ' is-selected' : ''}${idx === activeIdx ? ' is-highlighted' : ''}" role="option" data-hosp-id="${h.id}">
              <span class="hospital-option-main">
                <strong>${esc(h.name)}</strong>
                ${h.name_bn ? `<small>${esc(h.name_bn)}</small>` : ''}
              </span>
              <span class="hospital-option-area">${esc(h.area_name)}</span>
            </button>`
          )
          .join('');

        dropdown.querySelectorAll('.hospital-option').forEach((btn) => {
          btn.addEventListener('mousedown', (ev) => {
            ev.preventDefault();
            const hosp = state.hospitals.find((h) => String(h.id) === btn.getAttribute('data-hosp-id'));
            if (hosp) pickHospital(hosp);
          });
        });
      }
      dropdown.classList.remove('hidden');
      textInput.setAttribute('aria-expanded', 'true');
    };

    textInput.addEventListener('focus', () => {
      const selected = state.hospitals.find((h) => String(h.id) === String(select.value));
      // Show full list if input matches already-selected display so user can easily browse/switch
      const query = selected && textInput.value === `${selected.name} — ${selected.area_name}` ? '' : textInput.value;
      renderList(query);
    });

    textInput.addEventListener('input', () => {
      select.value = '';
      document.getElementById('req-hospital-selected-badge')?.classList.add('hidden');
      clearBtn?.classList.toggle('hidden', !textInput.value);
      renderList(textInput.value);
    });

    textInput.addEventListener('keydown', (e) => {
      if (dropdown.classList.contains('hidden')) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          renderList('');
        }
        return;
      }
      const items = dropdown.querySelectorAll('.hospital-option');
      if (!items.length) {
        if (e.key === 'Escape') closeDropdown();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        activeIdx = (activeIdx + 1) % items.length;
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        activeIdx = (activeIdx - 1 + items.length) % items.length;
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = filtered[Math.max(0, activeIdx)];
        if (chosen) pickHospital(chosen);
        return;
      } else if (e.key === 'Escape') {
        closeDropdown();
        return;
      } else {
        return;
      }
      items.forEach((el, i) => el.classList.toggle('is-highlighted', i === activeIdx));
      items[activeIdx]?.scrollIntoView({ block: 'nearest' });
    });

    clearBtn?.addEventListener('click', () => {
      select.value = '';
      textInput.value = '';
      syncReqHospitalDisplay();
      renderList('');
      textInput.focus();
    });

    toggleBtn?.addEventListener('click', () => {
      if (dropdown.classList.contains('hidden')) {
        renderList('');
        textInput.focus();
      } else {
        closeDropdown();
      }
    });

    document.addEventListener('click', (e) => {
      if (!combobox.contains(e.target)) closeDropdown();
    });
  }

  function initSchedulePickers() {
    const dateInput = document.getElementById('req-needed-date');
    const timeInput = document.getElementById('req-needed-time');
    const summaryEl = document.getElementById('req-datetime-summary');
    const dateChips = document.querySelectorAll('[data-date-preset]');
    const timeChips = document.querySelectorAll('[data-time-preset]');

    const localIsoDate = (offsetDays = 0) => {
      const d = new Date();
      d.setDate(d.getDate() + offsetDays);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };

    const updateSummaryAndChips = () => {
      const dVal = dateInput?.value || '';
      const tVal = timeInput?.value || '';
      const todayStr = localIsoDate(0);
      const tomorrowStr = localIsoDate(1);

      dateChips.forEach((btn) => {
        const preset = btn.getAttribute('data-date-preset');
        const active =
          (preset === 'today' && dVal === todayStr) ||
          (preset === 'tomorrow' && dVal === tomorrowStr) ||
          (preset === 'clear' && !dVal);
        btn.classList.toggle('is-active', active);
      });

      timeChips.forEach((btn) => {
        const preset = btn.getAttribute('data-time-preset');
        btn.classList.toggle('is-active', Boolean(tVal && preset === tVal));
      });

      const datePickerField = dateInput?.closest('.picker-field');
      const timePickerField = timeInput?.closest('.picker-field');
      const isAsap = !dVal;
      if (datePickerField) datePickerField.classList.toggle('is-asap-dimmed', isAsap);
      if (timePickerField) timePickerField.classList.toggle('is-asap-dimmed', isAsap);
      if (timeInput) timeInput.disabled = isAsap;

      if (!summaryEl) return;
      if (isAsap) {
        summaryEl.textContent = 'ASAP — Immediate Emergency Dispatch';
        summaryEl.classList.remove('is-scheduled');
        summaryEl.classList.add('hidden');
        return;
      }
      summaryEl.classList.remove('hidden');
      const dateLabel =
        dVal === todayStr
          ? 'Today'
          : dVal === tomorrowStr
            ? 'Tomorrow'
            : new Date(`${dVal}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
      const timeLabel = tVal
        ? new Date(`2000-01-01T${tVal}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
        : '10:00 AM (default)';
      summaryEl.textContent = `Scheduled: ${dateLabel} at ${timeLabel}`;
      summaryEl.classList.add('is-scheduled');
    };

    // Make the entire picker card clickable/touchable anywhere inside its bounds
    document.querySelectorAll('.picker-field[data-picker-for]').forEach((wrapper) => {
      const targetId = wrapper.getAttribute('data-picker-for');
      const input = document.getElementById(targetId);
      if (!input) return;

      const openNativePicker = () => {
        input.focus({ preventScroll: true });
        if (typeof input.showPicker === 'function') {
          try {
            input.showPicker();
            return;
          } catch {
            // Fallback below if browser blocks showPicker
          }
        }
        input.click();
      };

      wrapper.addEventListener('click', (e) => {
        if (e.target !== input) e.preventDefault();
        if (input.disabled) {
          input.disabled = false;
          if (dateInput && !dateInput.value) {
            dateInput.value = localIsoDate(0);
            updateSummaryAndChips();
          }
        }
        openNativePicker();
      });
      wrapper.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openNativePicker();
        }
      });
    });

    dateChips.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!dateInput) return;
        const preset = btn.getAttribute('data-date-preset');
        if (preset === 'today') dateInput.value = localIsoDate(0);
        else if (preset === 'tomorrow') dateInput.value = localIsoDate(1);
        else {
          dateInput.value = '';
          if (timeInput) timeInput.value = '';
        }
        updateSummaryAndChips();
      });
    });

    timeChips.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!timeInput) return;
        const preset = btn.getAttribute('data-time-preset');
        if (preset === '+1h') {
          const d = new Date(Date.now() + 60 * 60 * 1000);
          timeInput.value = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        } else {
          timeInput.value = preset;
        }
        if (dateInput && !dateInput.value) {
          dateInput.value = localIsoDate(0);
        }
        updateSummaryAndChips();
      });
    });

    dateInput?.addEventListener('change', updateSummaryAndChips);
    timeInput?.addEventListener('change', updateSummaryAndChips);
    updateSummaryAndChips();
  }

  function initScrollReveal() {
    const els = document.querySelectorAll('.reveal-on-scroll');
    if (!els.length) return;
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      els.forEach((el) => el.classList.add('is-visible'));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
    );
    els.forEach((el) => observer.observe(el));
  }

  function initRoktoBot() {
    document.getElementById('accident-close-btn')?.addEventListener('click', () => {
      document.getElementById('accident-modal')?.classList.add('hidden');
    });

    const toggleBtn = document.getElementById('roktobot-toggle-btn');
    const closeBtn = document.getElementById('roktobot-close-btn');
    const drawer = document.getElementById('roktobot-drawer');
    const form = document.getElementById('roktobot-form');
    const input = document.getElementById('roktobot-input');
    const list = document.getElementById('roktobot-messages');
    if (!toggleBtn || !drawer || !form || !input || !list) return;

    const formatBotReply = (text) =>
      esc(text)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.+?)\*/g, '<em>$1</em>')
        .replace(/\n/g, '<br/>');

    const appendMsg = (html, role) => {
      const div = document.createElement('div');
      div.className = `roktobot-msg ${role}`;
      div.innerHTML = html;
      list.appendChild(div);
      list.scrollTop = list.scrollHeight;
    };

    const sendQuestion = async (question) => {
      const q = String(question || '').trim();
      if (!q) return;
      appendMsg(`<div>${esc(q)}</div>`, 'user');
      input.value = '';
      try {
        const res = await window.RaktoApi.request('/ai/chat', {
          method: 'POST',
          body: JSON.stringify({ message: q, language: state.lang === 'bn' ? 'bn' : 'auto' }),
        });
        appendMsg(
          `<div>${formatBotReply(res.reply)}</div><small class="roktobot-disclaimer">${esc(res.disclaimer || '')}</small>`,
          'bot'
        );
      } catch (err) {
        appendMsg(`<div style="color:var(--crimson);">${esc(err.message)}</div>`, 'bot');
      }
    };

    toggleBtn.addEventListener('click', () => {
      const open = drawer.classList.toggle('hidden');
      toggleBtn.setAttribute('aria-expanded', String(!open));
      if (!open) input.focus();
    });

    closeBtn?.addEventListener('click', () => {
      drawer.classList.add('hidden');
      toggleBtn.setAttribute('aria-expanded', 'false');
    });

    document.getElementById('roktobot-clear-btn')?.addEventListener('click', () => {
      list.innerHTML = `
        <div class="roktobot-msg bot">
          <div>Hello! Ask me any specific blood question (e.g., flu, antibiotics, O-, age/weight) and I will answer only what you asked.</div>
        </div>
      `;
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      sendQuestion(input.value);
    });

    document.querySelectorAll('[data-bot-q]').forEach((chip) => {
      chip.addEventListener('click', () => {
        sendQuestion(chip.getAttribute('data-bot-q'));
      });
    });
  }

  async function preloadStaticReferenceData() {
    try {
      const [areasRes, hospRes] = await Promise.all([
        fetch('/data/areas.json').then((r) => (r.ok ? r.json() : [])).catch(() => []),
        fetch('/data/hospitals.json').then((r) => (r.ok ? r.json() : [])).catch(() => []),
      ]);
      if (!state.areas.length && Array.isArray(areasRes) && areasRes.length) {
        state.areas = areasRes;
      }
      if (!state.hospitals.length && Array.isArray(hospRes) && hospRes.length) {
        state.hospitals = hospRes;
      }
      if (state.areas.length || state.hospitals.length) {
        populateReferenceSelects();
      }
    } catch (_) {
      // Ignore preload errors; bootstrapApp will retry via API
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    initBloodGroupPills();
    initHospitalCombobox();
    initSchedulePickers();
    initRoktoBot();
    initScrollReveal();
    wireEvents();
    preloadStaticReferenceData();
    initGate();
  });
})();

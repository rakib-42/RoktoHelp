/**
 * RoktoHelp Supabase Client Integration
 * Handles Supabase Auth (registration, login, email verification, password reset),
 * Supabase Realtime (secure chat & live notifications), and Resend email dispatch.
 */
window.RaktoSupabase = (() => {
  let client = null;
  let activeChatChannel = null;
  let activeNotifChannel = null;

  function getEnv() {
    return window.__ROKTOHELP_ENV__ || {};
  }

  function isSupabaseMode() {
    const env = getEnv();
    return Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY && window.supabase);
  }

  function getClient() {
    if (!isSupabaseMode()) return null;
    if (!client) {
      const env = getEnv();
      client = window.supabase.createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
        auth: {
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: true,
        },
      });
    }
    return client;
  }

  async function checkEmailExists(email) {
    const sb = getClient();
    const normalized = String(email || '').trim().toLowerCase();
    if (!sb || !normalized) return false;
    try {
      const { data, error } = await sb.rpc('check_email_exists', { p_email: normalized });
      if (error) return false;
      return Boolean(data);
    } catch {
      return false;
    }
  }

  function makeEmailExistsError() {
    const err = new Error('An account with this email already exists. You cannot create a new account with this email — please Sign In instead.');
    err.code = 'EMAIL_EXISTS';
    err.status = 409;
    return err;
  }

  async function signUp({ email, password, name, phone, preferredLanguage = 'en', showPhone = true, donorProfile = null }) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase is not configured.');
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (await checkEmailExists(normalizedEmail)) {
      throw makeEmailExistsError();
    }
    const dp = donorProfile || {};
    const { data, error } = await sb.auth.signUp({
      email: normalizedEmail,
      password,
      options: {
        emailRedirectTo: window.location.origin,
        data: {
          name,
          phone: phone || '',
          preferred_language: preferredLanguage,
          show_phone: Boolean(showPhone),
          blood_group: dp.bloodGroup || 'O+',
          gender: dp.gender || 'male',
          area_id: dp.areaId || null,
          manual_location: dp.manualLocation || null,
          date_of_birth: dp.dateOfBirth || '1998-01-01',
          health_declared: Boolean(dp.healthDeclared),
        },
      },
    });
    if (error) {
      if (/already registered|already exists/i.test(error.message || '')) {
        throw makeEmailExistsError();
      }
      throw error;
    }
    // Supabase returns identities: [] when the email already exists. Do NOT resend emails; warn and direct to Sign In.
    if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw makeEmailExistsError();
    }
    return data;
  }

  async function verifyEmailOtp({ email, token, type = 'signup' }) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase is not configured.');
    const { data, error } = await sb.auth.verifyOtp({
      email: String(email || '').trim().toLowerCase(),
      token: String(token || '').trim(),
      type,
    });
    if (error) throw error;
    return data;
  }

  async function resendEmailOtp(email) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase is not configured.');
    const { data, error } = await sb.auth.resend({
      type: 'signup',
      email: String(email || '').trim().toLowerCase(),
    });
    if (error) throw error;
    return data;
  }

  async function signIn({ email, password }) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase is not configured.');
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  }

  async function sendPasswordReset(email) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase is not configured.');
    const { error } = await sb.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/?reset=1`,
    });
    if (error) throw error;
    return { ok: true };
  }

  async function updatePassword(newPassword) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase is not configured.');
    const { data, error } = await sb.auth.updateUser({ password: newPassword });
    if (error) throw error;
    return data;
  }

  async function signOut() {
    const sb = getClient();
    if (!sb) return;
    unsubscribeAll();
    await sb.auth.signOut();
  }

  async function getAccessToken() {
    const sb = getClient();
    if (!sb) return '';
    const { data } = await sb.auth.getSession();
    return data?.session?.access_token || '';
  }

  function subscribeToChat(alertId, onMessage) {
    const sb = getClient();
    if (!sb || !alertId) return null;
    if (activeChatChannel) {
      sb.removeChannel(activeChatChannel);
      activeChatChannel = null;
    }
    activeChatChannel = sb
      .channel(`chat:alert:${alertId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'chat_messages',
          filter: `alert_id=eq.${Number(alertId)}`,
        },
        (payload) => {
          if (typeof onMessage === 'function') onMessage(payload.new);
        }
      )
      .subscribe();
    return activeChatChannel;
  }

  function subscribeToNotifications(appUserId, onNotification) {
    const sb = getClient();
    if (!sb || !appUserId) return null;
    if (activeNotifChannel) {
      sb.removeChannel(activeNotifChannel);
      activeNotifChannel = null;
    }
    activeNotifChannel = sb
      .channel(`notifications:user:${appUserId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${Number(appUserId)}`,
        },
        (payload) => {
          if (typeof onNotification === 'function') onNotification(payload.new);
        }
      )
      .subscribe();
    return activeNotifChannel;
  }

  function unsubscribeChat() {
    const sb = getClient();
    if (sb && activeChatChannel) {
      sb.removeChannel(activeChatChannel);
      activeChatChannel = null;
    }
  }

  function unsubscribeAll() {
    const sb = getClient();
    if (!sb) return;
    if (activeChatChannel) {
      sb.removeChannel(activeChatChannel);
      activeChatChannel = null;
    }
    if (activeNotifChannel) {
      sb.removeChannel(activeNotifChannel);
      activeNotifChannel = null;
    }
  }

  async function dispatchEmailNotification({ recipientUserId, type, title, body, notificationId }) {
    const token = await getAccessToken();
    if (!token) return { sent: false };
    const res = await fetch('/api/v1/notify-email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ recipientUserId, type, title, body, notificationId }),
    });
    return res.json().catch(() => ({ sent: false }));
  }

  function initAuthListener({ onPasswordRecovery, onSignedIn, onSignedOut } = {}) {
    const sb = getClient();
    if (!sb) return;
    sb.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' && typeof onPasswordRecovery === 'function') {
        onPasswordRecovery(session);
      } else if (event === 'SIGNED_IN' && typeof onSignedIn === 'function') {
        onSignedIn(session);
      } else if (event === 'SIGNED_OUT' && typeof onSignedOut === 'function') {
        onSignedOut();
      }
    });
  }

  return {
    isSupabaseMode,
    getClient,
    checkEmailExists,
    signUp,
    verifyEmailOtp,
    resendEmailOtp,
    signIn,
    sendPasswordReset,
    updatePassword,
    signOut,
    getAccessToken,
    subscribeToChat,
    subscribeToNotifications,
    unsubscribeChat,
    unsubscribeAll,
    dispatchEmailNotification,
    initAuthListener,
  };
})();

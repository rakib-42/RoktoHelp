window.RaktoApi = (() => {
  const ACCESS_KEY = 'roktohelp_access_token';
  const AUTH_KEY = 'roktohelp_auth_token';
  const GUEST_OTP_KEY = 'roktohelp_guest_otp_token';

  function getAccessToken() {
    return localStorage.getItem(ACCESS_KEY) || '';
  }
  function setAccessToken(token) {
    if (token) localStorage.setItem(ACCESS_KEY, token);
    else localStorage.removeItem(ACCESS_KEY);
  }
  function getAuthToken() {
    return localStorage.getItem(AUTH_KEY) || '';
  }
  function setAuthToken(token) {
    if (token) localStorage.setItem(AUTH_KEY, token);
    else localStorage.removeItem(AUTH_KEY);
  }
  function getGuestOtpToken() {
    return sessionStorage.getItem(GUEST_OTP_KEY) || '';
  }
  function setGuestOtpToken(token) {
    if (token) sessionStorage.setItem(GUEST_OTP_KEY, token);
    else sessionStorage.removeItem(GUEST_OTP_KEY);
  }

  async function request(path, options = {}) {
    if (window.RaktoSupabase?.isSupabaseMode() && window.RaktoSupabaseApi) {
      return window.RaktoSupabaseApi.request(path, options);
    }

    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    };
    const accessToken = getAccessToken();
    if (accessToken) headers['X-Access-Token'] = accessToken;
    const authToken = getAuthToken();
    if (authToken) headers['Authorization'] = `Bearer ${authToken}`;
    const guestOtp = getGuestOtpToken();
    if (guestOtp) headers['X-Guest-Otp-Token'] = guestOtp;

    const res = await fetch(`/api/v1${path}`, {
      ...options,
      headers,
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new Error(`Unexpected response from /api/v1${path} (${res.status})`);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (data.code === 'ACCESS_GATE_REQUIRED') {
        setAccessToken('');
        document.dispatchEvent(new CustomEvent('roktohelp:gate-required'));
      }
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  return {
    getAccessToken,
    setAccessToken,
    getAuthToken,
    setAuthToken,
    getGuestOtpToken,
    setGuestOtpToken,
    request,
  };
})();

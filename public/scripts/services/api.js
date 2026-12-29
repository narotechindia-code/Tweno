// Enterprise Standard API Client — with JWT Session Token Support
class ApiClient {
  constructor() {
    this.baseUrl = '/api/v1';
    this.activeOrgId = localStorage.getItem('active_org_id') || 'org-primary';
    this.inFlightRequests = new Set();
  }

  getToken() {
    return localStorage.getItem('tweno_jwt_token') || sessionStorage.getItem('tweno_jwt_token');
  }

  setSession(token, user, org) {
    localStorage.setItem('tweno_jwt_token', token);
    localStorage.setItem('tweno_session_user', JSON.stringify(user));
    localStorage.setItem('tweno_session_org', JSON.stringify(org));
    if (org?.id) this.activeOrgId = org.id;
  }

  clearSession() {
    localStorage.removeItem('tweno_jwt_token');
    localStorage.removeItem('tweno_session_user');
    localStorage.removeItem('tweno_session_org');
    sessionStorage.removeItem('tweno_jwt_token');
  }

  isLoggedIn() {
    return !!this.getToken();
  }

  setOrganization(orgId) {
    this.activeOrgId = orgId;
    localStorage.setItem('active_org_id', orgId);
  }

  async request(endpoint, options = {}) {
    // Workstation Lock Protection: Block all data / mutating requests if workstation is locked
    const isLocked = sessionStorage.getItem('tweno_screen_locked') === '1';
    const isLockAuthEndpoint = endpoint.includes('/auth/lock-pin') || endpoint.includes('/login') || endpoint.includes('/auth/logout');
    if (isLocked && !isLockAuthEndpoint) {
      console.warn('[API Client] Blocked request while workstation is locked:', endpoint);
      throw new Error('Workstation is locked. Please enter your 6-digit PIN or verify with OTP to resume.');
    }

    const url = `${this.baseUrl}${endpoint}`;
    const method = options.method || 'GET';
    const requestId = `${method}:${url}:${JSON.stringify(options.body || {})}`;

    // Protect against double submission
    const isPreviewOrReadOnly = endpoint.includes('/preview') || endpoint.includes('/search') || endpoint.includes('/suggest') || options.allowConcurrent;
    if (method !== 'GET' && !isPreviewOrReadOnly && this.inFlightRequests.has(requestId)) {
      console.warn('[API Client] Blocked duplicate in-flight mutating request:', requestId);
      throw new Error('Action already in progress. Please wait.');
    }

    if (method !== 'GET' && !isPreviewOrReadOnly) {
      this.inFlightRequests.add(requestId);
    }

    const token = this.getToken();
    const headers = {
      'Content-Type': 'application/json',
      'x-organization-id': this.activeOrgId,
      ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
      ...(options.headers || {})
    };

    try {
      const response = await fetch(url, {
        method,
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined
      });

      // 401 = session expired or not logged in → redirect to login
      if (response.status === 401 && !endpoint.includes('/login')) {
        const body = await response.json().catch(() => ({}));
        const code = body.code;
        if (code === 'JWT_INVALID' || code === 'NO_AUTH' || code === 'USER_NOT_FOUND') {
          this.clearSession();
          window.location.href = '/login?reason=' + (code === 'JWT_INVALID' ? 'expired' : 'required');
          return;
        }
      }

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const errorMsg = data.error || `HTTP ${response.status}: Request failed`;
        console.error(`[API Error] ${method} ${url} failed (${response.status}):`, errorMsg);
        throw new Error(errorMsg);
      }

      return data;
    } catch (err) {
      if (!err.message?.includes('HTTP')) {
        console.error(`[API Network Error] ${method} ${url}:`, err.message);
      }
      throw err;
    } finally {
      if (method !== 'GET' && !isPreviewOrReadOnly) {
        this.inFlightRequests.delete(requestId);
      }
    }
  }

  get(endpoint) { return this.request(endpoint, { method: 'GET' }); }
  post(endpoint, body) { return this.request(endpoint, { method: 'POST', body }); }
  put(endpoint, body) { return this.request(endpoint, { method: 'PUT', body }); }
  patch(endpoint, body) { return this.request(endpoint, { method: 'PATCH', body }); }
  delete(endpoint) { return this.request(endpoint, { method: 'DELETE' }); }
}

window.api = new ApiClient();

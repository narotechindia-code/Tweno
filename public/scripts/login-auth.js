/**
 * TWENO — LOGIN PAGE AUTHENTICATION SCRIPT
 * CSP-compliant external JS (no unsafe-inline)
 * Handles: Server-Verified Captcha, Step 1 credentials, Step 2 OTP 2FA (or OTP bypass when disabled)
 */
(function () {
  'use strict';

  const API_BASE = '/api/v1';
  let isCaptchaVerified = false;
  let currentCaptchaToken = '';
  let currentCaptchaAnswer = '';
  let currentEmail = '';
  let otpSessionToken = '';
  let timerInterval = null;
  let resendInterval = null;
  let resendSeconds = 60;

  // Session Check
  const storedToken = localStorage.getItem('tweno_jwt_token') || sessionStorage.getItem('tweno_jwt_token');
  if (storedToken) {
    fetch(API_BASE + '/login/verify', {
      headers: { 'Authorization': 'Bearer ' + storedToken }
    }).then(r => r.json()).then(d => {
      if (d.valid) window.location.href = '/home';
      else {
        localStorage.removeItem('tweno_jwt_token');
        sessionStorage.removeItem('tweno_jwt_token');
      }
    }).catch(() => {});
  }

  // Reason Banner
  const urlParams = new URLSearchParams(window.location.search);
  const reason = urlParams.get('reason');
  if (reason === 'expired') showAlert('warning', 'Your session has expired. Please sign in to continue.');
  else if (reason === 'required') showAlert('warning', 'Authentication required. Please sign in to access CRM.');
  else if (reason === 'logout') showAlert('success', 'You have been safely signed out.');

  // Password Toggle
  const pwInput = document.getElementById('login-password');
  const pwToggle = document.getElementById('pw-toggle');
  const pwIcon = document.getElementById('pw-toggle-icon');
  if (pwToggle) {
    pwToggle.addEventListener('click', () => {
      const isHidden = pwInput.type === 'password';
      pwInput.type = isHidden ? 'text' : 'password';
      pwIcon.className = isHidden ? 'fa fa-eye-slash' : 'fa fa-eye';
    });
  }

  // ── Server-Verified Cryptographic Captcha ─────────────────────────────────
  const captchaTrigger = document.getElementById('captcha-trigger');
  const captchaBox = document.getElementById('captcha-checkbox');
  const captchaIcon = document.getElementById('captcha-check-icon');
  const captchaLabel = document.getElementById('captcha-text-label');
  const captchaChallengeRow = document.getElementById('captcha-challenge-row');
  const captchaQText = document.getElementById('captcha-q-text');
  const captchaAnsInput = document.getElementById('captcha-ans-input');
  const btnRefreshCaptcha = document.getElementById('btn-refresh-captcha');

  async function fetchNewCaptcha() {
    try {
      if (captchaBox) {
        captchaBox.classList.remove('verified');
        captchaBox.classList.add('loading');
      }
      if (captchaIcon) captchaIcon.style.display = 'none';

      const res = await fetch(API_BASE + '/login/captcha');
      const data = await res.json();
      if (data.success && data.captcha_token) {
        currentCaptchaToken = data.captcha_token;
        currentCaptchaAnswer = '';
        isCaptchaVerified = false;
        if (captchaQText) captchaQText.textContent = data.question + ' = ';
        if (captchaAnsInput) {
          captchaAnsInput.value = '';
        }
        if (captchaChallengeRow) captchaChallengeRow.style.display = 'flex';
        if (captchaLabel) {
          captchaLabel.textContent = 'Security check:';
          captchaLabel.style.color = '#1e293b';
        }
      }
    } catch(e) {
      console.error('Failed to load captcha:', e);
    } finally {
      if (captchaBox) captchaBox.classList.remove('loading');
    }
  }

  if (captchaTrigger) {
    captchaTrigger.addEventListener('click', () => {
      if (!currentCaptchaToken) {
        fetchNewCaptcha();
      } else if (captchaAnsInput) {
        captchaAnsInput.focus();
      }
    });
    captchaTrigger.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') captchaTrigger.click();
    });
  }

  if (btnRefreshCaptcha) {
    btnRefreshCaptcha.addEventListener('click', (e) => {
      e.stopPropagation();
      fetchNewCaptcha();
    });
  }

  if (captchaAnsInput) {
    captchaAnsInput.addEventListener('input', (e) => {
      const val = e.target.value.trim();
      currentCaptchaAnswer = val;
      if (val.length > 0) {
        isCaptchaVerified = true;
        if (captchaBox) captchaBox.classList.add('verified');
        if (captchaIcon) captchaIcon.style.display = 'block';
        if (captchaLabel) {
          captchaLabel.textContent = 'Verified';
          captchaLabel.style.color = '#10b981';
        }
      } else {
        isCaptchaVerified = false;
        if (captchaBox) captchaBox.classList.remove('verified');
        if (captchaIcon) captchaIcon.style.display = 'none';
        if (captchaLabel) {
          captchaLabel.textContent = 'Security check:';
          captchaLabel.style.color = '#1e293b';
        }
      }
    });

    captchaAnsInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const submitBtn = document.getElementById('btn-login-step1');
        if (submitBtn) submitBtn.click();
      }
    });
  }

  // Pre-fetch captcha challenge immediately
  fetchNewCaptcha();

  // Reset Password Link
  const resetLink = document.getElementById('reset-password-link');
  if (resetLink) {
    resetLink.addEventListener('click', (e) => {
      e.preventDefault();
      showAlert('warning', 'Password reset is managed by the system administrator. Please contact your IT administrator for assistance.');
    });
  }

  // Create Account Link
  const createAccountLink = document.getElementById('create-account-link');
  if (createAccountLink) {
    createAccountLink.addEventListener('click', (e) => {
      e.preventDefault();
      showAlert('warning', 'Platform accounts are provisioned by system administrators. Contact your administrator to request access.');
    });
  }

  // ── Helper: store token and redirect ──────────────────────────────────────
  function storeTokenAndRedirect(data) {
    const rememberMe = document.getElementById('remember-me');
    const storage = (rememberMe && rememberMe.checked) ? localStorage : sessionStorage;
    storage.setItem('tweno_jwt_token', data.token);
    if (data.user) storage.setItem('tweno_session_user', JSON.stringify(data.user));
    if (data.organization) storage.setItem('tweno_session_org', JSON.stringify(data.organization));
    clearTimers();
    setTimeout(() => {
      window.location.href = urlParams.get('redirect') || '/home';
    }, 700);
  }

  // ── STEP 1: Credential Submit ──────────────────────────────────────────────
  const formStep1 = document.getElementById('form-step1');
  if (formStep1) {
    formStep1.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearAlerts();

      const email = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;
      const btn = document.getElementById('btn-login-step1');

      if (!email || !password) {
        showAlert('error', 'Please enter your email address and password.');
        return;
      }

      if (!isCaptchaVerified || !currentCaptchaToken || currentCaptchaAnswer === '') {
        showAlert('error', 'Please solve the security challenge (captcha) to continue.');
        if (captchaAnsInput) captchaAnsInput.focus();
        return;
      }

      btn.disabled = true;
      btn.classList.add('loading');

      try {
        const response = await fetch(API_BASE + '/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email,
            password,
            captcha_token: currentCaptchaToken,
            captcha_answer: parseInt(currentCaptchaAnswer, 10)
          })
        });

        const data = await response.json();

        if (response.status === 429) {
          showAlert('error', data.error || 'Too many failed attempts. Please wait before trying again.');
          btn.disabled = true;
          return;
        }

        if (!response.ok || !data.success) {
          showAlert('error', data.error || 'Invalid email or password. Please check your credentials.');
          fetchNewCaptcha();
          return;
        }

        // ── OTP DISABLED: Direct JWT issued by server ──────────────────────
        if (data.otp_disabled === true && data.token) {
          showAlert('success', 'Login successful! Redirecting to your workspace...');
          storeTokenAndRedirect(data);
          return; // DO NOT proceed to OTP step
        }

        // ── Normal 2FA: show OTP step ──────────────────────────────────────
        currentEmail = data.email || email;
        otpSessionToken = data.otp_session_token;

        const emailDisplay = document.getElementById('otp-target-email-display');
        if (emailDisplay) emailDisplay.textContent = data.email_masked || currentEmail;

        showAlert('success', data.message || 'Verification code dispatched to your email.');
        document.getElementById('view-step-credentials').style.display = 'none';
        document.getElementById('view-step-otp').style.display = 'block';

        const backBtn = document.getElementById('btn-back-to-step1');
        if (backBtn) backBtn.classList.add('visible');

        setTimeout(() => {
          const firstDigit = document.querySelector('.otp-digit[data-index="0"]');
          if (firstDigit) firstDigit.focus();
        }, 100);

        startOtpCountdown(10 * 60);
        startResendCooldown(60);

      } catch (err) {
        showAlert('error', 'Connection error. Please check your network and try again.');
      } finally {
        btn.disabled = false;
        btn.classList.remove('loading');
      }
    });
  }

  // ── OTP Digit Input Handling ───────────────────────────────────────────────
  const otpInputs = Array.from(document.querySelectorAll('.otp-digit'));

  otpInputs.forEach((input, idx) => {
    input.addEventListener('input', (e) => {
      e.target.value = e.target.value.replace(/\D/g, '');
      if (e.target.value.length === 1 && idx < 5) otpInputs[idx + 1].focus();
      checkAndAutoSubmitOtp();
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !e.target.value && idx > 0) otpInputs[idx - 1].focus();
      if (e.key === 'ArrowLeft' && idx > 0) otpInputs[idx - 1].focus();
      if (e.key === 'ArrowRight' && idx < 5) otpInputs[idx + 1].focus();
    });

    input.addEventListener('paste', (e) => {
      e.preventDefault();
      const pasteData = (e.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '').slice(0, 6);
      if (!pasteData) return;
      pasteData.split('').forEach((char, i) => {
        if (otpInputs[i]) otpInputs[i].value = char;
      });
      const targetIdx = Math.min(pasteData.length, 5);
      if (otpInputs[targetIdx]) otpInputs[targetIdx].focus();
      checkAndAutoSubmitOtp();
    });
  });

  function getEnteredOtp() {
    return otpInputs.map(i => i.value).join('');
  }

  function checkAndAutoSubmitOtp() {
    const code = getEnteredOtp();
    if (code.length === 6) {
      submitOtpVerification(code);
    }
  }

  // ── STEP 2: OTP Verification Submit ───────────────────────────────────────
  const formStep2 = document.getElementById('form-step2-otp');
  if (formStep2) {
    formStep2.addEventListener('submit', (e) => {
      e.preventDefault();
      const code = getEnteredOtp();
      if (code.length < 6) {
        showAlert('error', 'Please enter all 6 digits of the verification code.');
        return;
      }
      submitOtpVerification(code);
    });
  }

  async function submitOtpVerification(pin) {
    clearAlerts();
    const btn = document.getElementById('btn-verify-otp');
    btn.disabled = true;
    btn.classList.add('loading');

    try {
      const response = await fetch(API_BASE + '/login/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: currentEmail,
          otp_code: pin.trim(),
          pin: pin.trim(),
          otp_session_token: otpSessionToken
        })
      });

      const data = await response.json();

      if (response.status === 429) {
        showAlert('error', data.error || 'Too many invalid attempts. Please request a new code.');
        btn.disabled = true;
        return;
      }

      if (!response.ok || !data.success) {
        showAlert('error', data.error || 'Invalid verification code. Please try again.');
        otpInputs.forEach(i => i.value = '');
        if (otpInputs[0]) otpInputs[0].focus();
        return;
      }

      showAlert('success', 'Security check passed! Welcome to TWENO.');
      storeTokenAndRedirect(data);

    } catch (err) {
      showAlert('error', 'Network error during verification. Please try again.');
    } finally {
      btn.disabled = false;
      btn.classList.remove('loading');
    }
  }

  // ── Resend OTP ─────────────────────────────────────────────────────────────
  const btnResend = document.getElementById('btn-resend-otp');
  if (btnResend) {
    btnResend.addEventListener('click', async () => {
      if (btnResend.disabled) return;
      clearAlerts();
      btnResend.disabled = true;

      try {
        const response = await fetch(API_BASE + '/login/resend-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: currentEmail,
            otp_session_token: otpSessionToken
          })
        });

        const data = await response.json();

        if (response.status === 429) {
          showAlert('error', data.error || 'Resend rate limit reached. Please wait before retrying.');
          return;
        }

        if (!response.ok || !data.success) {
          showAlert('error', data.error || 'Failed to resend code. Please return to login.');
          return;
        }

        if (data.otp_session_token) otpSessionToken = data.otp_session_token;

        showAlert('success', data.message || 'Fresh verification code dispatched to your email.');
        otpInputs.forEach(i => i.value = '');
        if (otpInputs[0]) otpInputs[0].focus();

        startOtpCountdown(10 * 60);
        startResendCooldown(60);

      } catch (err) {
        showAlert('error', 'Network error. Could not resend code.');
        btnResend.disabled = false;
      }
    });
  }

  // ── Navigation Between Views ───────────────────────────────────────────────
  const backBtn = document.getElementById('btn-back-to-step1');
  if (backBtn) {
    backBtn.addEventListener('click', () => {
      returnToStep1();
    });
  }

  const switchLink = document.getElementById('btn-switch-account');
  if (switchLink) {
    switchLink.addEventListener('click', (e) => {
      e.preventDefault();
      returnToStep1();
    });
  }

  function returnToStep1() {
    clearAlerts();
    clearTimers();
    fetchNewCaptcha();
    document.getElementById('view-step-otp').style.display = 'none';
    document.getElementById('view-step-credentials').style.display = 'block';
    if (backBtn) backBtn.classList.remove('visible');
    otpInputs.forEach(i => i.value = '');
  }

  // ── Timers ─────────────────────────────────────────────────────────────────
  function startOtpCountdown(durationSeconds) {
    clearInterval(timerInterval);
    let remaining = durationSeconds;
    const display = document.getElementById('otp-timer-display');

    timerInterval = setInterval(() => {
      remaining--;
      if (remaining <= 0) {
        clearInterval(timerInterval);
        if (display) { display.textContent = '00:00'; display.style.color = '#ef4444'; }
        showAlert('error', 'Verification code expired. Please request a new one.');
        return;
      }
      updateTimerDisplay(display, remaining);
    }, 1000);
  }

  function updateTimerDisplay(el, s) {
    if (!el) return;
    const m = String(Math.floor(s / 60)).padStart(2, '0');
    const sec = String(s % 60).padStart(2, '0');
    el.textContent = m + ':' + sec;
    el.style.color = s < 60 ? '#ef4444' : '#3b82f6';
  }

  function startResendCooldown(seconds) {
    clearInterval(resendInterval);
    resendSeconds = seconds;
    const btn = document.getElementById('btn-resend-otp');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = 'Resend Code (' + resendSeconds + 's)';

    resendInterval = setInterval(() => {
      resendSeconds--;
      if (resendSeconds <= 0) {
        clearInterval(resendInterval);
        btn.disabled = false;
        btn.textContent = 'Resend Code';
        return;
      }
      btn.textContent = 'Resend Code (' + resendSeconds + 's)';
    }, 1000);
  }

  function clearTimers() {
    clearInterval(timerInterval);
    clearInterval(resendInterval);
  }

  function showAlert(type, message) {
    clearAlerts();
    const alertTypes = ['warning', 'error', 'success'];
    alertTypes.forEach(t => {
      const box = document.getElementById('alert-' + t);
      const txt = document.getElementById('alert-' + t + '-text');
      if (t === type && box && txt) {
        txt.textContent = message;
        box.style.display = 'flex';
      }
    });
  }

  function clearAlerts() {
    ['warning', 'error', 'success'].forEach(t => {
      const box = document.getElementById('alert-' + t);
      if (box) box.style.display = 'none';
    });
  }
})();

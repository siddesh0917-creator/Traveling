/**
 * Travelove – Customer Login Controller (login.html)
 */

import {
    getSupabase,
    isSupabaseConfigured,
    getRememberPreference,
    getCurrentSession,
} from './supabase-client.js';
import {
    signInCustomer,
    sendPasswordReset,
    updateUserPassword,
    resendVerificationEmail,
    verifyIsAdmin,
} from './auth-service.js';
import { initPasswordToggles } from './auth-ui.js';
import {
    isValidEmail,
    evaluatePasswordStrength,
    getSafeRedirectTarget,
    setButtonLoading,
    showAlert,
    clearAlert,
    setFieldError,
    showToast,
} from './utils.js';
import { SITE_CONFIG } from './config.js';

const params = new URLSearchParams(window.location.search);
const isRecoveryModeParam = params.get('mode') === 'recovery' || window.location.hash.includes('type=recovery');

const configWarning = document.getElementById('config-warning');
const loginView = document.getElementById('login-view');
const forgotView = document.getElementById('forgot-view');
const recoveryView = document.getElementById('recovery-view');

const loginForm = document.getElementById('login-form');
const loginEmail = document.getElementById('login-email');
const loginPassword = document.getElementById('login-password');
const rememberMeCheckbox = document.getElementById('remember-me');
const loginAlert = document.getElementById('login-alert');
const loginSubmitBtn = document.getElementById('login-submit-btn');
const resendBox = document.getElementById('resend-verification-box');
const resendBtn = document.getElementById('resend-verification-btn');

const forgotForm = document.getElementById('forgot-form');
const forgotEmail = document.getElementById('forgot-email');
const forgotAlert = document.getElementById('forgot-alert');
const forgotSubmitBtn = document.getElementById('forgot-submit-btn');

const recoveryForm = document.getElementById('recovery-form');
const recoveryPassword = document.getElementById('recovery-password');
const recoveryConfirm = document.getElementById('recovery-confirm');
const recoveryAlert = document.getElementById('recovery-alert');
const recoverySubmitBtn = document.getElementById('recovery-submit-btn');

let isSubmittingLogin = false;
let isSubmittingForgot = false;
let isSubmittingRecovery = false;
let lastUnverifiedEmail = '';

function switchView(view) {
    loginView.classList.toggle('hidden', view !== 'login');
    forgotView.classList.toggle('hidden', view !== 'forgot');
    recoveryView.classList.toggle('hidden', view !== 'recovery');
}

async function resolvePostLoginDestination() {
    const requestedNext = params.get('next');
    const safeNext = getSafeRedirectTarget(requestedNext, SITE_CONFIG.dashboardUrl);

    // Never redirect non-admin users into admin.html
    if (safeNext.toLowerCase().startsWith(SITE_CONFIG.adminUrl.toLowerCase())) {
        const isAdmin = await verifyIsAdmin();
        return isAdmin ? SITE_CONFIG.adminUrl : SITE_CONFIG.dashboardUrl;
    }

    return safeNext;
}

async function init() {
    initPasswordToggles();
    rememberMeCheckbox.checked = getRememberPreference();

    if (params.get('reason') === 'auth_required') {
        showAlert(loginAlert, 'Please sign in to access your Travelove account.', 'info');
    } else if (params.get('reason') === 'logged_out') {
        showAlert(loginAlert, 'You have been signed out safely.', 'success');
    } else if (params.get('reason') === 'email_verified') {
        showAlert(loginAlert, 'Email verified! You can now sign in to your account.', 'success');
    }

    if (!isSupabaseConfigured()) {
        showAlert(
            configWarning,
            null,
            'warning',
            '<strong>Setup required:</strong> Add your Supabase Project URL and public anon key in <code>js/config.js</code> and run <code>supabase/schema.sql</code> to enable live authentication.'
        );
        return;
    }

    if (isRecoveryModeParam) {
        switchView('recovery');
    }

    // Listen for password recovery links arriving from Supabase Auth
    try {
        const supabase = await getSupabase();
        supabase?.auth.onAuthStateChange((event) => {
            if (event === 'PASSWORD_RECOVERY') {
                switchView('recovery');
            }
        });

        // If already signed in (and not resetting password), redirect straight away
        if (!isRecoveryModeParam) {
            const session = await getCurrentSession();
            if (session?.user) {
                const target = await resolvePostLoginDestination();
                window.location.replace(target);
            }
        }
    } catch (error) {
        console.error('Auth initialization warning:', error);
    }
}

document.getElementById('open-forgot-btn')?.addEventListener('click', () => {
    clearAlert(forgotAlert);
    setFieldError(forgotEmail, document.getElementById('forgot-email-error'), '');
    if (isValidEmail(loginEmail.value)) {
        forgotEmail.value = loginEmail.value.trim();
    }
    switchView('forgot');
    forgotEmail.focus();
});

document.getElementById('back-to-login-btn')?.addEventListener('click', () => {
    switchView('login');
    loginEmail.focus();
});

// Clear field errors as user types
loginEmail.addEventListener('input', () => {
    setFieldError(loginEmail, document.getElementById('login-email-error'), '');
});
loginPassword.addEventListener('input', () => {
    setFieldError(loginPassword, document.getElementById('login-password-error'), '');
});

// Handle Login Submit
loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (isSubmittingLogin) return;

    clearAlert(loginAlert);
    resendBox.classList.add('hidden');

    const email = loginEmail.value.trim();
    const password = loginPassword.value;
    let valid = true;

    if (!email) {
        setFieldError(loginEmail, document.getElementById('login-email-error'), 'Please enter your email address.');
        valid = false;
    } else if (!isValidEmail(email)) {
        setFieldError(loginEmail, document.getElementById('login-email-error'), 'Please enter a valid email address.');
        valid = false;
    } else {
        setFieldError(loginEmail, document.getElementById('login-email-error'), '');
    }

    if (!password) {
        setFieldError(loginPassword, document.getElementById('login-password-error'), 'Please enter your password.');
        valid = false;
    } else {
        setFieldError(loginPassword, document.getElementById('login-password-error'), '');
    }

    if (!valid) return;

    isSubmittingLogin = true;
    setButtonLoading(loginSubmitBtn, true, 'Signing in...');

    try {
        await signInCustomer({
            email,
            password,
            rememberMe: rememberMeCheckbox.checked,
        });

        const destination = await resolvePostLoginDestination();
        showAlert(loginAlert, 'Sign-in successful! Redirecting to your account...', 'success');
        window.location.replace(destination);
    } catch (error) {
        showAlert(loginAlert, error.message || 'Unable to sign in. Please try again.', 'error');
        if (error.isUnverified) {
            lastUnverifiedEmail = email;
            resendBox.classList.remove('hidden');
        }
        setButtonLoading(loginSubmitBtn, false);
        isSubmittingLogin = false;
    }
});

// Resend Verification Email
resendBtn?.addEventListener('click', async () => {
    const email = lastUnverifiedEmail || loginEmail.value.trim();
    if (!isValidEmail(email)) {
        showAlert(loginAlert, 'Enter a valid email address above to resend the verification link.', 'warning');
        return;
    }

    setButtonLoading(resendBtn, true, 'Sending...');
    try {
        await resendVerificationEmail(email);
        showAlert(loginAlert, 'A new verification email has been sent. Please check your inbox and spam folder.', 'success');
        resendBox.classList.add('hidden');
    } catch (error) {
        showAlert(loginAlert, error.message || 'Could not resend verification email.', 'error');
    } finally {
        setButtonLoading(resendBtn, false);
    }
});

// Handle Forgot Password Submit
forgotForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (isSubmittingForgot) return;

    clearAlert(forgotAlert);
    const email = forgotEmail.value.trim();

    if (!email) {
        setFieldError(forgotEmail, document.getElementById('forgot-email-error'), 'Please enter your email address.');
        return;
    }
    if (!isValidEmail(email)) {
        setFieldError(forgotEmail, document.getElementById('forgot-email-error'), 'Please enter a valid email address.');
        return;
    }
    setFieldError(forgotEmail, document.getElementById('forgot-email-error'), '');

    isSubmittingForgot = true;
    setButtonLoading(forgotSubmitBtn, true, 'Sending link...');

    try {
        await sendPasswordReset(email);
        showAlert(
            forgotAlert,
            'If an account matches that email address, a password reset link has been sent. Please check your inbox.',
            'success'
        );
        forgotForm.reset();
    } catch (error) {
        showAlert(forgotAlert, error.message || 'Could not send password reset email.', 'error');
    } finally {
        setButtonLoading(forgotSubmitBtn, false);
        isSubmittingForgot = false;
    }
});

// Handle Recovery Password Reset Submit
recoveryForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (isSubmittingRecovery) return;

    clearAlert(recoveryAlert);
    const newPassword = recoveryPassword.value;
    const confirmPassword = recoveryConfirm.value;
    const strength = evaluatePasswordStrength(newPassword);
    let valid = true;

    if (!strength.isAcceptable) {
        setFieldError(
            recoveryPassword,
            document.getElementById('recovery-password-error'),
            'Use at least 8 characters including letters and a number or symbol.'
        );
        valid = false;
    } else {
        setFieldError(recoveryPassword, document.getElementById('recovery-password-error'), '');
    }

    if (confirmPassword !== newPassword) {
        setFieldError(
            recoveryConfirm,
            document.getElementById('recovery-confirm-error'),
            'Passwords do not match.'
        );
        valid = false;
    } else {
        setFieldError(recoveryConfirm, document.getElementById('recovery-confirm-error'), '');
    }

    if (!valid) return;

    isSubmittingRecovery = true;
    setButtonLoading(recoverySubmitBtn, true, 'Updating...');

    try {
        await updateUserPassword(newPassword);
        showToast('Password updated successfully!', 'success');
        window.history.replaceState({}, document.title, SITE_CONFIG.loginUrl);
        switchView('login');
        showAlert(loginAlert, 'Your password has been updated. You can now sign in with your new password.', 'success');
        recoveryForm.reset();
    } catch (error) {
        showAlert(recoveryAlert, error.message || 'Could not update your password. Please request a new reset link.', 'error');
    } finally {
        setButtonLoading(recoverySubmitBtn, false);
        isSubmittingRecovery = false;
    }
});

init();

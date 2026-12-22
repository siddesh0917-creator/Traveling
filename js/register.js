/**
 * Travelove – Customer Registration Controller (register.html)
 */

import { isSupabaseConfigured } from './supabase-client.js';
import { signUpCustomer, resendVerificationEmail } from './auth-service.js';
import { initPasswordToggles, initModals, openModal } from './auth-ui.js';
import {
    isValidEmail,
    isValidPhone,
    evaluatePasswordStrength,
    setButtonLoading,
    showAlert,
    clearAlert,
    setFieldError,
    escapeHtml,
} from './utils.js';

const configWarning = document.getElementById('config-warning');
const registerView = document.getElementById('register-view');
const successView = document.getElementById('register-success-view');
const registerForm = document.getElementById('register-form');
const registerAlert = document.getElementById('register-alert');
const successAlert = document.getElementById('success-alert');
const verificationMessage = document.getElementById('verification-message');
const submitBtn = document.getElementById('register-submit-btn');
const resendBtn = document.getElementById('resend-signup-btn');

const nameInput = document.getElementById('reg-name');
const emailInput = document.getElementById('reg-email');
const phoneInput = document.getElementById('reg-phone');
const passwordInput = document.getElementById('reg-password');
const confirmInput = document.getElementById('reg-confirm');
const termsCheckbox = document.getElementById('reg-terms');
const privacyCheckbox = document.getElementById('reg-privacy');

const strengthBars = Array.from(document.querySelectorAll('#strength-meter .strength-bar'));
const strengthLabel = document.getElementById('strength-label');

const policyModal = document.getElementById('policy-modal');
const policyTitle = document.getElementById('policy-modal-title');
const policyBody = document.getElementById('policy-modal-body');

let isSubmitting = false;
let registeredEmail = '';

function updateStrengthMeter() {
    const val = passwordInput.value;
    const { score, label, levelClass } = evaluatePasswordStrength(val);

    strengthBars.forEach((bar, index) => {
        bar.className = 'strength-bar';
        if (val && index < score) {
            bar.classList.add(levelClass);
        }
    });

    if (!val) {
        strengthLabel.textContent = 'Use 8+ chars with uppercase, lowercase, and numbers.';
        strengthLabel.style.color = '';
    } else {
        strengthLabel.textContent = `Password strength: ${label}`;
        strengthLabel.style.color =
            score >= 4 ? 'var(--tl-success)' :
            score === 3 ? 'var(--tl-info)' :
            score === 2 ? 'var(--tl-warning)' :
            'var(--tl-danger)';
    }
}

function openPolicyModal(type) {
    if (type === 'privacy') {
        policyTitle.textContent = 'Privacy Policy';
        policyBody.innerHTML = `
            <p class="mb-12">Travelove respects your privacy and protects the personal information you share when creating an account or requesting a booking.</p>
            <h3 style="font-size:15px; margin-bottom:6px;">Information We Collect</h3>
            <p class="text-muted text-small mb-12">We store your name, email address, mobile number, saved destinations/packages, booking requests, and support enquiries in our secured database.</p>
            <h3 style="font-size:15px; margin-bottom:6px;">How We Use Your Information</h3>
            <p class="text-muted text-small mb-12">Your details are used solely to manage your customer account, process travel booking requests, respond to enquiries, and provide trip support.</p>
            <h3 style="font-size:15px; margin-bottom:6px;">Security</h3>
            <p class="text-muted text-small">Passwords are managed exclusively by Supabase Authentication and are never stored in plain text. Access to your personal records is strictly restricted by Row Level Security policies.</p>
        `;
    } else {
        policyTitle.textContent = 'Terms & Conditions';
        policyBody.innerHTML = `
            <p class="mb-12">By creating a Travelove customer account, you agree to provide accurate contact information and use the platform responsibly.</p>
            <h3 style="font-size:15px; margin-bottom:6px;">Booking Requests &amp; Pricing</h3>
            <p class="text-muted text-small mb-12">Online booking requests are subject to availability and administrator confirmation. Displayed package rates are indicative starting prices per person and may vary by season or customisation.</p>
            <h3 style="font-size:15px; margin-bottom:6px;">Cancellations</h3>
            <p class="text-muted text-small mb-12">Eligible pending bookings may be cancelled from your dashboard. Confirmed bookings require a cancellation request reviewed by our team.</p>
            <h3 style="font-size:15px; margin-bottom:6px;">Account Responsibilities</h3>
            <p class="text-muted text-small">Keep your login credentials confidential and verify your email address promptly. Misuse of the platform may result in account suspension.</p>
        `;
    }
    openModal(policyModal);
}

function init() {
    initPasswordToggles();
    initModals();

    if (!isSupabaseConfigured()) {
        showAlert(
            configWarning,
            null,
            'warning',
            '<strong>Setup required:</strong> Add your Supabase Project URL and public anon key in <code>js/config.js</code> and run <code>supabase/schema.sql</code> to enable live registration.'
        );
    }

    document.querySelectorAll('[data-open-policy]').forEach((btn) => {
        btn.addEventListener('click', () => openPolicyModal(btn.dataset.openPolicy));
    });

    passwordInput.addEventListener('input', () => {
        updateStrengthMeter();
        setFieldError(passwordInput, document.getElementById('reg-password-error'), '');
    });

    [
        [nameInput, 'reg-name-error'],
        [emailInput, 'reg-email-error'],
        [phoneInput, 'reg-phone-error'],
        [confirmInput, 'reg-confirm-error'],
    ].forEach(([el, errId]) => {
        el.addEventListener('input', () => setFieldError(el, document.getElementById(errId), ''));
    });

    termsCheckbox.addEventListener('change', () => setFieldError(termsCheckbox, document.getElementById('reg-terms-error'), ''));
    privacyCheckbox.addEventListener('change', () => setFieldError(privacyCheckbox, document.getElementById('reg-privacy-error'), ''));
}

registerForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (isSubmitting) return;

    clearAlert(registerAlert);

    const fullName = nameInput.value.trim();
    const email = emailInput.value.trim();
    const phone = phoneInput.value.trim();
    const password = passwordInput.value;
    const confirmPassword = confirmInput.value;
    const acceptedTerms = termsCheckbox.checked;
    const acceptedPrivacy = privacyCheckbox.checked;

    let valid = true;

    if (!fullName || fullName.length < 2) {
        setFieldError(nameInput, document.getElementById('reg-name-error'), 'Please enter your full name (at least 2 characters).');
        valid = false;
    } else {
        setFieldError(nameInput, document.getElementById('reg-name-error'), '');
    }

    if (!email) {
        setFieldError(emailInput, document.getElementById('reg-email-error'), 'Please enter your email address.');
        valid = false;
    } else if (!isValidEmail(email)) {
        setFieldError(emailInput, document.getElementById('reg-email-error'), 'Please enter a valid email address.');
        valid = false;
    } else {
        setFieldError(emailInput, document.getElementById('reg-email-error'), '');
    }

    if (!phone) {
        setFieldError(phoneInput, document.getElementById('reg-phone-error'), 'Please enter your mobile number.');
        valid = false;
    } else if (!isValidPhone(phone)) {
        setFieldError(phoneInput, document.getElementById('reg-phone-error'), 'Please enter a valid mobile number (7–15 digits).');
        valid = false;
    } else {
        setFieldError(phoneInput, document.getElementById('reg-phone-error'), '');
    }

    const strength = evaluatePasswordStrength(password);
    if (!password) {
        setFieldError(passwordInput, document.getElementById('reg-password-error'), 'Please create a password.');
        valid = false;
    } else if (!strength.isAcceptable) {
        setFieldError(
            passwordInput,
            document.getElementById('reg-password-error'),
            'Password must be at least 8 characters with letters and at least one uppercase letter, number, or symbol.'
        );
        valid = false;
    } else {
        setFieldError(passwordInput, document.getElementById('reg-password-error'), '');
    }

    if (!confirmPassword) {
        setFieldError(confirmInput, document.getElementById('reg-confirm-error'), 'Please confirm your password.');
        valid = false;
    } else if (confirmPassword !== password) {
        setFieldError(confirmInput, document.getElementById('reg-confirm-error'), 'Passwords do not match.');
        valid = false;
    } else {
        setFieldError(confirmInput, document.getElementById('reg-confirm-error'), '');
    }

    if (!acceptedTerms) {
        setFieldError(termsCheckbox, document.getElementById('reg-terms-error'), 'You must accept the Terms & Conditions.');
        valid = false;
    } else {
        setFieldError(termsCheckbox, document.getElementById('reg-terms-error'), '');
    }

    if (!acceptedPrivacy) {
        setFieldError(privacyCheckbox, document.getElementById('reg-privacy-error'), 'You must accept the Privacy Policy.');
        valid = false;
    } else {
        setFieldError(privacyCheckbox, document.getElementById('reg-privacy-error'), '');
    }

    if (!valid) return;

    isSubmitting = true;
    setButtonLoading(submitBtn, true, 'Creating account...');

    try {
        const result = await signUpCustomer({ fullName, email, phone, password });
        registeredEmail = email;

        registerView.classList.add('hidden');
        successView.classList.remove('hidden');

        if (result.needsEmailVerification) {
            verificationMessage.innerHTML =
                `We sent a verification link to <strong>${escapeHtml(email)}</strong>. Please check your inbox (and spam folder) and click the link to activate your Travelove customer account.`;
        } else {
            verificationMessage.innerHTML =
                `Your Travelove account for <strong>${escapeHtml(email)}</strong> has been created! You can now go straight to your customer dashboard.`;
            resendBtn.classList.add('hidden');
            const loginCta = successView.querySelector('a[href="login.html"]');
            if (loginCta) {
                loginCta.href = 'dashboard.html';
                loginCta.innerHTML = 'Open Dashboard <i class="fa-solid fa-arrow-right" aria-hidden="true"></i>';
            }
        }
    } catch (error) {
        showAlert(registerAlert, error.message || 'Registration failed. Please try again.', 'error');
        if (error.isExistingEmail) {
            setFieldError(emailInput, document.getElementById('reg-email-error'), 'This email is already registered.');
        }
    } finally {
        setButtonLoading(submitBtn, false);
        isSubmitting = false;
    }
});

resendBtn?.addEventListener('click', async () => {
    if (!registeredEmail) return;
    clearAlert(successAlert);
    setButtonLoading(resendBtn, true, 'Sending...');

    try {
        await resendVerificationEmail(registeredEmail);
        showAlert(successAlert, 'Verification email re-sent. Please check your inbox.', 'success');
    } catch (error) {
        showAlert(successAlert, error.message || 'Unable to resend verification email.', 'error');
    } finally {
        setButtonLoading(resendBtn, false);
    }
});

init();

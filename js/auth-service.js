/**
 * Travelove – Authentication & Profile Service
 *
 * Security invariants:
 * - Never trusts client-supplied roles for privilege decisions.
 * - Uses Supabase Auth for credentials, verification, and password resets.
 * - Verifies admin access via database `is_admin()` RPC (SECURITY DEFINER).
 */

import {
    getSupabase,
    isSupabaseConfigured,
    setRememberPreference,
} from './supabase-client.js';
import { buildAbsoluteUrl } from './utils.js';
import { SITE_CONFIG } from './config.js';

export function mapAuthError(error, context = 'generic') {
    const raw = (error?.message || '').toLowerCase();

    if (!error) return 'An unexpected error occurred. Please try again.';

    if (raw.includes('email not confirmed')) {
        return 'Please verify your email address before signing in. Check your inbox or request a new verification link.';
    }
    if (context === 'login' && (raw.includes('invalid login credentials') || raw.includes('invalid credentials'))) {
        // Generic message avoids revealing whether an email is registered
        return 'Invalid email address or password. Please try again.';
    }
    if (raw.includes('too many requests') || raw.includes('rate limit')) {
        return 'Too many attempts. Please wait a moment before trying again.';
    }
    if (raw.includes('network') || raw.includes('fetch')) {
        return 'Unable to connect to the authentication service. Please check your internet connection and try again.';
    }
    if (context === 'register' && (raw.includes('already registered') || raw.includes('already exists'))) {
        return 'An account with this email address already exists. Please sign in or reset your password.';
    }
    if (raw.includes('weak password') || raw.includes('password should be')) {
        return 'Please choose a stronger password (at least 8 characters with letters and numbers).';
    }
    if (context === 'login') {
        return 'Unable to sign in right now. Please verify your details and try again.';
    }
    return error.message || 'An unexpected error occurred. Please try again.';
}

export async function signInCustomer({ email, password, rememberMe = true }) {
    if (!isSupabaseConfigured()) {
        throw new Error('Supabase is not configured yet. Please add your project URL and anon key in js/config.js.');
    }

    setRememberPreference(rememberMe);
    const supabase = await getSupabase();
    const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
    });

    if (error) {
        const mapped = new Error(mapAuthError(error, 'login'));
        mapped.isUnverified = (error.message || '').toLowerCase().includes('email not confirmed');
        throw mapped;
    }

    const user = data.user;
    if (!user) {
        throw new Error('Unable to complete sign-in. Please try again.');
    }

    const profile = await fetchProfile(user.id);
    if (profile && profile.status === 'suspended') {
        await supabase.auth.signOut();
        throw new Error('Your account has been suspended. Please contact Travelove support.');
    }

    return { user, session: data.session, profile };
}

export async function signUpCustomer({ fullName, email, phone, password }) {
    if (!isSupabaseConfigured()) {
        throw new Error('Supabase is not configured yet. Please add your project URL and anon key in js/config.js.');
    }

    const supabase = await getSupabase();
    const emailRedirectTo = buildAbsoluteUrl(SITE_CONFIG.loginUrl);

    // NOTE: Never pass `role` in signup metadata; database trigger forces role = 'customer'.
    const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
            emailRedirectTo,
            data: {
                full_name: fullName.trim(),
                phone: phone.trim(),
            },
        },
    });

    if (error) {
        throw new Error(mapAuthError(error, 'register'));
    }

    // Supabase returns an empty identities array when email enumeration protection
    // hides an existing registered email address.
    const isExistingEmail = Array.isArray(data?.user?.identities) && data.user.identities.length === 0;
    if (isExistingEmail) {
        const err = new Error('An account with this email address already exists. Please sign in or reset your password.');
        err.isExistingEmail = true;
        throw err;
    }

    return {
        user: data.user,
        session: data.session,
        needsEmailVerification: !data.session,
    };
}

export async function signOutUser() {
    const supabase = await getSupabase();
    if (!supabase) return;
    await supabase.auth.signOut();
}

export async function sendPasswordReset(email) {
    const supabase = await getSupabase();
    if (!supabase) {
        throw new Error('Supabase is not configured yet. Please configure js/config.js first.');
    }

    const redirectTo = buildAbsoluteUrl(`${SITE_CONFIG.loginUrl}?mode=recovery`);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
    if (error) {
        throw new Error(mapAuthError(error, 'reset'));
    }
}

export async function updateUserPassword(newPassword) {
    const supabase = await getSupabase();
    if (!supabase) {
        throw new Error('Supabase is not configured yet.');
    }
    const { data, error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
        throw new Error(mapAuthError(error, 'reset'));
    }
    return data;
}

export async function resendVerificationEmail(email) {
    const supabase = await getSupabase();
    if (!supabase) {
        throw new Error('Supabase is not configured yet.');
    }
    const emailRedirectTo = buildAbsoluteUrl(SITE_CONFIG.loginUrl);
    const { error } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
        options: { emailRedirectTo },
    });
    if (error) {
        throw new Error(mapAuthError(error, 'resend'));
    }
}

export async function fetchProfile(userId) {
    const supabase = await getSupabase();
    if (!supabase || !userId) return null;

    const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, email, phone, role, status, created_at, updated_at')
        .eq('id', userId)
        .maybeSingle();

    if (error) {
        console.error('Failed to load profile:', error.message);
        return null;
    }

    return data || null;
}

/**
 * Ensures a profile row exists for an authenticated user (fallback if signup
 * happened before the DB trigger was installed). Always inserts role = 'customer'.
 */
export async function ensureProfileExists(user) {
    let profile = await fetchProfile(user.id);
    if (profile) return profile;

    const supabase = await getSupabase();
    if (!supabase) return null;

    const meta = user.user_metadata || {};
    const fallbackName = (meta.full_name || user.email?.split('@')[0] || 'Traveler').trim();
    const fallbackPhone = meta.phone ? String(meta.phone).trim() : null;

    const { data, error } = await supabase
        .from('profiles')
        .insert({
            id: user.id,
            full_name: fallbackName,
            email: user.email || '',
            phone: fallbackPhone,
            role: 'customer',
            status: 'active',
        })
        .select('id, full_name, email, phone, role, status, created_at, updated_at')
        .maybeSingle();

    if (error) {
        console.error('Could not provision fallback profile:', error.message);
        return null;
    }

    return data || null;
}

export async function verifyIsAdmin() {
    const supabase = await getSupabase();
    if (!supabase) return false;

    const { data, error } = await supabase.rpc('is_admin');
    if (error) {
        console.error('Admin verification failed:', error.message);
        return false;
    }
    return data === true;
}

export async function updateCustomerProfile({ userId, fullName, phone }) {
    const supabase = await getSupabase();
    if (!supabase) throw new Error('Supabase is not configured yet.');

    const payload = {
        full_name: fullName.trim(),
        phone: phone ? phone.trim() : null,
    };

    const { data, error } = await supabase
        .from('profiles')
        .update(payload)
        .eq('id', userId)
        .select('id, full_name, email, phone, role, status, created_at, updated_at')
        .single();

    if (error) {
        throw new Error(error.message || 'Could not update profile. Please try again.');
    }

    return data;
}

export async function requestEmailChange(newEmail) {
    const supabase = await getSupabase();
    if (!supabase) throw new Error('Supabase is not configured yet.');

    const emailRedirectTo = buildAbsoluteUrl(SITE_CONFIG.dashboardUrl);
    const { data, error } = await supabase.auth.updateUser(
        { email: newEmail.trim() },
        { emailRedirectTo }
    );

    if (error) {
        throw new Error(mapAuthError(error, 'email'));
    }

    return data;
}

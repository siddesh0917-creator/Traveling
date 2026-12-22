/**
 * Travelove – Supabase Client Initializer
 *
 * Uses a single lazily initialized Supabase v2 client across all modules.
 * Supports "Remember me" by selecting localStorage vs sessionStorage for auth tokens.
 */

import { SUPABASE_CONFIG } from './config.js';

const REMEMBER_PREF_KEY = 'travelove_remember_me';

let clientPromise = null;
let cachedClient = null;

export function isSupabaseConfigured() {
    const url = (SUPABASE_CONFIG.url || '').trim();
    const key = (SUPABASE_CONFIG.anonKey || '').trim();

    if (!url || !key) return false;
    if (url.includes('YOUR_SUPABASE_URL') || key.includes('YOUR_SUPABASE_ANON_KEY')) return false;

    try {
        const parsed = new URL(url);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
        return false;
    }
}

export function getRememberPreference() {
    try {
        const val = localStorage.getItem(REMEMBER_PREF_KEY);
        return val === null ? true : val === 'true';
    } catch {
        return true;
    }
}

export function setRememberPreference(remember) {
    try {
        localStorage.setItem(REMEMBER_PREF_KEY, remember ? 'true' : 'false');
    } catch {
        // Ignore storage errors (private browsing restrictions)
    }
}

/**
 * Storage adapter that routes Supabase auth persistence to localStorage when
 * "Remember me" is enabled, or sessionStorage when disabled.
 */
function createAdaptiveStorage() {
    return {
        getItem(key) {
            try {
                const localVal = localStorage.getItem(key);
                if (localVal !== null) return localVal;
                return sessionStorage.getItem(key);
            } catch {
                return null;
            }
        },
        setItem(key, value) {
            try {
                if (getRememberPreference()) {
                    sessionStorage.removeItem(key);
                    localStorage.setItem(key, value);
                } else {
                    localStorage.removeItem(key);
                    sessionStorage.setItem(key, value);
                }
            } catch {
                // Ignore storage quota / privacy mode errors
            }
        },
        removeItem(key) {
            try {
                localStorage.removeItem(key);
                sessionStorage.removeItem(key);
            } catch {
                // Ignore
            }
        },
    };
}

export async function getSupabase() {
    if (!isSupabaseConfigured()) {
        return null;
    }

    if (cachedClient) {
        return cachedClient;
    }

    if (!clientPromise) {
        clientPromise = import(SUPABASE_CONFIG.cdnUrl)
            .then(({ createClient }) => {
                cachedClient = createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.anonKey, {
                    auth: {
                        persistSession: true,
                        autoRefreshToken: true,
                        detectSessionInUrl: true,
                        storage: createAdaptiveStorage(),
                    },
                });
                return cachedClient;
            })
            .catch((error) => {
                clientPromise = null;
                throw error;
            });
    }

    return clientPromise;
}

export async function getCurrentSession() {
    const supabase = await getSupabase();
    if (!supabase) return null;
    const { data, error } = await supabase.auth.getSession();
    if (error) return null;
    return data.session || null;
}

export async function getCurrentUser() {
    const supabase = await getSupabase();
    if (!supabase) return null;
    const { data, error } = await supabase.auth.getUser();
    if (error) return null;
    return data.user || null;
}

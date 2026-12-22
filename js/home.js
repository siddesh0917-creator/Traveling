/**
 * Travelove – Homepage Integration Script (index.html)
 *
 * Progressively enhances the existing homepage WITHOUT altering its layout:
 * - Updates the header account button when a customer is signed in.
 * - Adds bookmark buttons to destination & package cards (synced to Supabase).
 * - Connects package "Book Now" buttons to the authenticated dashboard flow.
 * - Gives friendly feedback on the footer newsletter form.
 */

import { getSupabase, isSupabaseConfigured, getCurrentSession } from './supabase-client.js';
import { SITE_CONFIG } from './config.js';

let supabase = null;
let currentUser = null;
const destIdBySlug = new Map();
const pkgIdBySlug = new Map();
const savedDestIds = new Set();
const savedPkgIds = new Set();

function showHomeToast(message, type = 'info') {
    let container = document.querySelector('.home-toast-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'home-toast-container';
        container.setAttribute('aria-live', 'polite');
        document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `home-toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    window.setTimeout(() => toast.remove(), 3800);
}

function updateHeaderLink(isLoggedIn) {
    const link = document.getElementById('header-account-link');
    if (!link) return;

    if (isLoggedIn) {
        link.href = SITE_CONFIG.dashboardUrl;
        link.innerHTML = '<i class="fa-solid fa-circle-user" aria-hidden="true"></i><span>Dashboard</span>';
    } else {
        link.href = SITE_CONFIG.loginUrl;
        link.innerHTML = '<i class="fa-regular fa-user" aria-hidden="true"></i><span>Login</span>';
    }
}

function updateDestButtonState(btn, isSaved) {
    btn.classList.toggle('is-saved', isSaved);
    btn.setAttribute('aria-pressed', isSaved ? 'true' : 'false');
    btn.setAttribute('aria-label', isSaved ? 'Remove destination from saved list' : 'Save destination');
    btn.title = isSaved ? 'Saved — click to remove' : 'Save destination';
    btn.innerHTML = `<i class="${isSaved ? 'fa-solid' : 'fa-regular'} fa-heart" aria-hidden="true"></i>`;
}

function updatePkgButtonState(btn, isSaved) {
    btn.classList.toggle('is-saved', isSaved);
    btn.setAttribute('aria-pressed', isSaved ? 'true' : 'false');
    btn.innerHTML = `<i class="${isSaved ? 'fa-solid' : 'fa-regular'} fa-heart" aria-hidden="true"></i> ${isSaved ? 'Saved' : 'Save'}`;
}

function injectSaveButtons() {
    document.querySelectorAll('.destination-card[data-destination-slug]').forEach((card) => {
        const slug = card.dataset.destinationSlug;
        const imgBox = card.querySelector('.destination-image');
        if (!imgBox || imgBox.querySelector('.save-chip-btn')) return;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'save-chip-btn';
        btn.dataset.slug = slug;
        updateDestButtonState(btn, savedDestIds.has(destIdBySlug.get(slug)));

        btn.addEventListener('click', () => handleToggleDestination(slug, btn));
        imgBox.appendChild(btn);
    });

    document.querySelectorAll('.package-card[data-package-slug]').forEach((card) => {
        const slug = card.dataset.packageSlug;
        const topRow = card.querySelector('.package-top');
        if (!topRow || card.querySelector('.package-save-row')) return;

        const row = document.createElement('div');
        row.className = 'package-save-row';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'package-save-btn';
        btn.dataset.slug = slug;
        updatePkgButtonState(btn, savedPkgIds.has(pkgIdBySlug.get(slug)));

        btn.addEventListener('click', () => handleTogglePackage(slug, btn));
        row.appendChild(btn);
        topRow.insertAdjacentElement('afterend', row);

        // Route "Book Now" cleanly to the customer dashboard booking section when signed in
        const bookLink = card.querySelector('.package-btn');
        if (bookLink) {
            bookLink.addEventListener('click', (event) => {
                if (currentUser) {
                    event.preventDefault();
                    window.location.href = `${SITE_CONFIG.dashboardUrl}?section=bookings`;
                } else if (isSupabaseConfigured()) {
                    event.preventDefault();
                    window.location.href = `${SITE_CONFIG.loginUrl}?next=${encodeURIComponent(`${SITE_CONFIG.dashboardUrl}?section=bookings`)}`;
                }
            });
        }
    });
}

async function handleToggleDestination(slug, btn) {
    if (!isSupabaseConfigured()) {
        showHomeToast('Configure Supabase in js/config.js to save destinations to your account.', 'info');
        return;
    }
    if (!currentUser) {
        window.location.href = `${SITE_CONFIG.loginUrl}?reason=auth_required&next=${encodeURIComponent('index.html#destinations')}`;
        return;
    }

    const destId = destIdBySlug.get(slug);
    if (!destId) {
        showHomeToast('This destination is not yet seeded in the database.', 'error');
        return;
    }

    btn.disabled = true;
    try {
        if (savedDestIds.has(destId)) {
            const { error } = await supabase
                .from('saved_destinations')
                .delete()
                .eq('user_id', currentUser.id)
                .eq('destination_id', destId);
            if (error) throw error;
            savedDestIds.delete(destId);
            updateDestButtonState(btn, false);
            showHomeToast('Removed from your saved destinations.', 'info');
        } else {
            const { error } = await supabase
                .from('saved_destinations')
                .insert({ user_id: currentUser.id, destination_id: destId });
            if (error) throw error;
            savedDestIds.add(destId);
            updateDestButtonState(btn, true);
            showHomeToast('Destination saved to your dashboard!', 'success');
        }
    } catch (error) {
        console.error(error);
        showHomeToast('Could not update saved destinations. Please try again.', 'error');
    } finally {
        btn.disabled = false;
    }
}

async function handleTogglePackage(slug, btn) {
    if (!isSupabaseConfigured()) {
        showHomeToast('Configure Supabase in js/config.js to save packages to your account.', 'info');
        return;
    }
    if (!currentUser) {
        window.location.href = `${SITE_CONFIG.loginUrl}?reason=auth_required&next=${encodeURIComponent('index.html#packages')}`;
        return;
    }

    const pkgId = pkgIdBySlug.get(slug);
    if (!pkgId) {
        showHomeToast('This package is not yet seeded in the database.', 'error');
        return;
    }

    btn.disabled = true;
    try {
        if (savedPkgIds.has(pkgId)) {
            const { error } = await supabase
                .from('saved_packages')
                .delete()
                .eq('user_id', currentUser.id)
                .eq('package_id', pkgId);
            if (error) throw error;
            savedPkgIds.delete(pkgId);
            updatePkgButtonState(btn, false);
            showHomeToast('Removed from your saved packages.', 'info');
        } else {
            const { error } = await supabase
                .from('saved_packages')
                .insert({ user_id: currentUser.id, package_id: pkgId });
            if (error) throw error;
            savedPkgIds.add(pkgId);
            updatePkgButtonState(btn, true);
            showHomeToast('Package saved to your dashboard!', 'success');
        }
    } catch (error) {
        console.error(error);
        showHomeToast('Could not update saved packages. Please try again.', 'error');
    } finally {
        btn.disabled = false;
    }
}

function bindNewsletterForm() {
    const form = document.querySelector('form.subscribe');
    if (!form) return;
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        const input = form.querySelector('input[type="email"]');
        const email = input?.value?.trim() || '';
        if (!email) return;
        showHomeToast('Thank you for subscribing to Travelove updates!', 'success');
        form.reset();
    });
}

async function init() {
    bindNewsletterForm();

    if (isSupabaseConfigured()) {
        try {
            supabase = await getSupabase();
            const session = await getCurrentSession();
            currentUser = session?.user || null;
            updateHeaderLink(Boolean(currentUser));

            const [destsRes, pkgsRes] = await Promise.all([
                supabase.from('destinations').select('id, slug').eq('is_active', true),
                supabase.from('packages').select('id, slug').eq('is_active', true),
            ]);

            (destsRes.data || []).forEach((d) => destIdBySlug.set(d.slug, d.id));
            (pkgsRes.data || []).forEach((p) => pkgIdBySlug.set(p.slug, p.id));

            if (currentUser) {
                const [savedDestsRes, savedPkgsRes] = await Promise.all([
                    supabase.from('saved_destinations').select('destination_id').eq('user_id', currentUser.id),
                    supabase.from('saved_packages').select('package_id').eq('user_id', currentUser.id),
                ]);
                (savedDestsRes.data || []).forEach((r) => savedDestIds.add(r.destination_id));
                (savedPkgsRes.data || []).forEach((r) => savedPkgIds.add(r.package_id));
            }
        } catch (error) {
            console.warn('Travelove homepage auth/catalog sync skipped:', error.message);
        }
    }

    injectSaveButtons();
}

init();

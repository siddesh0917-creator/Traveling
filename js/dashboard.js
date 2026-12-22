/**
 * Travelove – Customer Dashboard Controller (dashboard.html)
 */

import { getSupabase, isSupabaseConfigured, getCurrentSession } from './supabase-client.js';
import {
    ensureProfileExists,
    updateCustomerProfile,
    requestEmailChange,
    signOutUser,
    verifyIsAdmin,
} from './auth-service.js';
import { initSidebarDrawer, initModals, openModal, closeModal } from './auth-ui.js';
import {
    escapeHtml,
    sanitizeImageUrl,
    sanitizePageUrl,
    isValidEmail,
    isValidPhone,
    formatDate,
    formatDateTime,
    formatCurrency,
    getInitials,
    renderStatusBadge,
    getTodayIsoDate,
    isFutureOrTodayDate,
    setButtonLoading,
    showAlert,
    clearAlert,
    setFieldError,
    showToast,
} from './utils.js';
import { SITE_CONFIG, SUPPORT_CONFIG } from './config.js';
import { PACKAGES_CATALOG } from './catalog.js';

const SECTION_TITLES = {
    overview: 'Overview',
    profile: 'My Profile',
    destinations: 'Saved Destinations',
    packages: 'Saved Packages',
    bookings: 'Booking Requests',
    history: 'Booking History',
    enquiries: 'Enquiry History',
    support: 'Customer Support',
};

const state = {
    supabase: null,
    user: null,
    profile: null,
    destinationsCatalog: [],
    packagesCatalog: [],
    savedDestinations: [],
    savedPackages: [],
    bookings: [],
    enquiries: [],
    cancelTargetBooking: null,
    isEditingProfile: false,
};

let drawer = { close: () => {} };

const authGate = document.getElementById('auth-gate');
const authGateContent = document.getElementById('auth-gate-content');
const dashboardShell = document.getElementById('dashboard-shell');
const globalAlert = document.getElementById('global-alert');
const topbarTitle = document.getElementById('topbar-title');

function showGateError(title, message, primaryHref = SITE_CONFIG.loginUrl, primaryLabel = 'Go to Sign In') {
    authGateContent.innerHTML = `
        <div class="verification-icon danger" style="margin: 0 auto 16px;">
            <i class="fa-solid fa-lock" aria-hidden="true"></i>
        </div>
        <h1 style="font-size:21px; margin-bottom:8px;">${escapeHtml(title)}</h1>
        <p class="text-muted text-small mb-24" style="line-height:1.55;">${escapeHtml(message)}</p>
        <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap;">
            <a href="${escapeHtml(primaryHref)}" class="btn btn-primary">${escapeHtml(primaryLabel)}</a>
            <a href="${escapeHtml(SITE_CONFIG.homepageUrl)}" class="btn btn-outline">Back to Home</a>
        </div>
    `;
}

function activateSection(sectionKey) {
    const key = SECTION_TITLES[sectionKey] ? sectionKey : 'overview';

    document.querySelectorAll('.panel-section').forEach((sec) => {
        sec.classList.toggle('is-active', sec.id === `section-${key}`);
    });
    document.querySelectorAll('.sidebar-link[data-section]').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.section === key);
    });

    topbarTitle.textContent = SECTION_TITLES[key];
    drawer.close();
}

function splitBookings(bookings) {
    const today = getTodayIsoDate();
    const active = [];
    const history = [];

    for (const booking of bookings) {
        const isTerminal = booking.status === 'cancelled' || booking.status === 'rejected';
        const isPast = booking.travel_end_date && String(booking.travel_end_date).slice(0, 10) < today;
        if (isTerminal || isPast || booking.completed_at) {
            history.push(booking);
        } else {
            active.push(booking);
        }
    }
    return { active, history };
}

function updateProfileUi() {
    const p = state.profile;
    const u = state.user;
    const fullName = p?.full_name || u?.user_metadata?.full_name || u?.email?.split('@')[0] || 'Traveler';
    const firstName = fullName.trim().split(/\s+/)[0];
    const email = p?.email || u?.email || '';
    const phone = p?.phone || 'Not provided';
    const createdAt = formatDate(p?.created_at || u?.created_at);
    const initials = getInitials(fullName, email);
    const isVerified = Boolean(u?.email_confirmed_at);

    document.getElementById('sidebar-avatar').textContent = initials;
    document.getElementById('sidebar-user-name').textContent = fullName;
    document.getElementById('sidebar-user-email').textContent = email;

    document.getElementById('welcome-heading').textContent = `Welcome back, ${firstName}!`;
    document.getElementById('welcome-email').textContent = email;
    document.getElementById('welcome-joined').textContent = createdAt;

    document.getElementById('profile-avatar').textContent = initials;
    document.getElementById('profile-display-name').textContent = fullName;
    document.getElementById('profile-display-email').textContent = email;

    document.getElementById('info-full-name').textContent = fullName;
    document.getElementById('info-email').textContent = email;
    document.getElementById('info-phone').textContent = phone;
    document.getElementById('info-created-at').textContent = createdAt;

    const badgesHtml = [
        renderStatusBadge(p?.status || 'active'),
        isVerified
            ? '<span class="badge badge-confirmed"><i class="fa-solid fa-envelope-circle-check" aria-hidden="true"></i>Email Verified</span>'
            : '<span class="badge badge-pending"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>Email Unverified</span>',
    ].join('');
    document.getElementById('profile-badges').innerHTML = badgesHtml;
}

function updateStatsUi() {
    const { active } = splitBookings(state.bookings);
    document.getElementById('stat-saved-destinations').textContent = state.savedDestinations.length;
    document.getElementById('stat-saved-packages').textContent = state.savedPackages.length;
    document.getElementById('stat-active-bookings').textContent = active.length;
    document.getElementById('stat-total-enquiries').textContent = state.enquiries.length;

    document.getElementById('nav-count-destinations').textContent = state.savedDestinations.length;
    document.getElementById('nav-count-packages').textContent = state.savedPackages.length;
    document.getElementById('nav-count-bookings').textContent = active.length;
    document.getElementById('nav-count-enquiries').textContent = state.enquiries.length;
}

function renderOverviewLists() {
    const { active } = splitBookings(state.bookings);
    const bookingsEl = document.getElementById('overview-recent-bookings');
    const enquiriesEl = document.getElementById('overview-recent-enquiries');

    if (active.length === 0) {
        bookingsEl.innerHTML = `
            <div class="empty-state" style="padding:26px 12px;">
                <p style="margin-bottom:12px;">No active booking requests yet.</p>
                <button type="button" class="btn btn-primary btn-sm" data-open-booking-modal>Request Your First Trip</button>
            </div>
        `;
    } else {
        bookingsEl.innerHTML = `<div class="compact-list">${active.slice(0, 4).map((b) => `
            <div class="compact-item">
                <div class="compact-item-main">
                    <div class="compact-item-title">${escapeHtml(b.package_name || b.destination_name)}</div>
                    <div class="compact-item-meta">
                        <span class="ref-code">${escapeHtml(b.booking_ref)}</span>
                        &middot; ${escapeHtml(formatDate(b.travel_start_date))}
                    </div>
                </div>
                ${renderStatusBadge(b.status)}
            </div>
        `).join('')}</div>`;
    }

    if (state.enquiries.length === 0) {
        enquiriesEl.innerHTML = `
            <div class="empty-state" style="padding:26px 12px;">
                <p style="margin-bottom:12px;">You have not submitted any enquiries yet.</p>
                <button type="button" class="btn btn-secondary btn-sm" data-open-enquiry-modal>Ask a Question</button>
            </div>
        `;
    } else {
        enquiriesEl.innerHTML = `<div class="compact-list">${state.enquiries.slice(0, 4).map((e) => `
            <div class="compact-item">
                <div class="compact-item-main">
                    <div class="compact-item-title">${escapeHtml(e.subject)}</div>
                    <div class="compact-item-meta">
                        <span class="ref-code">${escapeHtml(e.enquiry_ref)}</span>
                        &middot; ${escapeHtml(formatDate(e.created_at))}
                    </div>
                </div>
                ${renderStatusBadge(e.status)}
            </div>
        `).join('')}</div>`;
    }

    bindDynamicModalTriggers(bookingsEl);
    bindDynamicModalTriggers(enquiriesEl);
}

function renderSavedDestinations() {
    const container = document.getElementById('saved-destinations-container');

    if (state.savedDestinations.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon"><i class="fa-solid fa-map-location-dot" aria-hidden="true"></i></div>
                <h3>No saved destinations yet</h3>
                <p>Explore Travelove destinations and click the bookmark button to keep your dream places handy.</p>
                <a href="index.html#destinations" class="btn btn-primary">Explore Destinations</a>
            </div>
        `;
        return;
    }

    container.innerHTML = `
        <div class="trip-grid">
            ${state.savedDestinations.map((row) => {
                const d = row.destinations;
                if (!d) return '';
                return `
                    <article class="trip-card">
                        <div class="trip-card-media">
                            <img src="${escapeHtml(sanitizeImageUrl(d.image_url))}" alt="${escapeHtml(d.name)}" loading="lazy">
                            ${d.rating ? `<span class="trip-card-badge"><i class="fa-solid fa-star" aria-hidden="true"></i>${escapeHtml(d.rating)}</span>` : ''}
                        </div>
                        <div class="trip-card-body">
                            <div class="trip-card-loc">
                                <i class="fa-solid fa-location-dot" aria-hidden="true"></i>
                                ${escapeHtml(d.location)}
                            </div>
                            <h3 class="trip-card-title">${escapeHtml(d.name)}</h3>
                            <p class="trip-card-desc">${escapeHtml(d.description)}</p>
                            <div class="trip-card-actions">
                                <a href="${escapeHtml(sanitizePageUrl(d.page_url, 'index.html#destinations'))}" class="btn btn-secondary btn-sm">
                                    View Destination
                                </a>
                                <button type="button" class="btn btn-danger-outline btn-sm" data-remove-dest="${escapeHtml(row.id)}">
                                    <i class="fa-regular fa-trash-can" aria-hidden="true"></i>
                                    Remove
                                </button>
                            </div>
                        </div>
                    </article>
                `;
            }).join('')}
        </div>
    `;

    container.querySelectorAll('[data-remove-dest]').forEach((btn) => {
        btn.addEventListener('click', () => removeSavedDestination(btn.dataset.removeDest, btn));
    });
}

function renderSavedPackages() {
    const container = document.getElementById('saved-packages-container');

    if (state.savedPackages.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon"><i class="fa-solid fa-suitcase-rolling" aria-hidden="true"></i></div>
                <h3>No saved travel packages yet</h3>
                <p>Save packages from the Travelove homepage to compare itineraries and submit booking requests anytime.</p>
                <a href="index.html#packages" class="btn btn-primary">Browse Packages</a>
            </div>
        `;
        return;
    }

    container.innerHTML = `
        <div class="trip-grid">
            ${state.savedPackages.map((row) => {
                const pkg = row.packages;
                if (!pkg) return '';
                return `
                    <article class="trip-card">
                        <div class="trip-card-media">
                            <img src="${escapeHtml(sanitizeImageUrl(pkg.image_url))}" alt="${escapeHtml(pkg.name)}" loading="lazy">
                            <span class="trip-card-badge">${escapeHtml(pkg.duration)}</span>
                        </div>
                        <div class="trip-card-body">
                            <div class="trip-card-loc">
                                <i class="fa-solid fa-location-dot" aria-hidden="true"></i>
                                ${escapeHtml(pkg.destination)}
                            </div>
                            <h3 class="trip-card-title">${escapeHtml(pkg.name)}</h3>
                            <p class="trip-card-desc">${escapeHtml(pkg.description)}</p>
                            <div class="trip-card-price">
                                ${escapeHtml(formatCurrency(pkg.price_usd))} <span>/ ${escapeHtml(pkg.price_unit || 'person')}</span>
                            </div>
                            <div class="trip-card-actions">
                                <button type="button" class="btn btn-primary btn-sm" data-book-pkg-id="${escapeHtml(pkg.id)}">
                                    Book
                                </button>
                                <a href="${escapeHtml(sanitizePageUrl(pkg.page_url, 'index.html#packages'))}" class="btn btn-outline btn-sm">
                                    Details
                                </a>
                                <button type="button" class="btn btn-danger-outline btn-sm" data-remove-pkg="${escapeHtml(row.id)}" aria-label="Remove ${escapeHtml(pkg.name)}">
                                    <i class="fa-regular fa-trash-can" aria-hidden="true"></i>
                                </button>
                            </div>
                        </div>
                    </article>
                `;
            }).join('')}
        </div>
    `;

    container.querySelectorAll('[data-remove-pkg]').forEach((btn) => {
        btn.addEventListener('click', () => removeSavedPackage(btn.dataset.removePkg, btn));
    });
    container.querySelectorAll('[data-book-pkg-id]').forEach((btn) => {
        btn.addEventListener('click', () => openBookingModalWithPackage(btn.dataset.bookPkgId));
    });
}

function isBookingEligibleForCancellation(booking) {
    if (!booking) return false;
    if (booking.status !== 'pending' && booking.status !== 'confirmed') return false;
    if (booking.cancellation_requested && booking.status === 'confirmed') return false;
    return isFutureOrTodayDate(booking.travel_start_date);
}

function renderActiveBookings() {
    const container = document.getElementById('active-bookings-container');
    const { active } = splitBookings(state.bookings);

    if (active.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon"><i class="fa-solid fa-calendar-check" aria-hidden="true"></i></div>
                <h3>No active booking requests</h3>
                <p>Ready for your next getaway? Submit a booking request and our specialists will confirm availability.</p>
                <button type="button" class="btn btn-primary" data-open-booking-modal>New Booking Request</button>
            </div>
        `;
        bindDynamicModalTriggers(container);
        return;
    }

    container.innerHTML = `
        <div class="table-wrap">
            <table class="data-table">
                <thead>
                    <tr>
                        <th>Reference</th>
                        <th>Trip</th>
                        <th>Travel Dates</th>
                        <th>Travellers</th>
                        <th>Requested</th>
                        <th>Status</th>
                        <th>Actions</th>
                    </tr>
                </thead>
                <tbody>
                    ${active.map((b) => `
                        <tr>
                            <td><span class="ref-code">${escapeHtml(b.booking_ref)}</span></td>
                            <td>
                                <div class="cell-primary">${escapeHtml(b.package_name || b.destination_name)}</div>
                                <div class="cell-secondary">${escapeHtml(b.destination_name)}</div>
                            </td>
                            <td>
                                <div>${escapeHtml(formatDate(b.travel_start_date))}</div>
                                <div class="cell-secondary">to ${escapeHtml(formatDate(b.travel_end_date))}</div>
                            </td>
                            <td>${escapeHtml(b.travellers)}</td>
                            <td>${escapeHtml(formatDate(b.created_at))}</td>
                            <td>
                                <div class="status-row">
                                    ${renderStatusBadge(b.status)}
                                    ${b.cancellation_requested && b.status === 'confirmed'
                                        ? '<span class="badge badge-pending">Cancel Requested</span>'
                                        : ''}
                                </div>
                            </td>
                            <td>
                                <div class="table-actions">
                                    <button type="button" class="btn btn-outline btn-sm" data-view-booking="${escapeHtml(b.id)}">Details</button>
                                    ${isBookingEligibleForCancellation(b)
                                        ? `<button type="button" class="btn btn-danger-outline btn-sm" data-cancel-booking="${escapeHtml(b.id)}">Cancel</button>`
                                        : ''}
                                </div>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;

    container.querySelectorAll('[data-view-booking]').forEach((btn) => {
        btn.addEventListener('click', () => openBookingDetailsModal(btn.dataset.viewBooking));
    });
    container.querySelectorAll('[data-cancel-booking]').forEach((btn) => {
        btn.addEventListener('click', () => openCancelBookingModal(btn.dataset.cancelBooking));
    });
}

function renderBookingHistory() {
    const container = document.getElementById('booking-history-container');
    const { history } = splitBookings(state.bookings);

    if (history.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon"><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i></div>
                <h3>No booking history yet</h3>
                <p>Completed, rejected, or cancelled bookings will appear here for your records.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = `
        <div class="table-wrap">
            <table class="data-table">
                <thead>
                    <tr>
                        <th>Reference</th>
                        <th>Destination</th>
                        <th>Travel Dates</th>
                        <th>Travellers</th>
                        <th>Final Status</th>
                        <th>Details</th>
                    </tr>
                </thead>
                <tbody>
                    ${history.map((b) => `
                        <tr>
                            <td><span class="ref-code">${escapeHtml(b.booking_ref)}</span></td>
                            <td>
                                <div class="cell-primary">${escapeHtml(b.destination_name)}</div>
                                ${b.package_name ? `<div class="cell-secondary">${escapeHtml(b.package_name)}</div>` : ''}
                            </td>
                            <td>${escapeHtml(formatDate(b.travel_start_date))} – ${escapeHtml(formatDate(b.travel_end_date))}</td>
                            <td>${escapeHtml(b.travellers)}</td>
                            <td>${renderStatusBadge(b.status)}</td>
                            <td>
                                <button type="button" class="btn btn-outline btn-sm" data-view-booking="${escapeHtml(b.id)}">View</button>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;

    container.querySelectorAll('[data-view-booking]').forEach((btn) => {
        btn.addEventListener('click', () => openBookingDetailsModal(btn.dataset.viewBooking));
    });
}

function renderEnquiries() {
    const container = document.getElementById('enquiries-container');

    if (state.enquiries.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon"><i class="fa-regular fa-envelope" aria-hidden="true"></i></div>
                <h3>No enquiries submitted yet</h3>
                <p>Have questions about a destination, pricing, or visa support? Send us a message anytime.</p>
                <button type="button" class="btn btn-primary" data-open-enquiry-modal>Submit Enquiry</button>
            </div>
        `;
        bindDynamicModalTriggers(container);
        return;
    }

    container.innerHTML = state.enquiries.map((e) => `
        <article class="enquiry-item">
            <div class="enquiry-item-header">
                <div>
                    <div class="status-row mb-12" style="margin-bottom:6px;">
                        <span class="ref-code">${escapeHtml(e.enquiry_ref)}</span>
                        ${renderStatusBadge(e.status)}
                    </div>
                    <h3 style="font-size:16.5px; color:var(--tl-ink);">${escapeHtml(e.subject)}</h3>
                    <p class="text-muted text-small" style="margin-top:3px;">
                        ${[e.destination_name, e.package_name].filter(Boolean).map(escapeHtml).join(' &middot; ') || 'General Enquiry'}
                        &middot; Submitted ${escapeHtml(formatDateTime(e.created_at))}
                    </p>
                </div>
            </div>
            <p class="enquiry-message">${escapeHtml(e.message)}</p>
            ${e.admin_response ? `
                <div class="enquiry-response">
                    <div class="enquiry-response-label">
                        <i class="fa-solid fa-reply" aria-hidden="true"></i>
                        Travelove Team Response
                        ${e.responded_at ? `<span class="text-muted" style="font-weight:400;">&middot; ${escapeHtml(formatDateTime(e.responded_at))}</span>` : ''}
                    </div>
                    <div style="white-space:pre-line;">${escapeHtml(e.admin_response)}</div>
                </div>
            ` : ''}
        </article>
    `).join('');
}

function setupSupportSection() {
    const waBtn = document.getElementById('support-whatsapp-btn');
    const waDesc = document.getElementById('support-whatsapp-desc');
    const emailBtn = document.getElementById('support-email-btn');
    const emailDesc = document.getElementById('support-email-desc');
    const hoursNote = document.getElementById('support-hours-note');

    const waNumber = (SUPPORT_CONFIG.whatsappNumber || '').replace(/\D/g, '');
    if (waNumber) {
        const msg = encodeURIComponent(SUPPORT_CONFIG.whatsappDefaultMessage || 'Hello Travelove Support!');
        waBtn.href = `https://wa.me/${waNumber}?text=${msg}`;
        waDesc.textContent = SUPPORT_CONFIG.phone
            ? `Reach us on WhatsApp at ${SUPPORT_CONFIG.phone}.`
            : 'Connect with Travelove quickly on WhatsApp for trip support.';
    } else {
        waBtn.href = '#';
        waBtn.classList.remove('btn-whatsapp');
        waBtn.classList.add('btn-outline');
        waBtn.setAttribute('aria-disabled', 'true');
        waBtn.textContent = 'WhatsApp Not Configured';
        waDesc.textContent = 'WhatsApp support contact can be configured in js/config.js (SUPPORT_CONFIG.whatsappNumber).';
        waBtn.addEventListener('click', (e) => {
            e.preventDefault();
            showToast('WhatsApp support is not configured yet. Please use the Contact Support enquiry form.', 'info');
        });
    }

    const email = (SUPPORT_CONFIG.email || '').trim();
    if (email && isValidEmail(email)) {
        emailBtn.href = `mailto:${email}?subject=${encodeURIComponent('Travelove Customer Support')}`;
        emailBtn.textContent = email;
        emailDesc.textContent = 'Send us an email directly for detailed itinerary requests or booking questions.';
    } else {
        emailBtn.href = '#';
        emailBtn.setAttribute('aria-disabled', 'true');
        emailBtn.textContent = 'Email Not Configured';
        emailDesc.textContent = 'Support email can be configured in js/config.js (SUPPORT_CONFIG.email).';
        emailBtn.addEventListener('click', (e) => {
            e.preventDefault();
            showToast('Direct support email is not configured yet. Please use the Contact Support enquiry form.', 'info');
        });
    }

    hoursNote.textContent = SUPPORT_CONFIG.supportHours || '';
}

function populatePackageDropdowns() {
    const pkgs = state.packagesCatalog.length ? state.packagesCatalog : PACKAGES_CATALOG;
    const bookingSelect = document.getElementById('booking-package');
    const enquirySelect = document.getElementById('enquiry-package');

    const bookingOptions = ['<option value="">Custom Destination Trip</option>'].concat(
        pkgs.map((p) => `<option value="${escapeHtml(p.id || p.slug)}">${escapeHtml(p.name)} (${escapeHtml(p.destination)} – ${escapeHtml(formatCurrency(p.price_usd))})</option>`)
    );
    bookingSelect.innerHTML = bookingOptions.join('');

    const enquiryOptions = ['<option value="">None / General</option>'].concat(
        pkgs.map((p) => `<option value="${escapeHtml(p.name)}">${escapeHtml(p.name)} (${escapeHtml(p.destination)})</option>`)
    );
    enquirySelect.innerHTML = enquiryOptions.join('');
}

function updateBookingEstimateHint() {
    const hint = document.getElementById('booking-estimate-hint');
    const selectedId = document.getElementById('booking-package').value;
    const travellers = Math.max(1, parseInt(document.getElementById('booking-travellers').value || '1', 10));
    const pkg = state.packagesCatalog.find((p) => p.id === selectedId);
    if (pkg && pkg.price_usd !== undefined) {
        const est = Number(pkg.price_usd) * travellers;
        hint.textContent = `Estimated starting total: ${formatCurrency(est)} (${formatCurrency(pkg.price_usd)} × ${travellers} traveller${travellers === 1 ? '' : 's'}). Final rate confirmed by admin.`;
    } else {
        hint.textContent = 'Custom trips receive a personalised quote after admin review.';
    }
}

function openBookingModalWithPackage(packageId = '') {
    const form = document.getElementById('booking-form');
    form.reset();
    clearAlert(document.getElementById('booking-form-alert'));
    setFieldError(document.getElementById('booking-destination'), document.getElementById('booking-destination-error'), '');
    setFieldError(document.getElementById('booking-start'), document.getElementById('booking-start-error'), '');
    setFieldError(document.getElementById('booking-end'), document.getElementById('booking-end-error'), '');

    const today = getTodayIsoDate();
    document.getElementById('booking-start').min = today;
    document.getElementById('booking-end').min = today;
    document.getElementById('booking-travellers').value = '2';

    if (packageId) {
        const pkg = state.packagesCatalog.find((p) => p.id === packageId || p.slug === packageId);
        if (pkg) {
            document.getElementById('booking-package').value = pkg.id || pkg.slug;
            document.getElementById('booking-destination').value = pkg.destination || '';
        }
    }

    updateBookingEstimateHint();
    openModal(document.getElementById('booking-modal'));
}

function openBookingDetailsModal(bookingId) {
    const booking = state.bookings.find((b) => b.id === bookingId);
    if (!booking) return;

    const body = document.getElementById('booking-detail-body');
    const footer = document.getElementById('booking-detail-footer');

    body.innerHTML = `
        <div class="status-row mb-16">
            <span class="ref-code">${escapeHtml(booking.booking_ref)}</span>
            ${renderStatusBadge(booking.status)}
            ${booking.cancellation_requested && booking.status === 'confirmed'
                ? '<span class="badge badge-pending">Cancellation Pending Review</span>'
                : ''}
        </div>
        <div class="detail-grid">
            <div class="detail-item">
                <div class="detail-item-label">Destination</div>
                <div class="detail-item-value">${escapeHtml(booking.destination_name)}</div>
            </div>
            <div class="detail-item">
                <div class="detail-item-label">Package</div>
                <div class="detail-item-value">${escapeHtml(booking.package_name || 'Custom Trip')}</div>
            </div>
            <div class="detail-item">
                <div class="detail-item-label">Travel Start Date</div>
                <div class="detail-item-value">${escapeHtml(formatDate(booking.travel_start_date))}</div>
            </div>
            <div class="detail-item">
                <div class="detail-item-label">Travel End Date</div>
                <div class="detail-item-value">${escapeHtml(formatDate(booking.travel_end_date))}</div>
            </div>
            <div class="detail-item">
                <div class="detail-item-label">Travellers</div>
                <div class="detail-item-value">${escapeHtml(booking.travellers)}</div>
            </div>
            <div class="detail-item">
                <div class="detail-item-label">Estimated Total</div>
                <div class="detail-item-value">${escapeHtml(booking.estimated_total_usd ? formatCurrency(booking.estimated_total_usd) : 'Quote on review')}</div>
            </div>
            <div class="detail-item">
                <div class="detail-item-label">Requested On</div>
                <div class="detail-item-value">${escapeHtml(formatDateTime(booking.created_at))}</div>
            </div>
            <div class="detail-item">
                <div class="detail-item-label">Last Updated</div>
                <div class="detail-item-value">${escapeHtml(formatDateTime(booking.updated_at))}</div>
            </div>
        </div>
        ${booking.special_requests ? `
            <div class="detail-item mb-12">
                <div class="detail-item-label">Your Special Requests</div>
                <div class="detail-item-value" style="font-weight:400; white-space:pre-line;">${escapeHtml(booking.special_requests)}</div>
            </div>
        ` : ''}
        ${booking.cancellation_reason ? `
            <div class="detail-item mb-12">
                <div class="detail-item-label">Cancellation Reason</div>
                <div class="detail-item-value" style="font-weight:400; white-space:pre-line;">${escapeHtml(booking.cancellation_reason)}</div>
            </div>
        ` : ''}
        ${booking.admin_notes ? `
            <div class="enquiry-response">
                <div class="enquiry-response-label"><i class="fa-solid fa-shield-halved" aria-hidden="true"></i> Notes from Travelove</div>
                <div style="white-space:pre-line;">${escapeHtml(booking.admin_notes)}</div>
            </div>
        ` : ''}
    `;

    footer.innerHTML = `
        ${isBookingEligibleForCancellation(booking)
            ? `<button type="button" class="btn btn-danger-outline" id="detail-cancel-trigger">Request Cancellation</button>`
            : ''}
        <button type="button" class="btn btn-primary" data-modal-close>Close</button>
    `;
    footer.querySelector('[data-modal-close]')?.addEventListener('click', () => {
        closeModal(document.getElementById('booking-detail-modal'));
    });
    footer.querySelector('#detail-cancel-trigger')?.addEventListener('click', () => {
        closeModal(document.getElementById('booking-detail-modal'));
        openCancelBookingModal(booking.id);
    });

    openModal(document.getElementById('booking-detail-modal'));
}

function openCancelBookingModal(bookingId) {
    const booking = state.bookings.find((b) => b.id === bookingId);
    if (!booking) return;

    state.cancelTargetBooking = booking;
    clearAlert(document.getElementById('cancel-booking-alert'));
    document.getElementById('cancel-reason').value = '';

    const desc = document.getElementById('cancel-booking-description');
    if (booking.status === 'pending') {
        desc.textContent = `Because booking ${booking.booking_ref} is still pending confirmation, it will be cancelled immediately.`;
    } else {
        desc.textContent = `Booking ${booking.booking_ref} is already confirmed. Submitting this form sends a cancellation request for our administrator team to review and confirm.`;
    }

    openModal(document.getElementById('cancel-booking-modal'));
}

function openEnquiryModal() {
    document.getElementById('enquiry-form').reset();
    clearAlert(document.getElementById('enquiry-form-alert'));
    setFieldError(document.getElementById('enquiry-subject'), document.getElementById('enquiry-subject-error'), '');
    setFieldError(document.getElementById('enquiry-message'), document.getElementById('enquiry-message-error'), '');
    openModal(document.getElementById('enquiry-modal'));
}

function bindDynamicModalTriggers(root = document) {
    root.querySelectorAll('[data-open-booking-modal]').forEach((btn) => {
        if (btn.dataset.bound === 'true') return;
        btn.dataset.bound = 'true';
        btn.addEventListener('click', () => openBookingModalWithPackage());
    });
    root.querySelectorAll('[data-open-enquiry-modal]').forEach((btn) => {
        if (btn.dataset.bound === 'true') return;
        btn.dataset.bound = 'true';
        btn.addEventListener('click', openEnquiryModal);
    });
}

async function loadAllDashboardData() {
    clearAlert(globalAlert);
    const supabase = state.supabase;
    const uid = state.user.id;

    const [
        destCatalogRes,
        pkgCatalogRes,
        savedDestRes,
        savedPkgRes,
        bookingsRes,
        enquiriesRes,
    ] = await Promise.all([
        supabase.from('destinations').select('*').eq('is_active', true).order('sort_order', { ascending: true }),
        supabase.from('packages').select('*').eq('is_active', true).order('sort_order', { ascending: true }),
        supabase
            .from('saved_destinations')
            .select('id, created_at, destinations ( id, slug, name, location, description, image_url, rating, page_url )')
            .eq('user_id', uid)
            .order('created_at', { ascending: false }),
        supabase
            .from('saved_packages')
            .select('id, created_at, packages ( id, slug, name, destination, duration, description, price_usd, price_unit, image_url, page_url )')
            .eq('user_id', uid)
            .order('created_at', { ascending: false }),
        supabase
            .from('bookings')
            .select('*')
            .eq('user_id', uid)
            .order('created_at', { ascending: false }),
        supabase
            .from('enquiries')
            .select('*')
            .eq('user_id', uid)
            .order('created_at', { ascending: false }),
    ]);

    const errors = [
        destCatalogRes.error,
        pkgCatalogRes.error,
        savedDestRes.error,
        savedPkgRes.error,
        bookingsRes.error,
        enquiriesRes.error,
    ].filter(Boolean);

    if (errors.length > 0) {
        console.error('Dashboard load errors:', errors);
        showAlert(globalAlert, 'Some account data could not be loaded. Please refresh or verify your database schema.', 'warning');
    }

    state.destinationsCatalog = destCatalogRes.data || [];
    state.packagesCatalog = pkgCatalogRes.data || [];
    state.savedDestinations = savedDestRes.data || [];
    state.savedPackages = savedPkgRes.data || [];
    state.bookings = bookingsRes.data || [];
    state.enquiries = enquiriesRes.data || [];

    populatePackageDropdowns();
    updateStatsUi();
    renderOverviewLists();
    renderSavedDestinations();
    renderSavedPackages();
    renderActiveBookings();
    renderBookingHistory();
    renderEnquiries();
}

async function removeSavedDestination(savedRowId, buttonEl) {
    if (!savedRowId) return;
    setButtonLoading(buttonEl, true, 'Removing...');
    const { error } = await state.supabase
        .from('saved_destinations')
        .delete()
        .eq('id', savedRowId)
        .eq('user_id', state.user.id);

    if (error) {
        showToast('Could not remove saved destination. Please try again.', 'error');
        setButtonLoading(buttonEl, false);
        return;
    }

    state.savedDestinations = state.savedDestinations.filter((r) => r.id !== savedRowId);
    updateStatsUi();
    renderSavedDestinations();
    showToast('Destination removed from your saved list.', 'success');
}

async function removeSavedPackage(savedRowId, buttonEl) {
    if (!savedRowId) return;
    setButtonLoading(buttonEl, true, '...');
    const { error } = await state.supabase
        .from('saved_packages')
        .delete()
        .eq('id', savedRowId)
        .eq('user_id', state.user.id);

    if (error) {
        showToast('Could not remove saved package. Please try again.', 'error');
        setButtonLoading(buttonEl, false);
        return;
    }

    state.savedPackages = state.savedPackages.filter((r) => r.id !== savedRowId);
    updateStatsUi();
    renderSavedPackages();
    showToast('Package removed from your saved list.', 'success');
}

function toggleProfileEditMode(editing) {
    state.isEditingProfile = editing;
    clearAlert(document.getElementById('profile-alert'));
    document.getElementById('profile-view-grid').classList.toggle('hidden', editing);
    document.getElementById('profile-edit-form').classList.toggle('hidden', !editing);
    document.getElementById('toggle-edit-profile-btn').classList.toggle('hidden', editing);

    if (editing) {
        document.getElementById('edit-full-name').value = state.profile?.full_name || '';
        document.getElementById('edit-phone').value = state.profile?.phone || '';
        document.getElementById('edit-email').value = state.profile?.email || state.user?.email || '';
        setFieldError(document.getElementById('edit-full-name'), document.getElementById('edit-full-name-error'), '');
        setFieldError(document.getElementById('edit-phone'), document.getElementById('edit-phone-error'), '');
        setFieldError(document.getElementById('edit-email'), document.getElementById('edit-email-error'), '');
    }
}

async function handleProfileSave(event) {
    event.preventDefault();
    const alertEl = document.getElementById('profile-alert');
    clearAlert(alertEl);

    const nameInput = document.getElementById('edit-full-name');
    const phoneInput = document.getElementById('edit-phone');
    const emailInput = document.getElementById('edit-email');
    const saveBtn = document.getElementById('save-profile-btn');

    const fullName = nameInput.value.trim();
    const phone = phoneInput.value.trim();
    const newEmail = emailInput.value.trim();
    const currentEmail = (state.profile?.email || state.user?.email || '').trim().toLowerCase();

    let valid = true;
    if (!fullName || fullName.length < 2) {
        setFieldError(nameInput, document.getElementById('edit-full-name-error'), 'Please enter your full name.');
        valid = false;
    } else {
        setFieldError(nameInput, document.getElementById('edit-full-name-error'), '');
    }

    if (phone && !isValidPhone(phone)) {
        setFieldError(phoneInput, document.getElementById('edit-phone-error'), 'Please enter a valid mobile number.');
        valid = false;
    } else {
        setFieldError(phoneInput, document.getElementById('edit-phone-error'), '');
    }

    if (!newEmail || !isValidEmail(newEmail)) {
        setFieldError(emailInput, document.getElementById('edit-email-error'), 'Please enter a valid email address.');
        valid = false;
    } else {
        setFieldError(emailInput, document.getElementById('edit-email-error'), '');
    }

    if (!valid) return;

    setButtonLoading(saveBtn, true, 'Saving...');

    try {
        const updatedProfile = await updateCustomerProfile({
            userId: state.user.id,
            fullName,
            phone,
        });
        state.profile = updatedProfile;

        let message = 'Profile updated successfully.';
        if (newEmail.toLowerCase() !== currentEmail) {
            await requestEmailChange(newEmail);
            message = 'Profile updated. A verification link has been sent to confirm your new email address before it updates.';
        }

        updateProfileUi();
        toggleProfileEditMode(false);
        showAlert(alertEl, message, 'success');
        showToast(message, 'success');
    } catch (error) {
        showAlert(alertEl, error.message || 'Could not update profile.', 'error');
    } finally {
        setButtonLoading(saveBtn, false);
    }
}

async function handleBookingSubmit(event) {
    event.preventDefault();
    const alertEl = document.getElementById('booking-form-alert');
    clearAlert(alertEl);

    const pkgSelect = document.getElementById('booking-package');
    const destInput = document.getElementById('booking-destination');
    const startInput = document.getElementById('booking-start');
    const endInput = document.getElementById('booking-end');
    const travellersInput = document.getElementById('booking-travellers');
    const notesInput = document.getElementById('booking-notes');
    const submitBtn = document.getElementById('booking-submit-btn');

    const selectedPkg = state.packagesCatalog.find((p) => p.id === pkgSelect.value);
    const destination = destInput.value.trim();
    const startDate = startInput.value;
    const endDate = endInput.value;
    const travellers = parseInt(travellersInput.value, 10);
    const today = getTodayIsoDate();

    let valid = true;
    if (!destination) {
        setFieldError(destInput, document.getElementById('booking-destination-error'), 'Please enter a destination.');
        valid = false;
    } else {
        setFieldError(destInput, document.getElementById('booking-destination-error'), '');
    }

    if (!startDate || startDate < today) {
        setFieldError(startInput, document.getElementById('booking-start-error'), 'Please choose today or a future start date.');
        valid = false;
    } else {
        setFieldError(startInput, document.getElementById('booking-start-error'), '');
    }

    if (!endDate || (startDate && endDate < startDate)) {
        setFieldError(endInput, document.getElementById('booking-end-error'), 'End date must be on or after the start date.');
        valid = false;
    } else {
        setFieldError(endInput, document.getElementById('booking-end-error'), '');
    }

    if (!travellers || travellers < 1 || travellers > 50) {
        showAlert(alertEl, 'Number of travellers must be between 1 and 50.', 'error');
        valid = false;
    }

    if (!valid) return;

    setButtonLoading(submitBtn, true, 'Submitting...');

    const { data, error } = await state.supabase
        .from('bookings')
        .insert({
            user_id: state.user.id,
            package_id: selectedPkg ? selectedPkg.id : null,
            package_name: selectedPkg ? selectedPkg.name : null,
            destination_name: destination,
            travel_start_date: startDate,
            travel_end_date: endDate,
            travellers,
            special_requests: notesInput.value.trim() || null,
            status: 'pending',
        })
        .select('*')
        .single();

    setButtonLoading(submitBtn, false);

    if (error) {
        showAlert(alertEl, error.message || 'Could not submit booking request.', 'error');
        return;
    }

    state.bookings.unshift(data);
    updateStatsUi();
    renderOverviewLists();
    renderActiveBookings();
    renderBookingHistory();
    closeModal(document.getElementById('booking-modal'));
    activateSection('bookings');
    showToast(`Booking request ${data.booking_ref} submitted!`, 'success');
}

async function handleCancelBookingSubmit(event) {
    event.preventDefault();
    const booking = state.cancelTargetBooking;
    if (!booking) return;

    const alertEl = document.getElementById('cancel-booking-alert');
    const reason = document.getElementById('cancel-reason').value.trim();
    const submitBtn = document.getElementById('confirm-cancel-btn');

    clearAlert(alertEl);
    setButtonLoading(submitBtn, true, 'Processing...');

    const { data, error } = await state.supabase.rpc('request_booking_cancellation', {
        p_booking_id: booking.id,
        p_reason: reason || null,
    });

    setButtonLoading(submitBtn, false);

    if (error) {
        showAlert(alertEl, error.message || 'Could not process cancellation request.', 'error');
        return;
    }

    const idx = state.bookings.findIndex((b) => b.id === booking.id);
    if (idx !== -1 && data) {
        state.bookings[idx] = data;
    }

    state.cancelTargetBooking = null;
    updateStatsUi();
    renderOverviewLists();
    renderActiveBookings();
    renderBookingHistory();
    closeModal(document.getElementById('cancel-booking-modal'));

    const msg = data?.status === 'cancelled'
        ? `Booking ${booking.booking_ref} has been cancelled.`
        : `Cancellation request submitted for ${booking.booking_ref}. An admin will review it shortly.`;
    showToast(msg, 'success');
}

async function handleEnquirySubmit(event) {
    event.preventDefault();
    const alertEl = document.getElementById('enquiry-form-alert');
    clearAlert(alertEl);

    const destInput = document.getElementById('enquiry-destination');
    const pkgSelect = document.getElementById('enquiry-package');
    const subjectInput = document.getElementById('enquiry-subject');
    const msgInput = document.getElementById('enquiry-message');
    const submitBtn = document.getElementById('enquiry-submit-btn');

    const subject = subjectInput.value.trim();
    const message = msgInput.value.trim();

    let valid = true;
    if (subject.length < 3) {
        setFieldError(subjectInput, document.getElementById('enquiry-subject-error'), 'Please enter a subject (at least 3 characters).');
        valid = false;
    } else {
        setFieldError(subjectInput, document.getElementById('enquiry-subject-error'), '');
    }

    if (message.length < 10) {
        setFieldError(msgInput, document.getElementById('enquiry-message-error'), 'Please enter a message (at least 10 characters).');
        valid = false;
    } else {
        setFieldError(msgInput, document.getElementById('enquiry-message-error'), '');
    }

    if (!valid) return;

    setButtonLoading(submitBtn, true, 'Sending...');

    const { data, error } = await state.supabase
        .from('enquiries')
        .insert({
            user_id: state.user.id,
            destination_name: destInput.value.trim() || null,
            package_name: pkgSelect.value || null,
            subject,
            message,
            status: 'new',
        })
        .select('*')
        .single();

    setButtonLoading(submitBtn, false);

    if (error) {
        showAlert(alertEl, error.message || 'Could not submit enquiry.', 'error');
        return;
    }

    state.enquiries.unshift(data);
    updateStatsUi();
    renderOverviewLists();
    renderEnquiries();
    closeModal(document.getElementById('enquiry-modal'));
    activateSection('enquiries');
    showToast(`Enquiry ${data.enquiry_ref} sent!`, 'success');
}

async function handleLogout() {
    await signOutUser();
    window.location.replace(`${SITE_CONFIG.loginUrl}?reason=logged_out`);
}

function bindEvents() {
    drawer = initSidebarDrawer();
    initModals();

    document.querySelectorAll('.sidebar-link[data-section]').forEach((btn) => {
        btn.addEventListener('click', () => activateSection(btn.dataset.section));
    });

    document.querySelectorAll('[data-nav-target]').forEach((btn) => {
        btn.addEventListener('click', () => activateSection(btn.dataset.navTarget));
    });

    document.getElementById('topbar-new-booking-btn')?.addEventListener('click', () => openBookingModalWithPackage());
    document.getElementById('sidebar-logout-btn')?.addEventListener('click', handleLogout);
    document.getElementById('topbar-logout-btn')?.addEventListener('click', handleLogout);

    document.getElementById('toggle-edit-profile-btn')?.addEventListener('click', () => toggleProfileEditMode(true));
    document.getElementById('cancel-edit-profile-btn')?.addEventListener('click', () => toggleProfileEditMode(false));
    document.getElementById('profile-edit-form')?.addEventListener('submit', handleProfileSave);

    document.getElementById('booking-package')?.addEventListener('change', (e) => {
        const pkg = state.packagesCatalog.find((p) => p.id === e.target.value);
        if (pkg && !document.getElementById('booking-destination').value.trim()) {
            document.getElementById('booking-destination').value = pkg.destination || '';
        } else if (pkg) {
            document.getElementById('booking-destination').value = pkg.destination || '';
        }
        updateBookingEstimateHint();
    });
    document.getElementById('booking-travellers')?.addEventListener('input', updateBookingEstimateHint);
    document.getElementById('booking-start')?.addEventListener('change', (e) => {
        document.getElementById('booking-end').min = e.target.value || getTodayIsoDate();
    });

    document.getElementById('booking-form')?.addEventListener('submit', handleBookingSubmit);
    document.getElementById('cancel-booking-form')?.addEventListener('submit', handleCancelBookingSubmit);
    document.getElementById('enquiry-form')?.addEventListener('submit', handleEnquirySubmit);

    bindDynamicModalTriggers();
}

async function init() {
    if (!isSupabaseConfigured()) {
        showGateError(
            'Supabase Configuration Required',
            'Add your Supabase Project URL and public anon key in js/config.js and run supabase/schema.sql to activate the customer dashboard.',
            SITE_CONFIG.homepageUrl,
            'Return to Homepage'
        );
        return;
    }

    try {
        const supabase = await getSupabase();
        const session = await getCurrentSession();

        if (!session?.user) {
            window.location.replace(`${SITE_CONFIG.loginUrl}?reason=auth_required&next=${encodeURIComponent(SITE_CONFIG.dashboardUrl)}`);
            return;
        }

        state.supabase = supabase;
        state.user = session.user;
        state.profile = await ensureProfileExists(session.user);

        if (state.profile?.status === 'suspended') {
            await signOutUser();
            showGateError(
                'Account Suspended',
                'Your Travelove account is currently suspended. Please contact support for assistance.'
            );
            return;
        }

        // Show Admin Console shortcut ONLY when database RPC confirms admin role
        const isAdmin = await verifyIsAdmin();
        if (isAdmin) {
            document.getElementById('sidebar-admin-link')?.classList.remove('hidden');
        }

        // Watch for sign-out in other tabs
        supabase.auth.onAuthStateChange((event) => {
            if (event === 'SIGNED_OUT') {
                window.location.replace(`${SITE_CONFIG.loginUrl}?reason=logged_out`);
            }
        });

        authGate.classList.add('hidden');
        dashboardShell.classList.remove('hidden');

        bindEvents();
        setupSupportSection();
        updateProfileUi();
        await loadAllDashboardData();

        // Deep-link support e.g. dashboard.html?section=bookings
        const sectionParam = new URLSearchParams(window.location.search).get('section');
        if (sectionParam && SECTION_TITLES[sectionParam]) {
            activateSection(sectionParam);
        }
    } catch (error) {
        console.error('Dashboard init error:', error);
        showGateError(
            'Unable to Load Dashboard',
            'Something went wrong while verifying your session. Please sign in again.'
        );
    }
}

init();

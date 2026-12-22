/**
 * Travelove – Private Administrator Dashboard Controller (admin.html)
 *
 * SECURITY MODEL:
 * - Zero hardcoded passwords or service-role keys in frontend code.
 * - Zero customer data is fetched or rendered until Supabase Auth + database
 *   `is_admin()` RPC both succeed.
 * - Every table query and RPC is enforced server-side by PostgreSQL RLS.
 */

import { getSupabase, isSupabaseConfigured, getCurrentSession } from './supabase-client.js';
import {
    signInCustomer,
    signOutUser,
    fetchProfile,
    verifyIsAdmin,
} from './auth-service.js';
import { initPasswordToggles, initSidebarDrawer, initModals, openModal, closeModal } from './auth-ui.js';
import {
    escapeHtml,
    formatDate,
    formatDateTime,
    formatCurrency,
    getInitials,
    renderStatusBadge,
    debounce,
    setButtonLoading,
    showAlert,
    clearAlert,
    showToast,
    sanitizePostgrestSearch,
    isValidEmail,
} from './utils.js';
import { SITE_CONFIG } from './config.js';

const PAGE_SIZE = SITE_CONFIG.pageSize || 10;

const SECTION_TITLES = {
    overview: 'Overview',
    customers: 'Customer Management',
    bookings: 'Booking Management',
    enquiries: 'Enquiry Management',
    saved: 'Saved Trips Overview',
};

const state = {
    supabase: null,
    user: null,
    adminProfile: null,
    customersPage: 1,
    customersRows: [],
    bookingsPage: 1,
    bookingsRows: [],
    enquiriesPage: 1,
    enquiriesRows: [],
    savedTab: 'destinations',
    savedPage: 1,
    activeBooking: null,
    activeEnquiry: null,
    activeCustomer: null,
};

let drawer = { close: () => {} };

const gateEl = document.getElementById('admin-gate');
const gateLoading = document.getElementById('admin-gate-loading');
const gateLogin = document.getElementById('admin-gate-login');
const gateDenied = document.getElementById('admin-gate-denied');
const adminShell = document.getElementById('admin-shell');
const globalAlert = document.getElementById('admin-global-alert');

function showGate(panel) {
    gateEl.classList.remove('hidden');
    adminShell.classList.add('hidden');
    gateLoading.classList.toggle('hidden', panel !== 'loading');
    gateLogin.classList.toggle('hidden', panel !== 'login');
    gateDenied.classList.toggle('hidden', panel !== 'denied');
}

function activateSection(sectionKey) {
    const key = SECTION_TITLES[sectionKey] ? sectionKey : 'overview';
    document.querySelectorAll('.panel-section').forEach((sec) => {
        sec.classList.toggle('is-active', sec.id === `section-${key}`);
    });
    document.querySelectorAll('.sidebar-link[data-section]').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.section === key);
    });
    document.getElementById('admin-topbar-title').textContent = SECTION_TITLES[key];
    drawer.close();

    if (key === 'customers') loadCustomers();
    if (key === 'bookings') loadBookings();
    if (key === 'enquiries') loadEnquiries();
    if (key === 'saved') loadSavedTrips();
}

function renderPagination(containerEl, page, totalCount, onPageChange) {
    const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
    if (totalCount === 0) {
        containerEl.classList.add('hidden');
        containerEl.innerHTML = '';
        return;
    }

    const start = (page - 1) * PAGE_SIZE + 1;
    const end = Math.min(totalCount, page * PAGE_SIZE);

    containerEl.classList.remove('hidden');
    containerEl.innerHTML = `
        <span>Showing <strong>${start}–${end}</strong> of <strong>${totalCount}</strong></span>
        <div class="pagination-controls">
            <button type="button" class="btn btn-outline btn-sm" data-page-prev ${page <= 1 ? 'disabled' : ''}>
                <i class="fa-solid fa-chevron-left" aria-hidden="true"></i> Prev
            </button>
            <span>Page ${page} of ${totalPages}</span>
            <button type="button" class="btn btn-outline btn-sm" data-page-next ${page >= totalPages ? 'disabled' : ''}>
                Next <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
            </button>
        </div>
    `;

    containerEl.querySelector('[data-page-prev]')?.addEventListener('click', () => {
        if (page > 1) onPageChange(page - 1);
    });
    containerEl.querySelector('[data-page-next]')?.addEventListener('click', () => {
        if (page < totalPages) onPageChange(page + 1);
    });
}

// ============================================================================
// OVERVIEW
// ============================================================================

async function loadOverviewStats() {
    clearAlert(globalAlert);
    const { data, error } = await state.supabase.rpc('get_admin_overview_stats');
    if (error) {
        showAlert(globalAlert, error.message || 'Could not load dashboard statistics.', 'error');
        return;
    }

    const s = data || {};
    document.getElementById('stat-total-customers').textContent = s.total_customers ?? 0;
    document.getElementById('stat-total-saved-dest').textContent = s.total_saved_destinations ?? 0;
    document.getElementById('stat-total-saved-pkg').textContent = s.total_saved_packages ?? 0;
    document.getElementById('stat-total-bookings').textContent = s.total_bookings ?? 0;
    document.getElementById('stat-pending-bookings').textContent = s.pending_bookings ?? 0;
    document.getElementById('stat-confirmed-bookings').textContent = s.confirmed_bookings ?? 0;
    document.getElementById('stat-rejected-bookings').textContent = s.rejected_bookings ?? 0;
    document.getElementById('stat-cancelled-bookings').textContent = s.cancelled_bookings ?? 0;
    document.getElementById('stat-total-enquiries').textContent = s.total_enquiries ?? 0;
    document.getElementById('stat-new-enquiries').textContent = s.new_enquiries ?? 0;

    document.getElementById('admin-nav-customers').textContent = s.total_customers ?? 0;
    document.getElementById('admin-nav-pending-bookings').textContent = s.pending_bookings ?? 0;
    document.getElementById('admin-nav-new-enquiries').textContent = s.new_enquiries ?? 0;

    const cancelCallout = document.getElementById('cancel-requests-callout');
    if ((s.cancellation_requests || 0) > 0) {
        showAlert(
            cancelCallout,
            null,
            'warning',
            `<strong>${escapeHtml(s.cancellation_requests)}</strong> confirmed booking cancellation request${s.cancellation_requests === 1 ? '' : 's'} pending review. <button type="button" class="link-btn" id="jump-cancel-req-btn">View requests</button>`
        );
        document.getElementById('jump-cancel-req-btn')?.addEventListener('click', () => {
            document.getElementById('booking-status-filter').value = 'cancel_requested';
            state.bookingsPage = 1;
            activateSection('bookings');
        });
    } else {
        clearAlert(cancelCallout);
    }

    document.getElementById('admin-last-refreshed').textContent = new Date().toLocaleTimeString();

    await Promise.all([loadOverviewRecentBookings(), loadOverviewRecentEnquiries()]);
}

async function loadOverviewRecentBookings() {
    const el = document.getElementById('admin-overview-bookings');
    const { data, error } = await state.supabase
        .from('bookings')
        .select('id, booking_ref, destination_name, package_name, travel_start_date, status, profiles(full_name, email)')
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(5);

    if (error) {
        el.innerHTML = `<p class="text-muted text-small">Could not load pending bookings.</p>`;
        return;
    }

    if (!data || data.length === 0) {
        el.innerHTML = `<div class="empty-state" style="padding:24px 10px;"><p style="margin:0;">All caught up! No pending booking requests.</p></div>`;
        return;
    }

    el.innerHTML = `<div class="compact-list">${data.map((b) => `
        <div class="compact-item">
            <div class="compact-item-main">
                <div class="compact-item-title">${escapeHtml(b.package_name || b.destination_name)}</div>
                <div class="compact-item-meta">
                    <span class="ref-code">${escapeHtml(b.booking_ref)}</span>
                    &middot; ${escapeHtml(b.profiles?.full_name || 'Customer')}
                    &middot; ${escapeHtml(formatDate(b.travel_start_date))}
                </div>
            </div>
            ${renderStatusBadge(b.status)}
        </div>
    `).join('')}</div>`;
}

async function loadOverviewRecentEnquiries() {
    const el = document.getElementById('admin-overview-enquiries');
    const { data, error } = await state.supabase
        .from('enquiries')
        .select('id, enquiry_ref, subject, created_at, status, profiles(full_name)')
        .eq('status', 'new')
        .order('created_at', { ascending: false })
        .limit(5);

    if (error) {
        el.innerHTML = `<p class="text-muted text-small">Could not load new enquiries.</p>`;
        return;
    }

    if (!data || data.length === 0) {
        el.innerHTML = `<div class="empty-state" style="padding:24px 10px;"><p style="margin:0;">No unanswered enquiries right now.</p></div>`;
        return;
    }

    el.innerHTML = `<div class="compact-list">${data.map((e) => `
        <div class="compact-item">
            <div class="compact-item-main">
                <div class="compact-item-title">${escapeHtml(e.subject)}</div>
                <div class="compact-item-meta">
                    <span class="ref-code">${escapeHtml(e.enquiry_ref)}</span>
                    &middot; ${escapeHtml(e.profiles?.full_name || 'Customer')}
                    &middot; ${escapeHtml(formatDate(e.created_at))}
                </div>
            </div>
            ${renderStatusBadge(e.status)}
        </div>
    `).join('')}</div>`;
}

// ============================================================================
// CUSTOMERS
// ============================================================================

async function loadCustomers() {
    const wrap = document.getElementById('customers-table-wrap');
    const pag = document.getElementById('customers-pagination');
    wrap.innerHTML = `<div class="loading-state"><div class="spinner spinner-dark"></div><span>Loading customers...</span></div>`;

    const queryText = sanitizePostgrestSearch(document.getElementById('customer-search').value);
    const statusFilter = document.getElementById('customer-status-filter').value;
    const from = (state.customersPage - 1) * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    let query = state.supabase
        .from('profiles')
        .select('id, full_name, email, phone, role, status, created_at', { count: 'exact' })
        .eq('role', 'customer')
        .order('created_at', { ascending: false })
        .range(from, to);

    if (statusFilter !== 'all') {
        query = query.eq('status', statusFilter);
    }
    if (queryText) {
        query = query.or(`full_name.ilike.%${queryText}%,email.ilike.%${queryText}%,phone.ilike.%${queryText}%`);
    }

    const { data, count, error } = await query;
    if (error) {
        wrap.innerHTML = `<div class="empty-state"><p>${escapeHtml(error.message)}</p></div>`;
        pag.classList.add('hidden');
        return;
    }

    state.customersRows = data || [];
    if (state.customersRows.length === 0) {
        wrap.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon"><i class="fa-solid fa-users" aria-hidden="true"></i></div>
                <h3>No customers found</h3>
                <p>No registered customers match your current search or filter.</p>
            </div>
        `;
        pag.classList.add('hidden');
        return;
    }

    wrap.innerHTML = `
        <div class="table-wrap">
            <table class="data-table">
                <thead>
                    <tr>
                        <th>Customer</th>
                        <th>Email</th>
                        <th>Mobile</th>
                        <th>Registered</th>
                        <th>Status</th>
                        <th>Actions</th>
                    </tr>
                </thead>
                <tbody>
                    ${state.customersRows.map((c) => `
                        <tr>
                            <td><div class="cell-primary">${escapeHtml(c.full_name)}</div></td>
                            <td>${escapeHtml(c.email)}</td>
                            <td>${escapeHtml(c.phone || '—')}</td>
                            <td>${escapeHtml(formatDate(c.created_at))}</td>
                            <td>${renderStatusBadge(c.status)}</td>
                            <td>
                                <button type="button" class="btn btn-secondary btn-sm" data-view-customer="${escapeHtml(c.id)}">
                                    View Details
                                </button>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;

    wrap.querySelectorAll('[data-view-customer]').forEach((btn) => {
        btn.addEventListener('click', () => openCustomerDetailModal(btn.dataset.viewCustomer));
    });

    renderPagination(pag, state.customersPage, count || 0, (nextPage) => {
        state.customersPage = nextPage;
        loadCustomers();
    });
}

async function openCustomerDetailModal(customerId) {
    const customer = state.customersRows.find((c) => c.id === customerId);
    if (!customer) return;
    state.activeCustomer = customer;

    const modal = document.getElementById('customer-detail-modal');
    const body = document.getElementById('customer-detail-body');
    const footer = document.getElementById('customer-detail-footer');

    document.getElementById('customer-detail-title').textContent = customer.full_name;
    body.innerHTML = `<div class="loading-state"><div class="spinner spinner-dark"></div><span>Loading customer records...</span></div>`;
    openModal(modal);

    const [savedDestRes, savedPkgRes, bookingsRes, enquiriesRes] = await Promise.all([
        state.supabase
            .from('saved_destinations')
            .select('created_at, destinations(name, location)')
            .eq('user_id', customerId)
            .order('created_at', { ascending: false }),
        state.supabase
            .from('saved_packages')
            .select('created_at, packages(name, destination, price_usd)')
            .eq('user_id', customerId)
            .order('created_at', { ascending: false }),
        state.supabase
            .from('bookings')
            .select('*')
            .eq('user_id', customerId)
            .order('created_at', { ascending: false }),
        state.supabase
            .from('enquiries')
            .select('*')
            .eq('user_id', customerId)
            .order('created_at', { ascending: false }),
    ]);

    const savedDest = savedDestRes.data || [];
    const savedPkg = savedPkgRes.data || [];
    const bookings = bookingsRes.data || [];
    const enquiries = enquiriesRes.data || [];

    body.innerHTML = `
        <div class="detail-grid">
            <div class="detail-item">
                <div class="detail-item-label">Full Name</div>
                <div class="detail-item-value">${escapeHtml(customer.full_name)}</div>
            </div>
            <div class="detail-item">
                <div class="detail-item-label">Account Status</div>
                <div class="detail-item-value">${renderStatusBadge(customer.status)}</div>
            </div>
            <div class="detail-item">
                <div class="detail-item-label">Email</div>
                <div class="detail-item-value">${escapeHtml(customer.email)}</div>
            </div>
            <div class="detail-item">
                <div class="detail-item-label">Mobile Number</div>
                <div class="detail-item-value">${escapeHtml(customer.phone || 'Not provided')}</div>
            </div>
            <div class="detail-item">
                <div class="detail-item-label">Registered On</div>
                <div class="detail-item-value">${escapeHtml(formatDateTime(customer.created_at))}</div>
            </div>
            <div class="detail-item">
                <div class="detail-item-label">Activity Summary</div>
                <div class="detail-item-value">${savedDest.length} dest &middot; ${savedPkg.length} pkg &middot; ${bookings.length} bookings &middot; ${enquiries.length} enquiries</div>
            </div>
        </div>

        <div class="tabs" role="tablist">
            <button type="button" class="tab-btn is-active" data-cd-tab="dest">Destinations (${savedDest.length})</button>
            <button type="button" class="tab-btn" data-cd-tab="pkg">Packages (${savedPkg.length})</button>
            <button type="button" class="tab-btn" data-cd-tab="bookings">Bookings (${bookings.length})</button>
            <button type="button" class="tab-btn" data-cd-tab="enquiries">Enquiries (${enquiries.length})</button>
        </div>

        <div data-cd-panel="dest">
            ${savedDest.length === 0
                ? '<p class="text-muted text-small">No saved destinations.</p>'
                : `<div class="compact-list">${savedDest.map((r) => `
                    <div class="compact-item">
                        <div>
                            <div class="compact-item-title">${escapeHtml(r.destinations?.name || 'Destination')}</div>
                            <div class="compact-item-meta">${escapeHtml(r.destinations?.location || '')} &middot; Saved ${escapeHtml(formatDate(r.created_at))}</div>
                        </div>
                    </div>`).join('')}</div>`}
        </div>

        <div data-cd-panel="pkg" class="hidden">
            ${savedPkg.length === 0
                ? '<p class="text-muted text-small">No saved packages.</p>'
                : `<div class="compact-list">${savedPkg.map((r) => `
                    <div class="compact-item">
                        <div>
                            <div class="compact-item-title">${escapeHtml(r.packages?.name || 'Package')}</div>
                            <div class="compact-item-meta">${escapeHtml(r.packages?.destination || '')} &middot; ${escapeHtml(formatCurrency(r.packages?.price_usd))}</div>
                        </div>
                        <span class="text-muted text-small">Saved ${escapeHtml(formatDate(r.created_at))}</span>
                    </div>`).join('')}</div>`}
        </div>

        <div data-cd-panel="bookings" class="hidden">
            ${bookings.length === 0
                ? '<p class="text-muted text-small">No bookings submitted.</p>'
                : `<div class="compact-list">${bookings.map((b) => `
                    <div class="compact-item">
                        <div class="compact-item-main">
                            <div class="compact-item-title">${escapeHtml(b.package_name || b.destination_name)}</div>
                            <div class="compact-item-meta">
                                <span class="ref-code">${escapeHtml(b.booking_ref)}</span>
                                &middot; ${escapeHtml(formatDate(b.travel_start_date))} – ${escapeHtml(formatDate(b.travel_end_date))}
                                &middot; ${escapeHtml(b.travellers)} traveller${b.travellers === 1 ? '' : 's'}
                            </div>
                        </div>
                        ${renderStatusBadge(b.status)}
                    </div>`).join('')}</div>`}
        </div>

        <div data-cd-panel="enquiries" class="hidden">
            ${enquiries.length === 0
                ? '<p class="text-muted text-small">No enquiries submitted.</p>'
                : `<div class="compact-list">${enquiries.map((e) => `
                    <div class="compact-item">
                        <div class="compact-item-main">
                            <div class="compact-item-title">${escapeHtml(e.subject)}</div>
                            <div class="compact-item-meta">
                                <span class="ref-code">${escapeHtml(e.enquiry_ref)}</span>
                                &middot; ${escapeHtml(formatDate(e.created_at))}
                            </div>
                        </div>
                        ${renderStatusBadge(e.status)}
                    </div>`).join('')}</div>`}
        </div>
    `;

    body.querySelectorAll('[data-cd-tab]').forEach((tab) => {
        tab.addEventListener('click', () => {
            const target = tab.dataset.cdTab;
            body.querySelectorAll('[data-cd-tab]').forEach((t) => t.classList.toggle('is-active', t === tab));
            body.querySelectorAll('[data-cd-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.cdPanel !== target));
        });
    });

    const nextStatus = customer.status === 'active' ? 'suspended' : 'active';
    const actionLabel = customer.status === 'active' ? 'Suspend Account' : 'Reactivate Account';
    const actionClass = customer.status === 'active' ? 'btn-danger-outline' : 'btn-secondary';

    footer.innerHTML = `
        <button type="button" class="btn ${actionClass}" id="toggle-customer-status-btn">${actionLabel}</button>
        <button type="button" class="btn btn-primary" data-modal-close>Close</button>
    `;
    footer.querySelector('[data-modal-close]')?.addEventListener('click', () => closeModal(modal));
    footer.querySelector('#toggle-customer-status-btn')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        setButtonLoading(btn, true, 'Updating...');
        const { error } = await state.supabase
            .from('profiles')
            .update({ status: nextStatus })
            .eq('id', customer.id);

        if (error) {
            showToast(error.message || 'Could not update account status.', 'error');
            setButtonLoading(btn, false);
            return;
        }

        customer.status = nextStatus;
        showToast(`Customer account ${nextStatus === 'suspended' ? 'suspended' : 'reactivated'}.`, 'success');
        closeModal(modal);
        loadCustomers();
    });
}

// ============================================================================
// BOOKINGS
// ============================================================================

async function loadBookings() {
    const wrap = document.getElementById('admin-bookings-table-wrap');
    const pag = document.getElementById('admin-bookings-pagination');
    wrap.innerHTML = `<div class="loading-state"><div class="spinner spinner-dark"></div><span>Loading bookings...</span></div>`;

    const queryText = sanitizePostgrestSearch(document.getElementById('booking-search').value);
    const statusFilter = document.getElementById('booking-status-filter').value;
    const from = (state.bookingsPage - 1) * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    let query = state.supabase
        .from('bookings')
        .select('*, profiles(full_name, email, phone)', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(from, to);

    if (statusFilter === 'cancel_requested') {
        query = query.eq('cancellation_requested', true).eq('status', 'confirmed');
    } else if (statusFilter !== 'all') {
        query = query.eq('status', statusFilter);
    }

    if (queryText) {
        query = query.or(`booking_ref.ilike.%${queryText}%,destination_name.ilike.%${queryText}%,package_name.ilike.%${queryText}%`);
    }

    const { data, count, error } = await query;
    if (error) {
        wrap.innerHTML = `<div class="empty-state"><p>${escapeHtml(error.message)}</p></div>`;
        pag.classList.add('hidden');
        return;
    }

    state.bookingsRows = data || [];
    if (state.bookingsRows.length === 0) {
        wrap.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon"><i class="fa-solid fa-calendar-check" aria-hidden="true"></i></div>
                <h3>No bookings found</h3>
                <p>No booking requests match your current search or filter.</p>
            </div>
        `;
        pag.classList.add('hidden');
        return;
    }

    wrap.innerHTML = `
        <div class="table-wrap">
            <table class="data-table">
                <thead>
                    <tr>
                        <th>Reference</th>
                        <th>Customer</th>
                        <th>Trip</th>
                        <th>Dates</th>
                        <th>Travellers</th>
                        <th>Status</th>
                        <th>Action</th>
                    </tr>
                </thead>
                <tbody>
                    ${state.bookingsRows.map((b) => `
                        <tr>
                            <td><span class="ref-code">${escapeHtml(b.booking_ref)}</span></td>
                            <td>
                                <div class="cell-primary">${escapeHtml(b.profiles?.full_name || 'Customer')}</div>
                                <div class="cell-secondary">${escapeHtml(b.profiles?.email || '')}</div>
                            </td>
                            <td>
                                <div class="cell-primary">${escapeHtml(b.package_name || b.destination_name)}</div>
                                <div class="cell-secondary">${escapeHtml(b.destination_name)}</div>
                            </td>
                            <td>
                                <div>${escapeHtml(formatDate(b.travel_start_date))}</div>
                                <div class="cell-secondary">to ${escapeHtml(formatDate(b.travel_end_date))}</div>
                            </td>
                            <td>${escapeHtml(b.travellers)}</td>
                            <td>
                                <div class="status-row">
                                    ${renderStatusBadge(b.status)}
                                    ${b.cancellation_requested && b.status === 'confirmed'
                                        ? '<span class="badge badge-pending">Cancel Req</span>'
                                        : ''}
                                </div>
                            </td>
                            <td>
                                <button type="button" class="btn btn-secondary btn-sm" data-manage-booking="${escapeHtml(b.id)}">Manage</button>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;

    wrap.querySelectorAll('[data-manage-booking]').forEach((btn) => {
        btn.addEventListener('click', () => openManageBookingModal(btn.dataset.manageBooking));
    });

    renderPagination(pag, state.bookingsPage, count || 0, (nextPage) => {
        state.bookingsPage = nextPage;
        loadBookings();
    });
}

function openManageBookingModal(bookingId) {
    const booking = state.bookingsRows.find((b) => b.id === bookingId);
    if (!booking) return;
    state.activeBooking = booking;

    clearAlert(document.getElementById('admin-booking-alert'));
    document.getElementById('admin-booking-summary').innerHTML = `
        <div class="detail-grid" style="margin-bottom:0;">
            <div class="detail-item">
                <div class="detail-item-label">Reference</div>
                <div class="detail-item-value"><span class="ref-code">${escapeHtml(booking.booking_ref)}</span></div>
            </div>
            <div class="detail-item">
                <div class="detail-item-label">Customer</div>
                <div class="detail-item-value">${escapeHtml(booking.profiles?.full_name || 'Customer')}</div>
            </div>
            <div class="detail-item">
                <div class="detail-item-label">Destination / Package</div>
                <div class="detail-item-value">${escapeHtml(booking.package_name || booking.destination_name)}</div>
            </div>
            <div class="detail-item">
                <div class="detail-item-label">Travel Dates &amp; Guests</div>
                <div class="detail-item-value">${escapeHtml(formatDate(booking.travel_start_date))} – ${escapeHtml(formatDate(booking.travel_end_date))} (${escapeHtml(booking.travellers)})</div>
            </div>
            ${booking.special_requests ? `
                <div class="detail-item" style="grid-column:1 / -1;">
                    <div class="detail-item-label">Customer Special Requests</div>
                    <div class="detail-item-value" style="font-weight:400;">${escapeHtml(booking.special_requests)}</div>
                </div>` : ''}
            ${booking.cancellation_requested && booking.status === 'confirmed' ? `
                <div class="detail-item" style="grid-column:1 / -1; background:var(--tl-warning-bg); border-color:var(--tl-warning-border);">
                    <div class="detail-item-label" style="color:var(--tl-warning);">Cancellation Requested</div>
                    <div class="detail-item-value" style="font-weight:400;">${escapeHtml(booking.cancellation_reason || 'No reason provided.')}</div>
                </div>` : ''}
        </div>
    `;

    document.getElementById('admin-booking-status').value = booking.status;
    document.getElementById('admin-booking-notes').value = booking.admin_notes || '';
    const clearGroup = document.getElementById('clear-cancel-group');
    const clearCheckbox = document.getElementById('admin-clear-cancel');
    clearCheckbox.checked = false;
    clearGroup.style.display = booking.cancellation_requested && booking.status === 'confirmed' ? 'block' : 'none';

    openModal(document.getElementById('admin-booking-modal'));
}

async function handleBookingUpdateSubmit(event) {
    event.preventDefault();
    const booking = state.activeBooking;
    if (!booking) return;

    const alertEl = document.getElementById('admin-booking-alert');
    const status = document.getElementById('admin-booking-status').value;
    const notes = document.getElementById('admin-booking-notes').value;
    const clearCancel = document.getElementById('admin-clear-cancel').checked;
    const saveBtn = document.getElementById('admin-booking-save-btn');

    clearAlert(alertEl);
    setButtonLoading(saveBtn, true, 'Saving...');

    const { error } = await state.supabase.rpc('admin_update_booking', {
        p_booking_id: booking.id,
        p_status: status,
        p_admin_notes: notes,
        p_clear_cancel_request: clearCancel,
    });

    setButtonLoading(saveBtn, false);

    if (error) {
        showAlert(alertEl, error.message || 'Could not update booking.', 'error');
        return;
    }

    closeModal(document.getElementById('admin-booking-modal'));
    showToast(`Booking ${booking.booking_ref} updated to ${status}.`, 'success');
    await Promise.all([loadBookings(), loadOverviewStats()]);
}

// ============================================================================
// ENQUIRIES
// ============================================================================

async function loadEnquiries() {
    const wrap = document.getElementById('admin-enquiries-table-wrap');
    const pag = document.getElementById('admin-enquiries-pagination');
    wrap.innerHTML = `<div class="loading-state"><div class="spinner spinner-dark"></div><span>Loading enquiries...</span></div>`;

    const queryText = sanitizePostgrestSearch(document.getElementById('enquiry-search').value);
    const statusFilter = document.getElementById('enquiry-status-filter').value;
    const from = (state.enquiriesPage - 1) * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    let query = state.supabase
        .from('enquiries')
        .select('*, profiles(full_name, email)', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(from, to);

    if (statusFilter !== 'all') {
        query = query.eq('status', statusFilter);
    }
    if (queryText) {
        query = query.or(`enquiry_ref.ilike.%${queryText}%,subject.ilike.%${queryText}%,destination_name.ilike.%${queryText}%,package_name.ilike.%${queryText}%`);
    }

    const { data, count, error } = await query;
    if (error) {
        wrap.innerHTML = `<div class="empty-state"><p>${escapeHtml(error.message)}</p></div>`;
        pag.classList.add('hidden');
        return;
    }

    state.enquiriesRows = data || [];
    if (state.enquiriesRows.length === 0) {
        wrap.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon"><i class="fa-regular fa-envelope" aria-hidden="true"></i></div>
                <h3>No enquiries found</h3>
                <p>No customer enquiries match your current search or filter.</p>
            </div>
        `;
        pag.classList.add('hidden');
        return;
    }

    wrap.innerHTML = `
        <div class="table-wrap">
            <table class="data-table">
                <thead>
                    <tr>
                        <th>Reference</th>
                        <th>Customer</th>
                        <th>Subject</th>
                        <th>Submitted</th>
                        <th>Status</th>
                        <th>Action</th>
                    </tr>
                </thead>
                <tbody>
                    ${state.enquiriesRows.map((e) => `
                        <tr>
                            <td><span class="ref-code">${escapeHtml(e.enquiry_ref)}</span></td>
                            <td>
                                <div class="cell-primary">${escapeHtml(e.profiles?.full_name || 'Customer')}</div>
                                <div class="cell-secondary">${escapeHtml(e.profiles?.email || '')}</div>
                            </td>
                            <td>
                                <div class="cell-primary">${escapeHtml(e.subject)}</div>
                                <div class="cell-secondary">${escapeHtml([e.destination_name, e.package_name].filter(Boolean).join(' · ') || 'General')}</div>
                            </td>
                            <td>${escapeHtml(formatDate(e.created_at))}</td>
                            <td>${renderStatusBadge(e.status)}</td>
                            <td>
                                <button type="button" class="btn btn-secondary btn-sm" data-manage-enquiry="${escapeHtml(e.id)}">Respond</button>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;

    wrap.querySelectorAll('[data-manage-enquiry]').forEach((btn) => {
        btn.addEventListener('click', () => openManageEnquiryModal(btn.dataset.manageEnquiry));
    });

    renderPagination(pag, state.enquiriesPage, count || 0, (nextPage) => {
        state.enquiriesPage = nextPage;
        loadEnquiries();
    });
}

function openManageEnquiryModal(enquiryId) {
    const enquiry = state.enquiriesRows.find((e) => e.id === enquiryId);
    if (!enquiry) return;
    state.activeEnquiry = enquiry;

    clearAlert(document.getElementById('admin-enquiry-alert'));
    document.getElementById('admin-enquiry-summary').innerHTML = `
        <div class="detail-grid" style="margin-bottom:12px;">
            <div class="detail-item">
                <div class="detail-item-label">Reference</div>
                <div class="detail-item-value"><span class="ref-code">${escapeHtml(enquiry.enquiry_ref)}</span></div>
            </div>
            <div class="detail-item">
                <div class="detail-item-label">Customer</div>
                <div class="detail-item-value">${escapeHtml(enquiry.profiles?.full_name || 'Customer')}</div>
            </div>
        </div>
        <div class="detail-item">
            <div class="detail-item-label">${escapeHtml(enquiry.subject)}</div>
            <div class="detail-item-value" style="font-weight:400; white-space:pre-line;">${escapeHtml(enquiry.message)}</div>
        </div>
    `;

    document.getElementById('admin-enquiry-status').value = enquiry.status === 'new' ? 'responded' : enquiry.status;
    document.getElementById('admin-enquiry-response').value = enquiry.admin_response || '';
    openModal(document.getElementById('admin-enquiry-modal'));
}

async function handleEnquiryUpdateSubmit(event) {
    event.preventDefault();
    const enquiry = state.activeEnquiry;
    if (!enquiry) return;

    const alertEl = document.getElementById('admin-enquiry-alert');
    const status = document.getElementById('admin-enquiry-status').value;
    const responseText = document.getElementById('admin-enquiry-response').value.trim();
    const saveBtn = document.getElementById('admin-enquiry-save-btn');

    clearAlert(alertEl);
    setButtonLoading(saveBtn, true, 'Saving...');

    const payload = {
        status,
        admin_response: responseText || null,
    };
    if (responseText) {
        payload.responded_by = state.user.id;
        payload.responded_at = new Date().toISOString();
    }

    const { error } = await state.supabase
        .from('enquiries')
        .update(payload)
        .eq('id', enquiry.id);

    setButtonLoading(saveBtn, false);

    if (error) {
        showAlert(alertEl, error.message || 'Could not save enquiry response.', 'error');
        return;
    }

    closeModal(document.getElementById('admin-enquiry-modal'));
    showToast(`Enquiry ${enquiry.enquiry_ref} updated.`, 'success');
    await Promise.all([loadEnquiries(), loadOverviewStats()]);
}

// ============================================================================
// SAVED TRIPS OVERVIEW
// ============================================================================

async function loadSavedTrips() {
    const wrap = document.getElementById('admin-saved-table-wrap');
    const pag = document.getElementById('admin-saved-pagination');
    wrap.innerHTML = `<div class="loading-state"><div class="spinner spinner-dark"></div><span>Loading saved trips...</span></div>`;

    const from = (state.savedPage - 1) * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    if (state.savedTab === 'destinations') {
        const { data, count, error } = await state.supabase
            .from('saved_destinations')
            .select('id, created_at, profiles(full_name, email), destinations(name, location)', { count: 'exact' })
            .order('created_at', { ascending: false })
            .range(from, to);

        if (error) {
            wrap.innerHTML = `<div class="empty-state"><p>${escapeHtml(error.message)}</p></div>`;
            return;
        }
        if (!data || data.length === 0) {
            wrap.innerHTML = `<div class="empty-state"><h3>No saved destinations yet</h3><p>Customer bookmarks will appear here.</p></div>`;
            pag.classList.add('hidden');
            return;
        }

        wrap.innerHTML = `
            <div class="table-wrap">
                <table class="data-table">
                    <thead>
                        <tr><th>Customer</th><th>Destination</th><th>Location</th><th>Saved On</th></tr>
                    </thead>
                    <tbody>
                        ${data.map((r) => `
                            <tr>
                                <td>
                                    <div class="cell-primary">${escapeHtml(r.profiles?.full_name || 'Customer')}</div>
                                    <div class="cell-secondary">${escapeHtml(r.profiles?.email || '')}</div>
                                </td>
                                <td><div class="cell-primary">${escapeHtml(r.destinations?.name || '—')}</div></td>
                                <td>${escapeHtml(r.destinations?.location || '—')}</td>
                                <td>${escapeHtml(formatDate(r.created_at))}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;
        renderPagination(pag, state.savedPage, count || 0, (p) => {
            state.savedPage = p;
            loadSavedTrips();
        });
    } else {
        const { data, count, error } = await state.supabase
            .from('saved_packages')
            .select('id, created_at, profiles(full_name, email), packages(name, destination, price_usd)', { count: 'exact' })
            .order('created_at', { ascending: false })
            .range(from, to);

        if (error) {
            wrap.innerHTML = `<div class="empty-state"><p>${escapeHtml(error.message)}</p></div>`;
            return;
        }
        if (!data || data.length === 0) {
            wrap.innerHTML = `<div class="empty-state"><h3>No saved packages yet</h3><p>Customer package bookmarks will appear here.</p></div>`;
            pag.classList.add('hidden');
            return;
        }

        wrap.innerHTML = `
            <div class="table-wrap">
                <table class="data-table">
                    <thead>
                        <tr><th>Customer</th><th>Package</th><th>Destination</th><th>Price</th><th>Saved On</th></tr>
                    </thead>
                    <tbody>
                        ${data.map((r) => `
                            <tr>
                                <td>
                                    <div class="cell-primary">${escapeHtml(r.profiles?.full_name || 'Customer')}</div>
                                    <div class="cell-secondary">${escapeHtml(r.profiles?.email || '')}</div>
                                </td>
                                <td><div class="cell-primary">${escapeHtml(r.packages?.name || '—')}</div></td>
                                <td>${escapeHtml(r.packages?.destination || '—')}</td>
                                <td>${escapeHtml(formatCurrency(r.packages?.price_usd))}</td>
                                <td>${escapeHtml(formatDate(r.created_at))}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;
        renderPagination(pag, state.savedPage, count || 0, (p) => {
            state.savedPage = p;
            loadSavedTrips();
        });
    }
}

// ============================================================================
// AUTH & INITIALIZATION
// ============================================================================

async function enterAdminConsole(user) {
    // Double-verify admin privilege on database side before displaying any data
    const isAdmin = await verifyIsAdmin();
    if (!isAdmin) {
        document.getElementById('admin-denied-message').textContent =
            'Access denied. Your account does not have an active administrator role in Travelove.';
        showGate('denied');
        return;
    }

    const profile = await fetchProfile(user.id);
    if (!profile || profile.role !== 'admin' || profile.status !== 'active') {
        showGate('denied');
        return;
    }

    state.user = user;
    state.adminProfile = profile;

    document.getElementById('admin-avatar').textContent = getInitials(profile.full_name, profile.email);
    document.getElementById('admin-name').textContent = profile.full_name || 'Administrator';
    document.getElementById('admin-email-display').textContent = profile.email || user.email;
    document.getElementById('admin-welcome-title').textContent = `Welcome, ${(profile.full_name || 'Admin').split(/\s+/)[0]}`;

    gateEl.classList.add('hidden');
    adminShell.classList.remove('hidden');

    await loadOverviewStats();
}

async function handleAdminLogout() {
    await signOutUser();
    window.location.replace(`${SITE_CONFIG.loginUrl}?reason=logged_out`);
}

function bindEvents() {
    drawer = initSidebarDrawer();
    initModals();
    initPasswordToggles();

    document.querySelectorAll('.sidebar-link[data-section]').forEach((btn) => {
        btn.addEventListener('click', () => activateSection(btn.dataset.section));
    });
    document.querySelectorAll('[data-admin-nav]').forEach((btn) => {
        btn.addEventListener('click', () => activateSection(btn.dataset.adminNav));
    });

    document.getElementById('admin-refresh-btn')?.addEventListener('click', async () => {
        await loadOverviewStats();
        showToast('Dashboard data refreshed.', 'info', 2500);
    });

    document.getElementById('admin-logout-btn')?.addEventListener('click', handleAdminLogout);
    document.getElementById('admin-topbar-logout-btn')?.addEventListener('click', handleAdminLogout);
    document.getElementById('denied-logout-btn')?.addEventListener('click', handleAdminLogout);

    // Search & filter listeners
    document.getElementById('customer-search')?.addEventListener('input', debounce(() => {
        state.customersPage = 1;
        loadCustomers();
    }));
    document.getElementById('customer-status-filter')?.addEventListener('change', () => {
        state.customersPage = 1;
        loadCustomers();
    });

    document.getElementById('booking-search')?.addEventListener('input', debounce(() => {
        state.bookingsPage = 1;
        loadBookings();
    }));
    document.getElementById('booking-status-filter')?.addEventListener('change', () => {
        state.bookingsPage = 1;
        loadBookings();
    });

    document.getElementById('enquiry-search')?.addEventListener('input', debounce(() => {
        state.enquiriesPage = 1;
        loadEnquiries();
    }));
    document.getElementById('enquiry-status-filter')?.addEventListener('change', () => {
        state.enquiriesPage = 1;
        loadEnquiries();
    });

    document.querySelectorAll('[data-saved-tab]').forEach((tab) => {
        tab.addEventListener('click', () => {
            state.savedTab = tab.dataset.savedTab;
            state.savedPage = 1;
            document.querySelectorAll('[data-saved-tab]').forEach((t) => {
                const active = t === tab;
                t.classList.toggle('is-active', active);
                t.setAttribute('aria-selected', active ? 'true' : 'false');
            });
            loadSavedTrips();
        });
    });

    document.getElementById('admin-booking-form')?.addEventListener('submit', handleBookingUpdateSubmit);
    document.getElementById('admin-enquiry-form')?.addEventListener('submit', handleEnquiryUpdateSubmit);

    // Admin login form inside gate
    document.getElementById('admin-login-form')?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const alertEl = document.getElementById('admin-login-alert');
        const email = document.getElementById('admin-email').value.trim();
        const password = document.getElementById('admin-password').value;
        const submitBtn = document.getElementById('admin-login-btn');

        clearAlert(alertEl);
        if (!isValidEmail(email) || !password) {
            showAlert(alertEl, 'Please enter a valid email address and password.', 'error');
            return;
        }

        setButtonLoading(submitBtn, true, 'Verifying...');
        try {
            const { user } = await signInCustomer({ email, password, rememberMe: false });
            setButtonLoading(submitBtn, false);
            showGate('loading');
            await enterAdminConsole(user);
        } catch (error) {
            setButtonLoading(submitBtn, false);
            showAlert(alertEl, error.message || 'Unable to sign in.', 'error');
        }
    });
}

async function init() {
    bindEvents();

    if (!isSupabaseConfigured()) {
        document.getElementById('admin-denied-message').textContent =
            'Supabase is not configured yet. Add your project URL and public anon key in js/config.js and execute supabase/schema.sql first.';
        showGate('denied');
        return;
    }

    try {
        state.supabase = await getSupabase();
        const session = await getCurrentSession();

        state.supabase.auth.onAuthStateChange((event) => {
            if (event === 'SIGNED_OUT') {
                showGate('login');
            }
        });

        if (!session?.user) {
            showGate('login');
            return;
        }

        await enterAdminConsole(session.user);
    } catch (error) {
        console.error('Admin initialization failed:', error);
        showGate('login');
    }
}

init();

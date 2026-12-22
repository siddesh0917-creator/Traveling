/**
 * Travelove – Shared Utilities (Escaping, Validation, Formatting, UI Helpers)
 */

const HTML_ESCAPE_MAP = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
};

export function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char]);
}

export function sanitizeImageUrl(url) {
    const fallback = 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=800&q=70';
    if (!url || typeof url !== 'string') return fallback;
    try {
        const parsed = new URL(url, window.location.origin);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            return parsed.href;
        }
        return fallback;
    } catch {
        return fallback;
    }
}

export function sanitizePageUrl(url, fallback = 'index.html') {
    if (!url || typeof url !== 'string') return fallback;
    const trimmed = url.trim();
    if (trimmed.startsWith('//') || /^[a-z]+:/i.test(trimmed)) {
        try {
            const parsed = new URL(trimmed);
            if (parsed.origin === window.location.origin) {
                return parsed.pathname + parsed.search + parsed.hash;
            }
        } catch {
            return fallback;
        }
        return fallback;
    }
    return trimmed;
}

export function getSafeRedirectTarget(rawTarget, fallback = 'dashboard.html') {
    if (!rawTarget || typeof rawTarget !== 'string') return fallback;
    const trimmed = rawTarget.trim();
    // Reject protocol-relative or external URLs and javascript: schemes
    if (
        !trimmed ||
        trimmed.startsWith('//') ||
        trimmed.startsWith('\\') ||
        /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)
    ) {
        return fallback;
    }
    try {
        const parsed = new URL(trimmed, window.location.origin);
        if (parsed.origin !== window.location.origin) return fallback;
        const clean = parsed.pathname.replace(/^\/+/, '') + parsed.search + parsed.hash;
        return clean || fallback;
    } catch {
        return fallback;
    }
}

export function isValidEmail(email) {
    if (!email || typeof email !== 'string') return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

export function isValidPhone(phone) {
    if (!phone || typeof phone !== 'string') return false;
    const cleaned = phone.trim();
    if (!/^[+\d\s().-]+$/.test(cleaned)) return false;
    const digits = cleaned.replace(/\D/g, '');
    return digits.length >= 7 && digits.length <= 15;
}

export function evaluatePasswordStrength(password) {
    const value = password || '';
    const checks = {
        length: value.length >= 8,
        upper: /[A-Z]/.test(value),
        lower: /[a-z]/.test(value),
        number: /\d/.test(value),
        symbol: /[^A-Za-z0-9]/.test(value),
    };

    let score = 0;
    if (checks.length) score += 1;
    if (checks.upper && checks.lower) score += 1;
    if (checks.number) score += 1;
    if (checks.symbol || value.length >= 12) score += 1;

    const labels = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'];
    const levelClasses = ['', 'weak', 'fair', 'good', 'strong'];

    return {
        score,
        checks,
        label: value ? labels[score] : '',
        levelClass: value ? levelClasses[score] : '',
        isAcceptable: checks.length && checks.lower && (checks.upper || checks.number || checks.symbol),
    };
}

export function formatDate(value, options = {}) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        ...options,
    });
}

export function formatDateTime(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

export function formatCurrency(amount) {
    if (amount === null || amount === undefined || amount === '') return '—';
    const num = Number(amount);
    if (Number.isNaN(num)) return '—';
    return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: num % 1 === 0 ? 0 : 2,
    }).format(num);
}

export function getInitials(name, email = '') {
    const source = (name || email || 'T').trim();
    const parts = source.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
}

export function formatStatusLabel(status) {
    if (!status) return 'Unknown';
    return String(status)
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function renderStatusBadge(status) {
    const safe = String(status || 'unknown').toLowerCase().replace(/[^a-z_]/g, '');
    const iconMap = {
        pending: 'fa-clock',
        confirmed: 'fa-circle-check',
        rejected: 'fa-circle-xmark',
        cancelled: 'fa-ban',
        new: 'fa-envelope',
        in_progress: 'fa-spinner',
        responded: 'fa-reply',
        closed: 'fa-box-archive',
        active: 'fa-circle-check',
        suspended: 'fa-user-slash',
        admin: 'fa-shield-halved',
        customer: 'fa-user',
    };
    const icon = iconMap[safe] || 'fa-circle-info';
    return `<span class="badge badge-${safe}"><i class="fa-solid ${icon}" aria-hidden="true"></i>${escapeHtml(formatStatusLabel(status))}</span>`;
}

export function getTodayIsoDate() {
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

export function isFutureOrTodayDate(dateStr) {
    if (!dateStr) return false;
    return String(dateStr).slice(0, 10) >= getTodayIsoDate();
}

export function debounce(fn, delay = 280) {
    let timer = null;
    return (...args) => {
        if (timer) window.clearTimeout(timer);
        timer = window.setTimeout(() => fn(...args), delay);
    };
}

export function setButtonLoading(button, isLoading, loadingText = 'Please wait...') {
    if (!button) return;
    if (isLoading) {
        if (!button.dataset.originalHtml) {
            button.dataset.originalHtml = button.innerHTML;
        }
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        button.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>${escapeHtml(loadingText)}</span>`;
    } else {
        button.disabled = false;
        button.removeAttribute('aria-busy');
        if (button.dataset.originalHtml) {
            button.innerHTML = button.dataset.originalHtml;
            delete button.dataset.originalHtml;
        }
    }
}

export function showAlert(container, message, type = 'info', htmlContent = null) {
    if (!container) return;
    if (!message && !htmlContent) {
        container.innerHTML = '';
        container.classList.add('hidden');
        return;
    }

    const icons = {
        error: 'fa-circle-exclamation',
        success: 'fa-circle-check',
        warning: 'fa-triangle-exclamation',
        info: 'fa-circle-info',
    };
    const icon = icons[type] || icons.info;

    container.classList.remove('hidden');
    container.innerHTML = `
        <div class="alert alert-${escapeHtml(type)}" role="${type === 'error' ? 'alert' : 'status'}">
            <i class="fa-solid ${icon}" aria-hidden="true"></i>
            <div class="alert-content">${htmlContent !== null ? htmlContent : escapeHtml(message)}</div>
        </div>
    `;
}

export function clearAlert(container) {
    if (!container) return;
    container.innerHTML = '';
    container.classList.add('hidden');
}

export function setFieldError(inputEl, errorEl, message) {
    if (inputEl) {
        if (message) {
            inputEl.classList.add('is-invalid');
            inputEl.setAttribute('aria-invalid', 'true');
        } else {
            inputEl.classList.remove('is-invalid');
            inputEl.removeAttribute('aria-invalid');
        }
    }
    if (errorEl) {
        errorEl.textContent = message || '';
    }
}

let toastContainerEl = null;

export function showToast(message, type = 'info', duration = 4200) {
    if (!toastContainerEl) {
        toastContainerEl = document.getElementById('toast-container');
        if (!toastContainerEl) {
            toastContainerEl = document.createElement('div');
            toastContainerEl.id = 'toast-container';
            toastContainerEl.className = 'toast-container';
            toastContainerEl.setAttribute('aria-live', 'polite');
            document.body.appendChild(toastContainerEl);
        }
    }

    const icons = {
        success: 'fa-circle-check',
        error: 'fa-circle-exclamation',
        warning: 'fa-triangle-exclamation',
        info: 'fa-circle-info',
    };

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    toast.innerHTML = `
        <i class="fa-solid ${icons[type] || icons.info}" aria-hidden="true" style="margin-top:2px;"></i>
        <span>${escapeHtml(message)}</span>
        <button type="button" class="toast-close" aria-label="Dismiss notification">
            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
        </button>
    `;

    const dismiss = () => {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
    };

    toast.querySelector('.toast-close')?.addEventListener('click', dismiss);
    toastContainerEl.appendChild(toast);

    if (duration > 0) {
        window.setTimeout(dismiss, duration);
    }
}

export function buildAbsoluteUrl(relativePath) {
    return new URL(relativePath, window.location.href).href;
}

export function sanitizePostgrestSearch(value) {
    // Remove characters that have special meaning in PostgREST .or() filter syntax
    return String(value || '')
        .trim()
        .replace(/[%_,()]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

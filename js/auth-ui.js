/**
 * Travelove – Shared UI Interaction Helpers
 * Password visibility toggle, mobile sidebar drawer, and modal management.
 */

export function initPasswordToggles(root = document) {
    root.querySelectorAll('[data-toggle-password]').forEach((btn) => {
        if (btn.dataset.bound === 'true') return;
        btn.dataset.bound = 'true';

        btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-toggle-password');
            const input = targetId ? document.getElementById(targetId) : null;
            if (!input) return;

            const isHidden = input.type === 'password';
            input.type = isHidden ? 'text' : 'password';
            btn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
            btn.setAttribute('aria-pressed', isHidden ? 'true' : 'false');

            const icon = btn.querySelector('i');
            if (icon) {
                icon.className = isHidden ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye';
            }
        });
    });
}

export function initSidebarDrawer() {
    const sidebar = document.getElementById('app-sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    const openBtn = document.getElementById('menu-toggle');
    const closeBtn = document.getElementById('sidebar-close');

    if (!sidebar) return { close: () => {} };

    const open = () => {
        sidebar.classList.add('is-open');
        overlay?.classList.add('is-open');
        openBtn?.setAttribute('aria-expanded', 'true');
    };

    const close = () => {
        sidebar.classList.remove('is-open');
        overlay?.classList.remove('is-open');
        openBtn?.setAttribute('aria-expanded', 'false');
    };

    openBtn?.addEventListener('click', open);
    closeBtn?.addEventListener('click', close);
    overlay?.addEventListener('click', close);

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && sidebar.classList.contains('is-open')) {
            close();
        }
    });

    return { open, close };
}

export function openModal(modalEl) {
    if (!modalEl) return;
    modalEl.classList.remove('hidden');
    modalEl.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';

    const focusTarget = modalEl.querySelector('input:not([type="hidden"]), select, textarea, button[data-autofocus]');
    if (focusTarget) {
        window.setTimeout(() => focusTarget.focus(), 40);
    }
}

export function closeModal(modalEl) {
    if (!modalEl) return;
    modalEl.classList.add('hidden');
    modalEl.setAttribute('aria-hidden', 'true');

    const anyOpen = document.querySelector('.modal-backdrop:not(.hidden)');
    if (!anyOpen) {
        document.body.style.overflow = '';
    }
}

export function initModals() {
    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
        backdrop.addEventListener('click', (event) => {
            if (event.target === backdrop) {
                closeModal(backdrop);
            }
        });
        backdrop.querySelectorAll('[data-modal-close]').forEach((btn) => {
            btn.addEventListener('click', () => closeModal(backdrop));
        });
    });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            const openModals = Array.from(document.querySelectorAll('.modal-backdrop:not(.hidden)'));
            const top = openModals[openModals.length - 1];
            if (top) closeModal(top);
        }
    });
}

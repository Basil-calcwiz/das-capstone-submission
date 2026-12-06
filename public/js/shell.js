import * as api from './api.js';
import { getUser, saveSession, clearSession } from './session.js';
import { el, clear, showToast } from './ui.js';

export const DEMO_ACCOUNTS = [
  {
    name: 'Tunde Bakare (Lagos Live)',
    email: 'organizer@pulsetix.ng',
    password: 'Password123!',
    role: 'organizer',
    hint: 'Owns Lagos Tech & Afrobeats · Edit & Bookings',
  },
  {
    name: 'Amina Yusuf (Abuja Events)',
    email: 'amina@pulsetix.ng',
    password: 'Password123!',
    role: 'organizer',
    hint: 'Owns Abuja & Enugu · Tests Org Isolation',
  },
  {
    name: 'Adaobi Okafor',
    email: 'ada@pulsetix.ng',
    password: 'Password123!',
    role: 'attendee',
    hint: 'Has Paid QR Passes · Ready to Scan or Refund',
  },
  {
    name: 'Chidi Nwosu',
    email: 'chidi@pulsetix.ng',
    password: 'Password123!',
    role: 'attendee',
    hint: 'On Sold-Out Waitlist · Tests Timed Offers',
  },
  {
    name: 'Musa Danjuma',
    email: 'staff@pulsetix.ng',
    password: 'Password123!',
    role: 'staff',
    hint: 'Assigned to Lagos Gates · Door QR Scanner',
  },
];

const THEME_KEY = 'pulsetix_theme';

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {}
}

function initTheme() {
  let saved = 'light';
  try {
    saved = localStorage.getItem(THEME_KEY) || 'light';
  } catch {}
  applyTheme(saved);
  return saved;
}

export function redirectForRole(role) {
  if (role === 'organizer') return '/organizer';
  if (role === 'staff') return '/checkin';
  return '/';
}

let cachedMetaPromise = null;
export function fetchAppMeta() {
  if (!cachedMetaPromise) {
    cachedMetaPromise = api.getMeta().catch(() => ({ demoMode: false }));
  }
  return cachedMetaPromise;
}

function normalizeRoute(path) {
  const clean = String(path || '/').split('?')[0].replace(/\.html$/i, '').replace(/\/+$/, '');
  return clean === '' || clean === '/index' ? '/' : clean;
}

function shortDisplayName(user) {
  const raw = (user?.name || user?.email || 'User').trim();
  const stripped = raw.replace(/\s*\([^)]*\)\s*$/, '').trim();
  return stripped || raw;
}

export async function mountShell(activePath = location.pathname) {
  const header = document.querySelector('header.site-header');
  if (!header) return;

  let currentTheme = initTheme();
  const user = getUser();
  const meta = await fetchAppMeta();
  const currentRoute = normalizeRoute(activePath);

  clear(header);

  const brand = el('a', { class: 'brand', href: '/' }, [
    el('span', { class: 'brand-mark', text: 'P' }),
    el('span', { text: 'PulseTix' }),
  ]);

  const navItems = [
    { href: '/', label: 'Browse' },
    { href: '/tickets', label: 'My Tickets' },
  ];
  if (!user || user.role === 'organizer') {
    navItems.push({ href: '/organizer', label: 'Organizer' });
  }
  if (!user || user.role === 'staff' || user.role === 'organizer') {
    navItems.push({ href: '/checkin', label: 'Door Check-in' });
  }

  const nav = el(
    'nav',
    { class: 'nav-links', 'aria-label': 'Primary' },
    navItems.map((item) => {
      const isActive = item.href === '/' ? currentRoute === '/' : currentRoute === item.href;
      return el('a', {
        href: item.href,
        class: isActive ? 'active' : undefined,
        'aria-current': isActive ? 'page' : undefined,
        text: item.label,
      });
    }),
  );

  const actions = el('div', { class: 'header-actions' });

  // Theme toggle
  const themeBtn = el('button', {
    type: 'button',
    class: 'icon-btn',
    'aria-label': 'Toggle dark mode',
    text: currentTheme === 'dark' ? '☀️ Light' : '🌙 Dark',
    onclick: () => {
      currentTheme = currentTheme === 'dark' ? 'light' : 'dark';
      applyTheme(currentTheme);
      themeBtn.textContent = currentTheme === 'dark' ? '☀️ Light' : '🌙 Dark';
    },
  });
  actions.append(themeBtn);

  // Dev-only 1-Click Demo Role Switcher (strictly gated by GET /api/meta -> demoMode: true)
  if (meta?.demoMode === true) {
    const menu = el('div', { class: 'demo-menu', role: 'menu' }, [
      el('div', { class: 'demo-menu-title', text: '⚡ Dev Demo Role Switcher' }),
      ...DEMO_ACCOUNTS.map((acct) =>
        el(
          'button',
          {
            type: 'button',
            class: 'demo-acct-btn',
            onclick: async () => {
              try {
                const res = await api.login({ email: acct.email, password: acct.password });
                saveSession(res);
                showToast(`Switched to ${acct.name} (${acct.role})`);
                location.href = redirectForRole(res.user?.role);
              } catch (err) {
                showToast(`Demo login failed: ${err.message}`, 'error');
              }
            },
          },
          [
            el('div', { class: 'demo-acct-top' }, [
              el('span', { text: acct.name }),
              el('span', { class: 'role-tag', text: acct.role }),
            ]),
            el('span', { class: 'demo-acct-sub', text: acct.hint }),
          ],
        ),
      ),
    ]);

    const switcherBtn = el('button', {
      type: 'button',
      class: 'icon-btn',
      text: '⚡ Demo Roles',
      onclick: (e) => {
        e.stopPropagation();
        menu.classList.toggle('open');
      },
    });

    document.addEventListener('click', (e) => {
      if (!wrap.contains(e.target)) menu.classList.remove('open');
    });

    const wrap = el('div', { class: 'demo-switcher-wrap' }, [switcherBtn, menu]);
    actions.append(wrap);
  }

  if (user) {
    const displayName = shortDisplayName(user);
    const initials = displayName.slice(0, 2).toUpperCase();
    const userPill = el('div', { class: 'user-pill' }, [
      el('span', { class: 'user-avatar', text: initials }),
      el('span', { text: displayName }),
      el('span', { class: 'role-tag', text: user.role || 'attendee' }),
    ]);

    const signOutBtn = el('button', {
      type: 'button',
      class: 'icon-btn',
      text: 'Sign Out',
      onclick: () => {
        clearSession();
        showToast('Signed out');
        location.href = '/login';
      },
    });
    actions.append(userPill, signOutBtn);
  } else {
    actions.append(
      el('a', {
        href: '/login',
        class: 'icon-btn',
        text: 'Log In / Sign Up',
      }),
    );
  }

  header.append(brand, nav, actions);

  // Render clean site footer with API Docs (/docs) link
  let footer = document.querySelector('footer.site-footer');
  if (!footer) {
    footer = el('footer', { class: 'site-footer' });
    document.body.append(footer);
  }
  clear(footer);
  footer.append(
    el('span', { text: '© 2026 PulseTix — Event Ticketing · Zero-Oversell Atomic Engine' }),
    el('nav', { class: 'footer-links', 'aria-label': 'Footer' }, [
      el('a', { href: '/', text: 'Browse Events' }),
      el('a', { href: '/tickets', text: 'My Tickets' }),
      el('a', { href: '/docs', text: 'API Docs (OpenAPI 3.1)' }),
    ]),
  );
}

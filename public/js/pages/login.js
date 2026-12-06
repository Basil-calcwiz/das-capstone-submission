import * as api from '../api.js';
import { saveSession } from '../session.js';
import { mountShell, fetchAppMeta, DEMO_ACCOUNTS, redirectForRole } from '../shell.js';
import { el, clear, showToast } from '../ui.js';

const tabLogin = document.querySelector('#tab-login');
const tabSignup = document.querySelector('#tab-signup');
const formLogin = document.querySelector('#form-login');
const formSignup = document.querySelector('#form-signup');
const errorEl = document.querySelector('#auth-error');
const roleInput = document.querySelector('#signup-role');
const roleCardsEl = document.querySelector('#role-cards');
const demoPanel = document.querySelector('#demo-panel');
const demoList = document.querySelector('#demo-accounts-list');

const ROLES = [
  { id: 'attendee', label: '🎟️ Attendee', sub: 'Buy & manage tickets' },
  { id: 'organizer', label: '🎪 Organizer', sub: 'Host & sell events' },
  { id: 'staff', label: '🛡️ Door Staff', sub: 'Scan QR at gates' },
];

function renderRoleCards() {
  clear(roleCardsEl);
  for (const r of ROLES) {
    roleCardsEl.append(
      el(
        'button',
        {
          type: 'button',
          class: `role-card ${roleInput.value === r.id ? 'active' : ''}`,
          onclick: () => {
            roleInput.value = r.id;
            renderRoleCards();
          },
        },
        [
          el('div', { text: r.label }),
          el('div', { class: 'meta', style: 'font-size: 0.72rem; margin-top: 2px;', text: r.sub }),
        ],
      ),
    );
  }
}

function setTab(isLogin) {
  tabLogin.classList.toggle('active', isLogin);
  tabSignup.classList.toggle('active', !isLogin);
  formLogin.style.display = isLogin ? 'flex' : 'none';
  formSignup.style.display = isLogin ? 'none' : 'flex';
  errorEl.textContent = '';
}

tabLogin.addEventListener('click', () => setTab(true));
tabSignup.addEventListener('click', () => setTab(false));

formLogin.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorEl.textContent = '';
  const data = new FormData(formLogin);
  const email = data.get('email');
  const password = data.get('password');

  const btn = formLogin.querySelector('button[type="submit"]');
  btn.disabled = true;
  btn.textContent = 'Signing in…';

  try {
    const res = await api.login({ email, password });
    saveSession(res);
    showToast(`Welcome back, ${res.user?.name || res.user?.email}!`);
    location.href = redirectForRole(res.user?.role);
  } catch (err) {
    errorEl.textContent = err.message || 'Login failed';
    btn.disabled = false;
    btn.textContent = 'Sign In';
  }
});

formSignup.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorEl.textContent = '';
  const data = new FormData(formSignup);
  const name = data.get('name');
  const email = data.get('email');
  const password = data.get('password');
  const role = data.get('role');

  const btn = formSignup.querySelector('button[type="submit"]');
  btn.disabled = true;
  btn.textContent = 'Creating account…';

  try {
    const res = await api.signup({ name, email, password, role });
    saveSession(res);
    showToast(`Account created as ${res.user?.role}!`);
    location.href = redirectForRole(res.user?.role);
  } catch (err) {
    errorEl.textContent = err.message || 'Signup failed';
    btn.disabled = false;
    btn.textContent = 'Create Account';
  }
});

async function initDemoPanel() {
  const meta = await fetchAppMeta();
  if (meta?.demoMode !== true) {
    demoPanel.style.display = 'none';
    document.querySelector('#auth-layout').style.gridTemplateColumns = '1fr';
    document.querySelector('#auth-layout').style.maxWidth = '500px';
    return;
  }

  demoPanel.style.display = 'block';
  clear(demoList);
  for (const acct of DEMO_ACCOUNTS) {
    demoList.append(
      el(
        'button',
        {
          type: 'button',
          class: 'demo-acct-btn',
          onclick: async () => {
            try {
              const res = await api.login({ email: acct.email, password: acct.password });
              saveSession(res);
              showToast(`Logged in as ${acct.name}`);
              location.href = redirectForRole(res.user?.role);
            } catch (err) {
              errorEl.textContent = `Demo login failed: ${err.message}`;
            }
          },
        },
        [
          el('div', { class: 'demo-acct-top' }, [
            el('span', { text: acct.name }),
            el('span', { class: 'role-tag', text: acct.role }),
          ]),
          el('span', { class: 'demo-acct-sub', text: `${acct.email} · ${acct.hint}` }),
        ],
      ),
    );
  }
}

await mountShell('/login');
renderRoleCards();
await initDemoPanel();

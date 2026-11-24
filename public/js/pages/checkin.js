import * as api from '../api.js';
import { isLoggedIn, clearSession, getUser } from '../session.js';
import { el, clear, formatDate } from '../ui.js';

const statusEl = document.querySelector('#page-status');
const form = document.querySelector('#checkin-form');
const tokenInput = document.querySelector('#ticket-token');
const eventIdInput = document.querySelector('#event-id');
const submitBtn = document.querySelector('#checkin-btn');
const resultEl = document.querySelector('#checkin-result');
const historyEl = document.querySelector('#scan-history');
const navLogin = document.querySelector('#nav-login');

const scanHistory = [];

function updateNav() {
  const user = getUser();
  if (user) {
    navLogin.textContent = `Sign Out (${user.name || user.email} [${user.role || 'staff'}])`;
    navLogin.href = '#';
    navLogin.addEventListener('click', (e) => {
      e.preventDefault();
      clearSession();
      location.href = '/login';
    });
  }
}

function renderHistory() {
  if (scanHistory.length === 0) {
    historyEl.innerHTML = '<p class="meta">No scans recorded in this session yet.</p>';
    return;
  }

  clear(historyEl);
  for (const scan of scanHistory) {
    const item = el(
      'div',
      {
        class: 'ticket-item',
        style: `border-left: 4px solid ${scan.admitted ? 'var(--green)' : 'var(--red)'};`,
      },
      [
        el('div', {}, [
          el('h4', { text: scan.admitted ? `✓ ADMITTED: ${scan.reference}` : `✗ REJECTED: ${scan.reference || 'Unknown'}` }),
          el('p', { class: 'meta', text: scan.message }),
          el('p', { class: 'meta', style: 'font-size: 11px;', text: scan.time }),
        ]),
        el('span', {
          class: `badge ${scan.admitted ? 'badge-paid' : 'badge-soldout'}`,
          text: scan.admitted ? 'ADMITTED' : 'DENIED',
        }),
      ],
    );
    historyEl.append(item);
  }
}

function showResult({ admitted, title, message, details = [] }) {
  clear(resultEl);
  const banner = el(
    'div',
    {
      style: `padding: 16px; border-radius: 8px; margin-bottom: 12px; background: ${
        admitted ? '#e6f4ea' : '#fce8e6'
      }; border: 1px solid ${admitted ? 'var(--green)' : 'var(--red)'};`,
    },
    [
      el('h3', {
        style: `margin: 0 0 8px; color: ${admitted ? 'var(--green)' : 'var(--red)'}; font-size: 1.25rem;`,
        text: title,
      }),
      el('p', { style: 'margin: 0; font-weight: 500;', text: message }),
      ...details.map((d) => el('p', { class: 'meta', style: 'margin: 4px 0 0;', text: d })),
    ],
  );
  resultEl.append(banner);
}

function checkAccess() {
  if (!isLoggedIn()) {
    statusEl.innerHTML = 'Authentication required. Please <a href="/login">log in as staff or organizer</a>.';
    form.style.display = 'none';
    return false;
  }

  const user = getUser();
  if (user.role && user.role !== 'staff' && user.role !== 'organizer') {
    statusEl.innerHTML = '<span class="error">Access denied: Your account role is attendee. Check-in is restricted to staff and organizers.</span>';
    form.style.display = 'none';
    return false;
  }

  statusEl.textContent = `Active staff session: ${user.name || user.email} (${user.role || 'staff'}). Ready to scan.`;
  form.style.display = 'block';
  return true;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const token = tokenInput.value.trim();
  const eventId = eventIdInput.value.trim() || undefined;

  if (!token) {
    alert('Please paste or scan a ticket token.');
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Verifying…';

  try {
    const res = await api.checkInTicket({ token, eventId });
    const timeStr = formatDate(res.checkedInAt || new Date().toISOString());

    showResult({
      admitted: true,
      title: '✓ ADMITTED — ENTRY GRANTED',
      message: `Booking Reference: ${res.reference}`,
      details: [
        `Quantity: ${res.quantity} ticket(s) admitted`,
        `Timestamp: ${timeStr}`,
      ],
    });

    scanHistory.unshift({
      admitted: true,
      reference: res.reference,
      message: `${res.quantity} ticket(s) admitted`,
      time: timeStr,
    });

    tokenInput.value = '';
    tokenInput.focus();
  } catch (err) {
    let title = '✗ REJECTED — ENTRY DENIED';
    let message = err.message;
    const details = [];

    if (err.code === 'DUPLICATE_SCAN') {
      title = '✗ DUPLICATE SCAN — ALREADY USED';
      message = 'This ticket has ALREADY been scanned and admitted!';
      if (err.details?.checkedInAt) {
        details.push(`First scanned at: ${formatDate(err.details.checkedInAt)}`);
      }
    } else if (err.code === 'INVALID_TOKEN') {
      title = '✗ FORGED / INVALID TOKEN';
      message = 'Cryptographic signature verification failed. Code is fraudulent or corrupted.';
    } else if (err.code === 'INVALID_STATE') {
      title = '✗ INVALID BOOKING STATUS';
      message = `This ticket is not valid for entry (${err.message}).`;
    } else if (err.code === 'FORBIDDEN') {
      title = '✗ FORBIDDEN';
      message = 'Only staff or organizers are authorized to check in tickets.';
    }

    showResult({
      admitted: false,
      title,
      message,
      details,
    });

    scanHistory.unshift({
      admitted: false,
      reference: token.substring(0, 16) + '…',
      message: `${title}: ${message}`,
      time: new Date().toLocaleTimeString(),
    });
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Verify & Admit';
    renderHistory();
  }
});

updateNav();
checkAccess();

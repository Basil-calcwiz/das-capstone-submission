import * as api from '../api.js';
import { isLoggedIn, clearSession, getUser } from '../session.js';
import { el, clear, formatMoney, formatDate } from '../ui.js';

const statusEl = document.querySelector('#page-status');
const listEl = document.querySelector('#booking-list');
const navLogin = document.querySelector('#nav-login');

function updateNav() {
  const user = getUser();
  if (user) {
    navLogin.textContent = `Sign Out (${user.name || user.email})`;
    navLogin.href = '#';
    navLogin.addEventListener('click', (e) => {
      e.preventDefault();
      clearSession();
      location.href = '/login';
    });
  }
}

async function handlePay(reference, btn) {
  btn.disabled = true;
  btn.textContent = 'Processing…';
  try {
    await api.pay(reference, 'tok_success');
    await loadBookings();
  } catch (err) {
    alert(`Payment failed: ${err.message}`);
    btn.disabled = false;
    btn.textContent = 'Pay Now';
  }
}

async function handleCancel(reference, btn) {
  if (!confirm('Are you sure you want to cancel this booking?')) return;
  btn.disabled = true;
  btn.textContent = 'Cancelling…';
  try {
    await api.cancelBooking(reference);
    await loadBookings();
  } catch (err) {
    alert(`Cancellation failed: ${err.message}`);
    btn.disabled = false;
    btn.textContent = 'Cancel Booking';
  }
}

async function loadBookings() {
  if (!isLoggedIn()) {
    statusEl.innerHTML = 'Please <a href="/login">log in</a> to see your tickets.';
    clear(listEl);
    return;
  }

  statusEl.textContent = 'Loading your tickets…';
  try {
    const res = await api.listMyBookings();
    const bookings = res.bookings || [];

    if (bookings.length === 0) {
      statusEl.textContent = 'You do not have any tickets yet.';
      clear(listEl);
      return;
    }

    statusEl.textContent = '';
    clear(listEl);

    for (const b of bookings) {
      const badgeClass =
        b.status === 'paid'
          ? 'badge-paid'
          : b.status === 'pending'
          ? 'badge-pending'
          : 'badge-cancelled';

      const details = el('div', {}, [
        el('h3', { text: `Booking Ref: ${b.reference}` }),
        el('p', { class: 'meta', text: `Quantity: ${b.quantity} ticket(s) · ${formatMoney(b.amountCents)}` }),
        el('p', { class: 'meta', text: `Booked on: ${formatDate(b.createdAt)}` }),
        el('span', { class: `badge ${badgeClass}`, text: b.status.toUpperCase() }),
      ]);

      const actions = el('div', { style: 'display: flex; gap: 8px; align-items: center;' });

      if (b.status === 'pending') {
        const payBtn = el('button', { class: 'primary', text: 'Pay Now' });
        payBtn.addEventListener('click', () => handlePay(b.reference, payBtn));

        const cancelBtn = el('button', { text: 'Cancel' });
        cancelBtn.addEventListener('click', () => handleCancel(b.reference, cancelBtn));

        actions.append(payBtn, cancelBtn);
      }

      listEl.append(el('div', { class: 'ticket-item' }, [details, actions]));
    }
  } catch (err) {
    statusEl.textContent = `Error loading bookings: ${err.message}`;
  }
}

updateNav();
loadBookings();

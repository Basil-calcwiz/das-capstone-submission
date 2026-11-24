import * as api from '../api.js';
import { renderQrCode } from '../qr.js';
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

async function handleCancel(b, btn) {
  let promptMsg = 'Are you sure you want to cancel this booking?';
  if (b.status === 'paid') {
    try {
      const event = await api.getEvent(b.eventId);
      const daysUntil = (new Date(event.startsAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000);
      let pct = 0;
      if (daysUntil >= 7) pct = 100;
      else if (daysUntil >= 2) pct = 50;
      const refundCents = Math.floor((b.amountCents * pct) / 100);
      promptMsg = `Cancel this paid booking?\n\nRefund Policy Preview:\n• Event starts in: ${Math.max(0, daysUntil).toFixed(1)} days\n• Estimated refund: ${pct}% (${formatMoney(refundCents)})\n\nDo you want to confirm cancellation?`;
    } catch {
      promptMsg = 'Cancel this paid ticket? Your refund will be calculated automatically by policy.';
    }
  }

  if (!confirm(promptMsg)) return;
  btn.disabled = true;
  btn.textContent = 'Cancelling…';
  try {
    const res = await api.cancelBooking(b.reference);
    if (res?.refundCents !== undefined && res.refundCents > 0) {
      alert(`Booking cancelled! Refund of ${formatMoney(res.refundCents)} (${res.refundPercent}%) was issued.`);
    } else if (b.status === 'paid') {
      alert('Booking cancelled. According to the refund policy, no refund was issued because the event is within 48 hours.');
    } else {
      alert('Booking has been cancelled.');
    }
    await loadBookings();
  } catch (err) {
    alert(`Cancellation failed: ${err.message}`);
    btn.disabled = false;
    btn.textContent = b.status === 'paid' ? 'Cancel Ticket' : 'Cancel';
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
          : b.status === 'refunded'
          ? 'badge-cancelled'
          : 'badge-cancelled';

      const detailsChildren = [
        el('h3', { text: `Booking Ref: ${b.reference}` }),
        el('p', { class: 'meta', text: `Quantity: ${b.quantity} ticket(s) · ${formatMoney(b.amountCents)}` }),
        el('p', { class: 'meta', text: `Booked on: ${formatDate(b.createdAt)}` }),
        el('span', { class: `badge ${badgeClass}`, text: b.status.toUpperCase() }),
      ];

      if (b.status === 'refunded' && b.refundCents !== undefined) {
        detailsChildren.push(
          el('p', { class: 'meta', text: `Refunded: ${formatMoney(b.refundCents)} (${b.refundPercent}%)` }),
        );
      }

      if (b.status === 'checked_in' && b.checkedInAt) {
        detailsChildren.push(
          el('p', { class: 'meta', text: `Checked in at: ${formatDate(b.checkedInAt)}` }),
        );
      }

      if (b.status === 'paid' || b.status === 'checked_in') {
        const qrBox = el('div', { class: 'qr-container', style: 'margin: 12px 0;' });
        qrBox.textContent = 'Generating QR pass…';
        detailsChildren.push(qrBox);

        (async () => {
          try {
            let token = b.ticketToken;
            if (!token) {
              const res = await api.getTicketToken(b.reference);
              token = res.token;
            }
            clear(qrBox);
            renderQrCode(qrBox, token, { size: 160 });
            const shareBtn = el('button', {
              style: 'background: #25D366; color: #fff; border: 1px solid #1ebe5d; border-radius: 6px; padding: 6px 12px; font-size: 12px; margin-top: 8px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px;',
              text: '📱 Share on WhatsApp / SMS',
            });

            shareBtn.addEventListener('click', async (e) => {
              e.preventDefault();
              let shareText = `🎟️ Event Ticket Confirmation\nRef: ${b.reference}\nQuantity: ${b.quantity} ticket(s)\nStatus: ${b.status.toUpperCase()}\n\nPresent this at the door for entry!`;
              try {
                const event = await api.getEvent(b.eventId);
                shareText = `🎟️ Ticket Confirmation: ${event.title}\n📅 Date: ${formatDate(event.startsAt)}\n📍 Venue: ${event.venue}, ${event.city}\n🔖 Ref: ${b.reference}\n🎫 Quantity: ${b.quantity} ticket(s)\n\nShow this ticket reference at the entrance!`;
              } catch {}

              if (navigator.share) {
                try {
                  await navigator.share({
                    title: 'My Event Ticket',
                    text: shareText,
                  });
                  return;
                } catch {
                  // User dismissed share dialog
                }
              }

              const waUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
              window.open(waUrl, '_blank', 'noopener,noreferrer');
            });

            qrBox.append(
              el('p', {
                class: 'meta',
                style: 'font-size: 11px; margin-top: 4px; text-align: center;',
                text: b.status === 'checked_in' ? 'Ticket Checked In' : 'Scan for entry at door',
              }),
              shareBtn,
            );
          } catch {
            qrBox.textContent = '';
          }
        })();
      }

      const details = el('div', {}, detailsChildren);
      const actions = el('div', { style: 'display: flex; gap: 8px; align-items: center;' });

      if (b.status === 'pending') {
        const payBtn = el('button', { class: 'primary', text: 'Pay Now' });
        payBtn.addEventListener('click', () => handlePay(b.reference, payBtn));

        const cancelBtn = el('button', { text: 'Cancel' });
        cancelBtn.addEventListener('click', () => handleCancel(b, cancelBtn));

        actions.append(payBtn, cancelBtn);
      } else if (b.status === 'paid') {
        const cancelBtn = el('button', { class: 'secondary', text: 'Cancel Ticket' });
        cancelBtn.addEventListener('click', () => handleCancel(b, cancelBtn));
        actions.append(cancelBtn);
      }

      listEl.append(el('div', { class: 'ticket-item' }, [details, actions]));
    }
  } catch (err) {
    statusEl.textContent = `Error loading bookings: ${err.message}`;
  }
}

updateNav();
loadBookings();

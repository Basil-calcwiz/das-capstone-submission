import * as api from '../api.js';
import { renderQrCode } from '../qr.js';
import { isLoggedIn } from '../session.js';
import { mountShell } from '../shell.js';
import {
  el,
  clear,
  formatMoney,
  formatDate,
  formatCountdown,
  showToast,
  showConfirmModal,
} from '../ui.js';

const statusEl = document.querySelector('#page-status');
const listEl = document.querySelector('#booking-list');
const tabsEl = document.querySelector('#wallet-tabs');
const btnPrint = document.querySelector('#btn-print-passes');

let currentTab = 'all';
let cachedBookings = [];
let cachedWaitlist = [];
let eventCache = new Map();
let activeTimers = [];

function clearTimers() {
  for (const id of activeTimers) clearInterval(id);
  activeTimers = [];
}

async function getEventCached(eventId) {
  if (!eventId) return null;
  if (eventCache.has(eventId)) return eventCache.get(eventId);
  try {
    const ev = await api.getEvent(eventId);
    eventCache.set(eventId, ev);
    return ev;
  } catch {
    return null;
  }
}

async function handlePay(reference, btn) {
  btn.disabled = true;
  btn.textContent = 'Processing…';
  try {
    await api.pay(reference, 'tok_success');
    showToast(`Booking ${reference} paid! Your QR pass is ready.`);
    await loadWallet();
  } catch (err) {
    showToast(`Payment failed: ${err.message}`, 'error');
    btn.disabled = false;
    btn.textContent = 'Pay Now (Sandbox)';
  }
}

async function handleCancel(b, btn) {
  const modalBody = el('div', { style: 'display: flex; flex-direction: column; gap: 8px;' });

  if (b.status === 'paid') {
    const event = await getEventCached(b.eventId);
    let pct = 0;
    let daysText = 'Unknown';
    if (event?.startsAt) {
      const daysUntil = (new Date(event.startsAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000);
      daysText = `${Math.max(0, daysUntil).toFixed(1)} day(s) away`;
      if (daysUntil >= 7) pct = 100;
      else if (daysUntil >= 2) pct = 50;
    }
    const refundCents = Math.floor((b.amountCents * pct) / 100);
    modalBody.append(
      el('p', { class: 'meta', text: `Booking Ref: ${b.reference} · Event starts in ${daysText}` }),
      el('div', { class: 'pay-details-box', style: 'margin: 4px 0;' }, [
        el('div', { text: `Policy Tier: ${pct}% Refund` }),
        el('div', { class: 'price', text: `Estimated Refund: ${formatMoney(refundCents)}` }),
        el('p', { class: 'meta', style: 'margin-top: 6px;', text: 'Your seats will be atomically released once (and offered to the waitlist if applicable).' }),
      ]),
    );
  } else {
    modalBody.append(
      el('p', { class: 'meta', text: `Cancel unpaid hold ${b.reference}? Your reserved seats will be released immediately.` }),
    );
  }

  const confirmed = await showConfirmModal({
    title: b.status === 'paid' ? 'Confirm Paid Ticket Cancellation' : 'Cancel Unpaid Hold',
    bodyNode: modalBody,
    confirmText: b.status === 'paid' ? 'Confirm Cancel & Refund' : 'Release Hold',
    danger: true,
  });
  if (!confirmed) return;

  btn.disabled = true;
  btn.textContent = 'Cancelling…';
  try {
    const res = await api.cancelBooking(b.reference);
    if (res?.refundCents > 0) {
      showToast(`Cancelled! Refund of ${formatMoney(res.refundCents)} (${res.refundPercent}%) issued.`);
    } else {
      showToast(`Booking ${b.reference} cancelled and seats released.`);
    }
    await loadWallet();
  } catch (err) {
    showToast(`Cancellation failed: ${err.message}`, 'error');
    btn.disabled = false;
    btn.textContent = b.status === 'paid' ? 'Cancel & Refund' : 'Cancel Hold';
  }
}

function renderTabs() {
  const counts = {
    all: cachedBookings.length,
    active: cachedBookings.filter((b) => b.status === 'paid' || b.status === 'checked_in').length,
    pending: cachedBookings.filter((b) => b.status === 'pending').length,
    waitlist: cachedWaitlist.length,
    closed: cachedBookings.filter((b) => b.status === 'cancelled' || b.status === 'refunded').length,
  };

  const tabs = [
    { id: 'all', label: `All Bookings (${counts.all})` },
    { id: 'active', label: `🎟️ Active QR Passes (${counts.active})` },
    { id: 'pending', label: `⏱️ Pending Holds (${counts.pending})` },
    { id: 'waitlist', label: `⏳ Waitlist & Offers (${counts.waitlist})` },
    { id: 'closed', label: `Refunded / Cancelled (${counts.closed})` },
  ];

  clear(tabsEl);
  for (const t of tabs) {
    tabsEl.append(
      el('button', {
        type: 'button',
        role: 'tab',
        class: `tab-btn ${currentTab === t.id ? 'active' : ''}`,
        text: t.label,
        onclick: () => {
          currentTab = t.id;
          renderTabs();
          renderList();
        },
      }),
    );
  }
}

function renderWaitlistView() {
  clearTimers();
  clear(listEl);

  if (cachedWaitlist.length === 0) {
    statusEl.textContent = 'You are not currently on any sold-out waitlists.';
    return;
  }

  statusEl.textContent = `Showing ${cachedWaitlist.length} active waitlist entry(ies)`;
  for (const entry of cachedWaitlist) {
    const isOffered = entry.status === 'offered';
    const actions = el('div', { class: 'ticket-actions' });

    const mainCol = el('div', { class: 'ticket-pass-main' }, [
      el('div', { style: 'display: flex; align-items: center; gap: 10px; flex-wrap: wrap;' }, [
        el('span', {
          class: `badge ${isOffered ? 'badge-paid' : 'badge-pending'}`,
          text: isOffered ? 'SEAT OFFERED!' : `WAITING · #${entry.position || 1} IN LINE`,
        }),
        el('span', { class: 'meta', text: `${entry.quantity} × ${entry.tierName} (${formatMoney(entry.priceCents)})` }),
      ]),
      el('h3', { style: 'margin: 4px 0;', text: entry.eventTitle || 'Sold-out Event' }),
      el('p', { class: 'meta', text: `📍 ${entry.eventCity || 'Nigeria'} · 📅 ${formatDate(entry.eventStartsAt)}` }),
    ]);

    const stub = el('div', { class: 'ticket-pass-stub' });

    if (isOffered && entry.offerExpiresAt) {
      const countdownEl = el('div', { class: 'countdown', role: 'timer' });
      const acceptBtn = el('button', { type: 'button', class: 'primary', text: 'Accept Seat Offer' });
      const expiresAtMs = new Date(entry.offerExpiresAt).getTime();

      const tick = () => {
        const secs = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
        if (secs <= 0) {
          countdownEl.textContent = 'Offer Expired (00:00)';
          acceptBtn.disabled = true;
          clearInterval(tId);
        } else {
          countdownEl.textContent = `⏱️ ${formatCountdown(secs)}`;
        }
      };
      const tId = setInterval(tick, 1000);
      activeTimers.push(tId);
      tick();

      acceptBtn.addEventListener('click', async () => {
        if (acceptBtn.disabled) return;
        acceptBtn.disabled = true;
        acceptBtn.textContent = 'Accepting…';
        try {
          await api.acceptWaitlistOffer(entry.id);
          await api.createBooking({ tierId: entry.tierId, quantity: entry.quantity });
          showToast('Waitlist offer accepted! Proceed to pay in Pending Holds.');
          currentTab = 'pending';
          await loadWallet();
        } catch (err) {
          showToast(err.message, 'error');
          acceptBtn.disabled = false;
          acceptBtn.textContent = 'Accept Seat Offer';
        }
      });

      stub.append(countdownEl, acceptBtn);
    } else {
      stub.append(
        el('div', { style: 'font-size: 1.8rem; font-weight: 900;', text: `#${entry.position || 1}` }),
        el('p', { class: 'meta', style: 'text-align: center;', text: 'Position in FIFO queue' }),
        el('a', { href: `/event?id=${encodeURIComponent(entry.eventId)}`, class: 'icon-btn', text: 'View Event' }),
      );
    }

    mainCol.append(actions);
    listEl.append(el('article', { class: 'ticket-pass' }, [mainCol, stub]));
  }
}

async function renderList() {
  if (currentTab === 'waitlist') {
    renderWaitlistView();
    return;
  }

  clearTimers();
  clear(listEl);

  const filtered = cachedBookings.filter((b) => {
    if (currentTab === 'active') return b.status === 'paid' || b.status === 'checked_in';
    if (currentTab === 'pending') return b.status === 'pending';
    if (currentTab === 'closed') return b.status === 'cancelled' || b.status === 'refunded';
    return true;
  });

  if (filtered.length === 0) {
    statusEl.textContent = 'No bookings in this view yet.';
    return;
  }

  statusEl.textContent = `Showing ${filtered.length} booking(s)`;

  for (const b of filtered) {
    const event = await getEventCached(b.eventId);
    const tier = event?.tiers?.find((t) => t.id === b.tierId);
    const badgeClass = `badge-${b.status}`;

    const actions = el('div', { class: 'ticket-actions no-print' });

    const mainChildren = [
      el('div', { style: 'display: flex; align-items: center; gap: 10px; flex-wrap: wrap;' }, [
        el('span', { class: `badge ${badgeClass}`, text: b.status.replace('_', ' ').toUpperCase() }),
        el('span', { style: 'font-family: monospace; font-weight: 800;', text: `REF: ${b.reference}` }),
      ]),
      el('h3', { style: 'margin: 4px 0;', text: event ? event.title : `Event Booking ${b.reference}` }),
      event
        ? el('p', { class: 'meta', text: `📍 ${event.venue ? `${event.venue}, ` : ''}${event.city} · 📅 ${formatDate(event.startsAt)}` })
        : null,
      el('p', {
        class: 'meta',
        text: `🎫 ${b.quantity} × ${tier ? tier.name : 'Ticket'} · Total ${formatMoney(b.amountCents)} · Booked ${formatDate(b.createdAt)}`,
      }),
    ];

    if (b.status === 'checked_in' && b.checkedInAt) {
      mainChildren.push(el('p', { class: 'meta', text: `✅ Admitted at door: ${formatDate(b.checkedInAt)}` }));
    }

    if (b.status === 'pending' && b.holdUntil) {
      const holdEl = el('span', { class: 'countdown', role: 'timer', style: 'font-size: 0.9rem; width: fit-content;' });
      const holdUntilMs = new Date(b.holdUntil).getTime();
      const tick = () => {
        const secs = Math.max(0, Math.ceil((holdUntilMs - Date.now()) / 1000));
        holdEl.textContent = secs <= 0 ? 'Hold Expired (00:00)' : `⏱️ Pay within ${formatCountdown(secs)}`;
      };
      const tId = setInterval(tick, 1000);
      activeTimers.push(tId);
      tick();
      mainChildren.push(holdEl);

      const payBtn = el('button', { type: 'button', class: 'primary', text: 'Pay Now (Sandbox)' });
      payBtn.addEventListener('click', () => handlePay(b.reference, payBtn));
      const cancelBtn = el('button', { type: 'button', class: 'secondary', text: 'Cancel Hold' });
      cancelBtn.addEventListener('click', () => handleCancel(b, cancelBtn));
      actions.append(payBtn, cancelBtn);
    } else if (b.status === 'paid') {
      const cancelBtn = el('button', { type: 'button', class: 'danger', text: 'Cancel & Refund' });
      cancelBtn.addEventListener('click', () => handleCancel(b, cancelBtn));
      actions.append(cancelBtn);
    }

    const stub = el('div', { class: 'ticket-pass-stub' });

    if (b.status === 'paid' || b.status === 'checked_in') {
      const qrBox = el('div', { class: 'qr-container' }, [el('span', { class: 'meta', text: 'Signing QR…' })]);
      stub.append(qrBox);

      (async () => {
        try {
          let token = b.ticketToken;
          if (!token) {
            const res = await api.getTicketToken(b.reference);
            token = res.token;
          }
          renderQrCode(qrBox, token, { size: 150 });

          const copyBtn = el('button', {
            type: 'button',
            class: 'secondary no-print',
            style: 'width: 100%; font-size: 0.8rem; padding: 7px 10px;',
            text: '📋 Copy QR Token',
            onclick: () => {
              navigator.clipboard?.writeText(token);
              showToast('Signed QR token copied — paste on /checkin to test!');
            },
          });

          const shareBtn = el('button', {
            type: 'button',
            class: 'whatsapp no-print',
            style: 'width: 100%; font-size: 0.8rem; padding: 7px 10px;',
            text: '📱 Share on WhatsApp',
            onclick: async () => {
              const shareText = `🎟️ PulseTix Pass: ${event?.title || 'Event'}\n📅 ${formatDate(event?.startsAt)}\n📍 ${event?.venue || ''}, ${event?.city || ''}\n🔖 Ref: ${b.reference}\n🎫 Qty: ${b.quantity}`;
              if (navigator.share) {
                try {
                  await navigator.share({ title: 'My PulseTix Pass', text: shareText });
                  return;
                } catch {}
              }
              window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, '_blank', 'noopener,noreferrer');
            },
          });

          stub.append(
            el('span', { class: 'meta', style: 'font-size: 0.76rem; text-align: center;', text: b.status === 'checked_in' ? 'Already Scanned at Door' : 'HMAC-SHA256 Signed Pass' }),
            copyBtn,
            shareBtn,
          );
        } catch {
          clear(qrBox);
          qrBox.append(el('span', { class: 'meta', text: 'QR unavailable' }));
        }
      })();
    } else {
      stub.append(
        el('span', { class: `badge ${badgeClass}`, text: b.status.toUpperCase() }),
        el('p', { class: 'meta', style: 'text-align: center; font-size: 0.8rem;', text: b.status === 'pending' ? 'Complete payment to unlock signed QR pass' : 'No active entry pass' }),
      );
    }

    mainChildren.push(actions);
    listEl.append(
      el('article', { class: 'ticket-pass' }, [
        el('div', { class: 'ticket-pass-main' }, mainChildren),
        stub,
      ]),
    );
  }
}

async function loadWallet() {
  if (!isLoggedIn()) {
    clear(tabsEl);
    clear(listEl);
    statusEl.textContent = '';
    listEl.append(
      el('div', { class: 'form-card', style: 'max-width: 480px; margin: 20px auto; text-align: center;' }, [
        el('h2', { text: 'Sign in to view your wallet' }),
        el('p', { class: 'meta', text: 'Your bookings, signed QR passes, and waitlist offers are private to your account.' }),
        el('p', { style: 'margin-top: 16px;' }, [
          el('a', { href: '/login', class: 'icon-btn', style: 'background: var(--brand); color: #fff; border-color: transparent;', text: 'Log In / Switch Demo Account' }),
        ]),
      ]),
    );
    return;
  }

  statusEl.textContent = 'Loading your wallet…';
  try {
    const [bRes, wRes] = await Promise.all([
      api.listMyBookings(),
      api.listMyWaitlist().catch(() => ({ waitlist: [] })),
    ]);
    cachedBookings = bRes.bookings || [];
    cachedWaitlist = wRes?.waitlist || [];
    renderTabs();
    await renderList();
  } catch (err) {
    statusEl.textContent = `Error loading wallet: ${err.message}`;
  }
}

if (btnPrint) {
  btnPrint.addEventListener('click', () => window.print());
}

await mountShell('/tickets');
await loadWallet();

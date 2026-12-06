import * as api from '../api.js';
import { isLoggedIn } from '../session.js';
import { mountShell } from '../shell.js';
import {
  el,
  clear,
  formatMoney,
  formatDate,
  formatCountdown,
  showToast,
  eventPosterSvg,
  detectCategory,
} from '../ui.js';

const page = document.querySelector('#page');
const eventId = new URLSearchParams(location.search).get('id');
let activeTimers = [];

function clearTimers() {
  for (const id of activeTimers) clearInterval(id);
  activeTimers = [];
}

function showError(message) {
  clearTimers();
  clear(page);
  page.append(
    el('div', { class: 'form-card' }, [
      el('p', { role: 'alert', class: 'error', text: message }),
      el('p', {}, [el('a', { href: '/', class: 'icon-btn', text: '← Back to all events' })]),
    ]),
  );
}

async function showEvent(notice) {
  clearTimers();
  clear(page);
  page.append(el('p', { role: 'status', class: 'status', text: 'Loading event…' }));

  let event;
  try {
    event = await api.getEvent(eventId);
  } catch (error) {
    showError(
      error.code === 'NOT_FOUND'
        ? 'We could not find that event.'
        : `Could not load the event: ${error.message}`,
    );
    return;
  }

  document.title = `${event.title} | PulseTix — Event Ticketing`;
  const category = detectCategory(event);
  clear(page);

  const hero = el('section', { class: 'event-hero' }, [
    el('div', { class: 'event-hero-banner' }, [
      eventPosterSvg(event),
      el('span', { class: 'poster-badge', text: category.label }),
    ]),
    el('div', { class: 'event-hero-content' }, [
      el('h1', { text: event.title }),
      el('p', { class: 'meta', text: `📍 ${event.venue ? `${event.venue}, ` : ''}${event.city}` }),
      el('p', { class: 'meta', text: `📅 ${formatDate(event.startsAt)}` }),
      el('div', { class: 'policy-banner' }, [
        el('span', { text: '♻️ Refund Policy: 100% if ≥ 7 days before start' }),
        el('span', { text: '· 50% if 2–6 days before' }),
        el('span', { text: '· 0% under 48 hours' }),
        el('span', { text: '· ⏱️ 10-minute seat hold at checkout' }),
      ]),
    ]),
  ]);

  page.append(
    el('p', { style: 'margin-bottom: 14px;' }, [el('a', { href: '/', text: '← Back to all events' })]),
    hero,
    notice ? el('p', { role: 'alert', class: 'error', id: 'notice', text: notice }) : null,
    el('h2', { text: 'Select Ticket Tier' }),
    el('ul', { class: 'tier-list' }, event.tiers.map((tier) => tierRow(event, tier))),
    el('section', { id: 'checkout', 'aria-live': 'polite' }),
  );
}

function waitlistSection(event, tier, message) {
  const container = el('div', { style: 'display: flex; flex-direction: column; gap: 8px; align-items: flex-end;' });

  async function checkWaitlist() {
    if (!isLoggedIn()) {
      clear(container);
      container.append(
        el('button', {
          type: 'button',
          class: 'secondary',
          text: 'Log in to Join Waitlist',
          onclick: () => {
            location.href = '/login';
          },
        }),
      );
      return;
    }

    try {
      const entry = await api.getWaitlistStatus(tier.id);
      clear(container);

      if (!entry || entry.status === 'expired') {
        const joinBtn = el('button', { type: 'button', class: 'primary', text: 'Join Waitlist' });
        joinBtn.addEventListener('click', async () => {
          joinBtn.disabled = true;
          joinBtn.textContent = 'Joining…';
          try {
            await api.joinWaitlist({ tierId: tier.id, quantity: 1 });
            showToast('Joined the FIFO waitlist! You will be first in line if a seat frees up.');
            await checkWaitlist();
          } catch (err) {
            message.textContent = err.message;
            joinBtn.disabled = false;
            joinBtn.textContent = 'Join Waitlist';
          }
        });
        container.append(joinBtn);
      } else if (entry.status === 'offered') {
        const countdownEl = el('span', { class: 'countdown', role: 'timer' });
        const acceptBtn = el('button', { type: 'button', class: 'primary', text: 'Accept Offer Now' });

        const expiresAt = new Date(entry.offerExpiresAt).getTime();
        function updateTimer() {
          const remainingSecs = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
          if (remainingSecs <= 0) {
            countdownEl.textContent = 'Offer expired (00:00)';
            acceptBtn.disabled = true;
            clearInterval(timerId);
          } else {
            countdownEl.textContent = `⏱️ ${formatCountdown(remainingSecs)}`;
          }
        }
        const timerId = setInterval(updateTimer, 1000);
        activeTimers.push(timerId);
        updateTimer();

        acceptBtn.addEventListener('click', async () => {
          if (acceptBtn.disabled) return;
          clearInterval(timerId);
          acceptBtn.disabled = true;
          acceptBtn.textContent = 'Accepting…';
          try {
            await api.acceptWaitlistOffer(entry.id);
            showToast('Waitlist offer accepted! Completing booking…');
            const booking = await api.createBooking({ tierId: tier.id, quantity: entry.quantity });
            showCheckout(event, tier, booking);
          } catch (err) {
            message.textContent = `Could not accept offer: ${err.message}`;
            acceptBtn.disabled = false;
            acceptBtn.textContent = 'Accept Offer Now';
          }
        });

        container.append(
          el('span', { class: 'badge badge-paid', text: 'Seat Offered to You!' }),
          countdownEl,
          acceptBtn,
        );
      } else if (entry.status === 'waiting') {
        const posLabel = entry.position ? `#${entry.position} in queue` : 'In queue';
        container.append(
          el('span', { class: 'badge badge-pending', text: `On Waitlist · ${posLabel}` }),
        );
      }
    } catch {
      clear(container);
      container.append(
        el('button', {
          type: 'button',
          class: 'secondary',
          text: 'Join Waitlist',
          onclick: async () => {
            try {
              await api.joinWaitlist({ tierId: tier.id, quantity: 1 });
              showToast('Joined waitlist!');
              await checkWaitlist();
            } catch (err) {
              message.textContent = err.message;
            }
          },
        }),
      );
    }
  }

  checkWaitlist();
  return container;
}

function tierRow(event, tier) {
  const soldOut = tier.seatsLeft === 0;
  const max = Math.min(10, tier.seatsLeft);
  const inputId = `qty-${tier.id}`;
  const message = el('p', { role: 'alert', class: 'error', text: '' });

  const pctSold = tier.capacity > 0 ? Math.min(100, Math.round((tier.sold / tier.capacity) * 100)) : 100;

  const info = el('div', { style: 'min-width: 220px; flex: 1;' }, [
    el('h3', { text: tier.name }),
    el('p', { class: 'price', text: tier.priceCents === 0 ? 'FREE' : formatMoney(tier.priceCents) }),
    soldOut
      ? el('span', { class: 'badge badge-soldout', text: 'Sold Out' })
      : el('p', { class: 'meta', text: `${tier.seatsLeft} of ${tier.capacity} seats left (${pctSold}% booked)` }),
    el('div', { class: 'scarcity-bar', style: 'max-width: 240px;' }, [
      el('div', { class: `scarcity-fill ${soldOut || tier.seatsLeft <= 5 ? 'hot' : ''}`, style: `width: ${pctSold}%` }),
    ]),
    message,
  ]);

  if (soldOut) {
    return el('li', { class: 'tier' }, [info, waitlistSection(event, tier, message)]);
  }

  const input = el('input', { id: inputId, name: 'quantity', type: 'number', min: 1, max, value: 1 });
  const minusBtn = el('button', {
    type: 'button',
    'aria-label': 'Decrease quantity',
    text: '−',
    onclick: () => {
      const next = Math.max(1, Number(input.value) - 1);
      input.value = String(next);
    },
  });
  const plusBtn = el('button', {
    type: 'button',
    'aria-label': 'Increase quantity',
    text: '+',
    onclick: () => {
      const next = Math.min(max, Number(input.value) + 1);
      input.value = String(next);
    },
  });

  const button = el('button', { type: 'submit', class: 'primary', text: 'Reserve Seats' });

  const form = el('form', { style: 'display: flex; align-items: center; gap: 10px; flex-wrap: wrap;' }, [
    el('div', { class: 'stepper' }, [minusBtn, input, plusBtn]),
    button,
  ]);

  form.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();
    if (!isLoggedIn()) {
      showToast('Please log in first to reserve tickets.', 'warn');
      location.href = '/login';
      return;
    }

    const quantity = Number(input.value);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > max) {
      message.textContent = `Choose between 1 and ${max} tickets.`;
      return;
    }
    message.textContent = '';
    button.disabled = true;
    button.textContent = 'Reserving…';
    try {
      const booking = await api.createBooking({ tierId: tier.id, quantity });
      showToast(`Reserved ${quantity} seat(s)! Complete payment within 10 minutes.`);
      showCheckout(event, tier, booking);
    } catch (error) {
      if (error.code === 'SOLD_OUT') {
        showEvent(`${error.message}. Availability has been refreshed.`);
      } else {
        message.textContent = error.message;
        button.disabled = false;
        button.textContent = 'Reserve Seats';
      }
    }
  });

  return el('li', { class: 'tier' }, [info, form]);
}

function showCheckout(event, tier, booking) {
  const checkout = document.querySelector('#checkout');
  clear(checkout);

  const timer = el('div', { class: 'countdown', role: 'timer', text: '' });
  const errorBox = el('p', { role: 'alert', class: 'error', text: '' });
  const detailsBox = el('div', { class: 'pay-details-box' });

  const METHODS = [
    { token: 'tok_bank_transfer', title: '🏦 Bank Transfer', sub: 'Wema / ALAT Instant' },
    { token: 'tok_verve_success', title: '💳 Verve Card', sub: 'Local Nigerian Debit' },
    { token: 'tok_success', title: '💳 Mastercard / Visa', sub: 'Instant Card Token' },
    { token: 'tok_ussd_success', title: '📱 USSD Dial', sub: '*737# / *894# / *901#' },
    { token: 'tok_declined', title: '❌ Test Decline', sub: 'Simulate Failed Card' },
  ];

  let selectedToken = METHODS[0].token;
  const payButton = el('button', { type: 'button', class: 'primary', style: 'width: 100%; padding: 13px;' });

  function renderMethodDetails() {
    clear(detailsBox);
    const amountNaira = Math.round(booking.amountCents / 100);
    if (selectedToken === 'tok_bank_transfer') {
      const acctNum = `990${booking.reference.charCodeAt(0)}28472`;
      detailsBox.append(
        el('strong', { text: 'Simulated Dynamic Transfer Account (Sandbox)' }),
        el('p', { class: 'meta', text: 'Bank: Wema Bank / ALAT · Beneficiary: PulseTix NG Sandbox' }),
        el('div', { style: 'display: flex; align-items: center; gap: 10px; margin-top: 8px;' }, [
          el('code', { style: 'font-size: 1.05rem; font-weight: 800;', text: acctNum }),
          el('button', {
            type: 'button',
            class: 'icon-btn',
            text: '📋 Copy Account',
            onclick: () => {
              navigator.clipboard?.writeText(acctNum);
              showToast('Sandbox account number copied!');
            },
          }),
        ]),
      );
      payButton.textContent = `I Have Transferred ${formatMoney(booking.amountCents)}`;
    } else if (selectedToken === 'tok_ussd_success') {
      const ussd = `*737*2*${amountNaira}*${booking.reference}#`;
      detailsBox.append(
        el('strong', { text: 'Simulated Nigerian USSD Code (Sandbox)' }),
        el('div', { style: 'display: flex; align-items: center; gap: 10px; margin-top: 8px;' }, [
          el('code', { style: 'font-size: 1rem; font-weight: 800;', text: ussd }),
          el('button', {
            type: 'button',
            class: 'icon-btn',
            text: '📋 Copy USSD',
            onclick: () => {
              navigator.clipboard?.writeText(ussd);
              showToast('Sandbox USSD string copied!');
            },
          }),
        ]),
      );
      payButton.textContent = `Confirm USSD Payment (${formatMoney(booking.amountCents)})`;
    } else if (selectedToken === 'tok_verve_success') {
      detailsBox.append(
        el('strong', { text: 'Verve SafeToken Simulation (Sandbox)' }),
        el('p', { class: 'meta', text: 'Uses opaque token tok_verve_success. No raw card or CVV data is ever collected or sent.' }),
      );
      payButton.textContent = `Pay ${formatMoney(booking.amountCents)} with Verve`;
    } else if (selectedToken === 'tok_declined') {
      detailsBox.append(
        el('strong', { text: 'Declined Card Test (Sandbox)' }),
        el('p', { class: 'meta', text: 'Sends tok_declined so you can verify your booking stays pending and retry works cleanly.' }),
      );
      payButton.textContent = `Test Declined Payment`;
    } else {
      detailsBox.append(
        el('strong', { text: 'Card Token Simulation (Sandbox)' }),
        el('p', { class: 'meta', text: 'Uses opaque token tok_success. Zero real card numbers or CVVs are requested or transmitted.' }),
      );
      payButton.textContent = `Pay ${formatMoney(booking.amountCents)} Now`;
    }
  }

  const methodGrid = el('div', { class: 'pay-methods' });
  function renderMethodCards() {
    clear(methodGrid);
    for (const m of METHODS) {
      methodGrid.append(
        el(
          'button',
          {
            type: 'button',
            class: `pay-method-card ${selectedToken === m.token ? 'active' : ''}`,
            onclick: () => {
              selectedToken = m.token;
              renderMethodCards();
              renderMethodDetails();
            },
          },
          [
            el('strong', { text: m.title }),
            el('span', { class: 'meta', style: 'font-size: 0.78rem;', text: m.sub }),
          ],
        ),
      );
    }
  }

  renderMethodCards();
  renderMethodDetails();

  const holdUntil = new Date(booking.holdUntil || Date.now() + 10 * 60 * 1000).getTime();
  let expired = false;
  function tick() {
    const seconds = Math.ceil((holdUntil - Date.now()) / 1000);
    if (seconds <= 0) {
      expired = true;
      clearInterval(holdTimer);
      timer.textContent = '⏱️ Hold Expired (00:00)';
      payButton.disabled = true;
      errorBox.textContent = 'Your 10-minute seat hold ended. Released seats can now be booked again.';
      return;
    }
    timer.textContent = `⏱️ Seats held for ${formatCountdown(seconds)}`;
  }
  const holdTimer = setInterval(tick, 1000);
  activeTimers.push(holdTimer);
  tick();

  payButton.addEventListener('click', async () => {
    if (expired) return;
    errorBox.textContent = '';
    payButton.disabled = true;
    payButton.textContent = 'Processing Sandbox Settlement…';
    try {
      const paid = await api.pay(booking.reference, selectedToken);
      clearInterval(holdTimer);
      showToast('Payment confirmed! Your QR pass is ready.');
      showConfirmation(event, tier, paid);
    } catch (error) {
      errorBox.textContent =
        error.code === 'PAYMENT_DECLINED'
          ? 'Payment was declined by the sandbox issuer. Your hold is still active — try another method.'
          : `Payment failed: ${error.message}`;
      payButton.disabled = false;
      renderMethodDetails();
    }
  });

  checkout.append(
    el('span', { class: 'sandbox-tag', text: '🛡️ Simulated / Sandbox Checkout — No Real Money Moves' }),
    el('div', { style: 'display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;' }, [
      el('h2', { style: 'margin: 0;', text: 'Complete Checkout' }),
      timer,
    ]),
    el('p', { class: 'meta', style: 'margin-top: 8px;', text: `${booking.quantity} × ${tier.name} · ${event.title} · Ref: ${booking.reference}` }),
    el('p', { class: 'price', text: `Total Due: ${formatMoney(booking.amountCents)}` }),
    methodGrid,
    detailsBox,
    payButton,
    errorBox,
  );
  checkout.scrollIntoView({ behavior: 'smooth' });
}

function showConfirmation(event, tier, booking) {
  clearTimers();
  clear(page);
  page.append(
    el('div', { class: 'form-card', style: 'max-width: 560px; margin: 24px auto; text-align: center;' }, [
      el('div', { style: 'font-size: 3rem;', text: '✅' }),
      el('h1', { style: 'margin: 8px 0;', text: 'Booking Confirmed!' }),
      el('p', { class: 'meta', text: `${booking.quantity} × ${tier.name} for ${event.title}` }),
      el('p', { class: 'price', text: `Paid ${formatMoney(booking.amountCents)}` }),
      el('p', { style: 'font-family: monospace; font-weight: 800;', text: `Reference: ${booking.reference}` }),
      el('div', { style: 'display: flex; gap: 10px; justify-content: center; margin-top: 20px; flex-wrap: wrap;' }, [
        el('a', { href: '/tickets', class: 'icon-btn', style: 'background: var(--brand); color: #fff; border-color: transparent;', text: '🎟️ View My QR Pass' }),
        el('a', { href: '/', class: 'icon-btn', text: 'Browse More Events' }),
      ]),
    ]),
  );
}

await mountShell('/event');
if (!eventId) {
  showError('No event was selected.');
} else {
  showEvent();
}

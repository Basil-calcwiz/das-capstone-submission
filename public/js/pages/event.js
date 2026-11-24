import * as api from '../api.js';
import { isLoggedIn } from '../session.js';
import { el, clear, formatMoney, formatDate, formatCountdown } from '../ui.js';

const page = document.querySelector('#page');
const eventId = new URLSearchParams(location.search).get('id');
let countdownTimer = null;

function showError(message) {
  clear(page);
  page.append(
    el('p', { role: 'alert', class: 'error', text: message }),
    el('p', {}, [el('a', { href: '/', text: 'Back to all events' })]),
  );
}

async function showEvent(notice) {
  clearInterval(countdownTimer);
  clear(page);
  page.append(el('p', { role: 'status', class: 'status', text: 'Loading…' }));
  let event;
  try {
    event = await api.getEvent(eventId);
  } catch (error) {
    showError(error.code === 'NOT_FOUND' ? 'We could not find that event.' : `Could not load the event: ${error.message}`);
    return;
  }
  document.title = `${event.title} | Event Ticketing`;
  clear(page);
  page.append(
    el('h1', { text: event.title }),
    el('p', { class: 'meta', text: `${event.city} · ${event.venue}` }),
    el('p', { class: 'meta', text: formatDate(event.startsAt) }),
    el('p', { role: 'alert', class: 'error', id: 'notice', text: notice ?? '' }),
    el('h2', { text: 'Tickets' }),
    el('ul', { class: 'tier-list' }, event.tiers.map((tier) => tierRow(event, tier))),
    el('section', { id: 'checkout', 'aria-live': 'polite' }),
  );
}

function waitlistSection(event, tier, message) {
  const container = el('div', { class: 'waitlist-box', style: 'display: flex; flex-direction: column; gap: 6px;' });

  async function checkWaitlist() {
    if (!isLoggedIn()) {
      const joinBtn = el('button', { class: 'secondary', text: 'Join waitlist' });
      joinBtn.addEventListener('click', (e) => {
        e.preventDefault();
        location.href = '/login';
      });
      clear(container);
      container.append(joinBtn);
      return;
    }

    try {
      const entry = await api.getWaitlistStatus(tier.id);
      clear(container);

      if (!entry || entry.status === 'expired') {
        const joinBtn = el('button', { class: 'secondary', text: 'Join waitlist' });
        joinBtn.addEventListener('click', async (e) => {
          e.preventDefault();
          joinBtn.disabled = true;
          joinBtn.textContent = 'Joining…';
          try {
            await api.joinWaitlist({ tierId: tier.id, quantity: 1 });
            message.textContent = 'You have joined the waitlist! If a seat frees up, it will be offered to you.';
            await checkWaitlist();
          } catch (err) {
            message.textContent = err.message;
            joinBtn.disabled = false;
            joinBtn.textContent = 'Join waitlist';
          }
        });
        container.append(joinBtn);
      } else if (entry.status === 'offered') {
        const countdownEl = el('span', { class: 'countdown', role: 'timer' });
        const acceptBtn = el('button', { class: 'primary', text: 'Accept offer' });

        const expiresAt = new Date(entry.offerExpiresAt).getTime();
        function updateTimer() {
          const remainingSecs = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
          if (remainingSecs <= 0) {
            countdownEl.textContent = 'Offer expired';
            acceptBtn.disabled = true;
          } else {
            countdownEl.textContent = `Offer held for ${formatCountdown(remainingSecs)}`;
          }
        }
        updateTimer();
        const timerId = setInterval(updateTimer, 1000);

        acceptBtn.addEventListener('click', async (e) => {
          e.preventDefault();
          clearInterval(timerId);
          acceptBtn.disabled = true;
          acceptBtn.textContent = 'Accepting…';
          try {
            await api.acceptWaitlistOffer(entry.id);
            const booking = await api.createBooking({ tierId: tier.id, quantity: entry.quantity });
            showCheckout(event, tier, booking);
          } catch (err) {
            message.textContent = `Could not accept offer: ${err.message}`;
            acceptBtn.disabled = false;
            acceptBtn.textContent = 'Accept offer';
          }
        });

        const offerBox = el('div', { class: 'offer-box', style: 'display: flex; gap: 8px; align-items: center;' }, [
          el('span', { class: 'badge badge-paid', text: 'Seat Offered!' }),
          countdownEl,
          acceptBtn,
        ]);
        container.append(offerBox);
      } else if (entry.status === 'waiting') {
        container.append(
          el('span', { class: 'badge', text: 'On waitlist (Waiting for freed seat)' }),
        );
      }
    } catch {
      const joinBtn = el('button', { class: 'secondary', text: 'Join waitlist' });
      joinBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        try {
          await api.joinWaitlist({ tierId: tier.id, quantity: 1 });
          message.textContent = 'You have joined the waitlist!';
          joinBtn.disabled = true;
        } catch (err) {
          message.textContent = err.message;
        }
      });
      clear(container);
      container.append(joinBtn);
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

  const input = el('input', { id: inputId, name: 'quantity', type: 'number', min: 1, max, value: 1, disabled: soldOut });
  const button = el('button', { type: 'submit', class: 'primary', disabled: soldOut, text: 'Book' });

  const form = el('form', { class: 'tier-form' }, [
    el('label', { for: inputId, text: 'Quantity' }),
    input,
    button,
  ]);

  form.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();
    const quantity = Number(input.value);
    // Never trust the picker's max: people can type past it.
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > max) {
      message.textContent = `Choose between 1 and ${max} tickets.`;
      return;
    }
    message.textContent = '';
    button.disabled = true;
    try {
      const booking = await api.createBooking({ tierId: tier.id, quantity });
      showCheckout(event, tier, booking);
    } catch (error) {
      if (error.code === 'SOLD_OUT') {
        // The page was out of date. Reload so it shows the real numbers.
        showEvent(`${error.message}. The page has been refreshed.`);
      } else {
        message.textContent = error.message;
        button.disabled = false;
      }
    }
  });

  return el('li', { class: 'tier' }, [
    el('div', { class: 'tier-info' }, [
      el('h3', { text: tier.name }),
      el('p', { class: 'price', text: formatMoney(tier.priceCents) }),
      soldOut
        ? el('p', { class: 'badge badge-soldout', text: 'Sold out' })
        : el('p', { class: 'meta', text: `${tier.seatsLeft} seats left` }),
    ]),
    soldOut ? waitlistSection(event, tier, message) : form,
    message,
  ]);
}

function showCheckout(event, tier, booking) {
  const checkout = document.querySelector('#checkout');
  clear(checkout);

  const timer = el('p', { class: 'countdown', role: 'timer', text: '' });
  const errorBox = el('p', { role: 'alert', class: 'error', text: '' });
  const hintBox = el('div', {
    class: 'meta',
    style: 'margin: 8px 0; padding: 10px; background: #eef3f4; border-radius: 8px; font-size: 13px;',
    text: 'Pay securely using any Nigerian or international payment channel.',
  });

  const select = el('select', { id: 'card', name: 'card', style: 'width: 100%; max-width: 380px;' }, [
    el('option', { value: 'tok_success', text: '💳 Card (Mastercard / Visa) — Works' }),
    el('option', { value: 'tok_verve_success', text: '💳 Verve Card (Local Nigerian Debit) — Works' }),
    el('option', { value: 'tok_bank_transfer', text: '🏦 Dynamic Bank Transfer (Wema / Access / GTBank)' }),
    el('option', { value: 'tok_ussd_success', text: '📱 USSD (*737# / *894# / *901#)' }),
    el('option', { value: 'tok_declined', text: '❌ Test Card (Simulated Decline)' }),
    el('option', { value: 'tok_verve_declined', text: '❌ Verve Card (Declined by Issuer)' }),
  ]);

  function updateHint() {
    const val = select.value;
    if (val === 'tok_bank_transfer') {
      hintBox.innerHTML = `<strong>Simulated Nigerian Bank Transfer:</strong><br>Bank: <em>Wema Bank / ALAT</em><br>Account: <strong>990${booking.reference.charCodeAt(0)}28472</strong><br>Beneficiary: <em>Event Ticketing NG</em><br><small>Click below to simulate transfer confirmation.</small>`;
      payButton.textContent = `I have sent ${formatMoney(booking.amountCents)}`;
    } else if (val === 'tok_ussd_success') {
      hintBox.innerHTML = `<strong>Simulated Nigerian USSD:</strong><br>Dial: <code>*737*2*${Math.round(booking.amountCents / 100)}*${booking.reference}#</code> on your phone.<br><small>Click below to simulate mobile PIN confirmation.</small>`;
      payButton.textContent = `Confirm USSD Payment (${formatMoney(booking.amountCents)})`;
    } else if (val === 'tok_verve_success') {
      hintBox.textContent = 'Verve 3DSecure SafeToken: Instant local Nigerian debit settlement.';
      payButton.textContent = `Pay ${formatMoney(booking.amountCents)} with Verve`;
    } else {
      hintBox.textContent = 'Test simulation: No real money will be charged.';
      payButton.textContent = `Pay ${formatMoney(booking.amountCents)}`;
    }
  }

  select.addEventListener('change', updateHint);
  const payButton = el('button', { type: 'submit', class: 'primary', text: `Pay ${formatMoney(booking.amountCents)}` });

  const form = el('form', { class: 'pay-form', style: 'display: flex; flex-direction: column; gap: 8px; align-items: flex-start;' }, [
    el('label', { for: 'card', text: 'Choose Payment Method (Nigerian & International channels)' }),
    select,
    hintBox,
    payButton,
  ]);

  // Count down to a fixed time, so a sleeping tab still shows the right number.
  const holdUntil = new Date(booking.holdUntil).getTime();
  let expired = false;
  function tick() {
    const seconds = Math.ceil((holdUntil - Date.now()) / 1000);
    if (seconds <= 0) {
      expired = true;
      clearInterval(countdownTimer);
      timer.textContent = 'Your hold has ended.';
      payButton.disabled = true;
      errorBox.textContent = 'The seats are no longer held. Please start again.';
      checkout.append(el('p', {}, [el('a', { href: `/event?id=${encodeURIComponent(event.id)}`, text: 'Start again' })]));
      return;
    }
    timer.textContent = `Seats held for ${formatCountdown(seconds)}`;
  }
  tick();
  countdownTimer = setInterval(tick, 1000);

  form.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();
    if (expired) return;
    errorBox.textContent = '';
    payButton.disabled = true;
    try {
      const paid = await api.pay(booking.reference, select.value);
      clearInterval(countdownTimer);
      showConfirmation(event, tier, paid);
    } catch (error) {
      errorBox.textContent =
        error.code === 'PAYMENT_DECLINED' ? 'Your card was declined. You can try again.' : `Payment failed: ${error.message}`;
      payButton.disabled = false; // the booking stays pending, so the user can retry
    }
  });

  checkout.append(
    el('h2', { text: 'Checkout' }),
    el('p', { text: `${booking.quantity} × ${tier.name} for ${event.title}` }),
    el('p', { class: 'price', text: `Total ${formatMoney(booking.amountCents)}` }),
    el('p', { class: 'meta', text: `Booking reference ${booking.reference}` }),
    timer,
    form,
    errorBox,
  );
  checkout.scrollIntoView({ behavior: 'smooth' });
}

function showConfirmation(event, tier, booking) {
  clear(page);
  page.append(
    el('h1', { text: 'You are booked' }),
    el('p', { text: `${booking.quantity} × ${tier.name} for ${event.title}` }),
    el('p', { class: 'price', text: `Paid ${formatMoney(booking.amountCents)}` }),
    el('p', { text: `Reference: ${booking.reference}` }),
    el('p', {}, [el('a', { href: '/', text: 'Back to all events' })]),
  );
}

if (!eventId) {
  showError('No event was chosen.');
} else {
  showEvent();
}

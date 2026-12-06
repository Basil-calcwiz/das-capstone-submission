import * as api from '../api.js';
import { mountShell } from '../shell.js';
import { el, clear, formatMoney, formatDate, detectCategory, eventPosterSvg } from '../ui.js';

const form = document.querySelector('#filters');
const list = document.querySelector('#events');
const status = document.querySelector('#status');
const citySelect = document.querySelector('#city');
const chipBar = document.querySelector('#city-chips');

let onlyAvailable = false;

function readFilters() {
  const data = new FormData(form);
  const maxNaira = data.get('maxPrice');
  return {
    q: data.get('q'),
    city: data.get('city'),
    sort: data.get('sort'),
    onlyAvailable,
    maxPriceCents: maxNaira === '' ? undefined : Math.round(Number(maxNaira) * 100),
  };
}

function card(event) {
  const category = detectCategory(event);
  const minPrice = event.minPriceCents ?? (event.tiers?.length ? Math.min(...event.tiers.map((t) => t.priceCents)) : 0);
  const left = event.seatsLeft ?? (event.tiers || []).reduce((sum, t) => sum + t.seatsLeft, 0);
  const soldOut = left === 0;
  const hot = !soldOut && left <= 15;

  const poster = el('div', { class: 'poster-wrap' }, [
    eventPosterSvg(event),
    el('span', { class: 'poster-badge', text: category.label }),
    el('span', { class: 'poster-price', text: minPrice === 0 ? 'FREE' : `From ${formatMoney(minPrice)}` }),
  ]);

  const scarcityText = soldOut
    ? 'Sold out — Waitlist open'
    : hot
    ? `🔥 Selling fast — only ${left} seat(s) left!`
    : `${left} seats available`;

  const fillPct = soldOut ? 100 : hot ? 88 : 42;
  const bar = el('div', { class: 'scarcity-bar' }, [
    el('div', { class: `scarcity-fill ${soldOut || hot ? 'hot' : ''}`, style: `width: ${fillPct}%` }),
  ]);

  const body = el('div', { class: 'event-card-body' }, [
    el('h2', {}, [el('a', { href: `/event?id=${encodeURIComponent(event.id)}`, text: event.title })]),
    el('p', { class: 'meta', text: `📍 ${event.venue ? `${event.venue}, ` : ''}${event.city}` }),
    el('p', { class: 'meta', text: `📅 ${formatDate(event.startsAt)}` }),
    el('div', { style: 'margin-top: auto; padding-top: 8px;' }, [
      el('div', { class: `scarcity-label ${soldOut || hot ? 'hot' : ''}`, text: scarcityText }),
      bar,
    ]),
    el('div', { style: 'display: flex; justify-content: space-between; align-items: center; margin-top: 10px;' }, [
      soldOut
        ? el('span', { class: 'badge badge-soldout', text: 'Waitlist Open' })
        : el('span', { class: 'badge badge-paid', text: 'Instant QR' }),
      el('a', {
        href: `/event?id=${encodeURIComponent(event.id)}`,
        class: 'icon-btn',
        text: soldOut ? 'Join Waitlist →' : 'Get Tickets →',
      }),
    ]),
  ]);

  return el('li', { class: 'card event-card' }, [poster, body]);
}

async function load() {
  status.textContent = 'Loading events…';
  clear(list);
  try {
    const { events } = await api.listEvents(readFilters());
    if (events.length === 0) {
      status.textContent = 'No events match your filters. Try another city or price range.';
      return;
    }
    status.textContent = `Showing ${events.length} published event(s)`;
    list.append(...events.map(card));
  } catch (error) {
    status.textContent = `Could not load events: ${error.message}`;
  }
}

function renderChips(cities) {
  clear(chipBar);
  const currentCity = citySelect.value;

  const makeCityChip = (label, value) =>
    el('button', {
      type: 'button',
      class: `chip ${currentCity === value ? 'active' : ''}`,
      text: label,
      onclick: () => {
        citySelect.value = value;
        renderChips(cities);
        load();
      },
    });

  chipBar.append(makeCityChip('All Cities', ''));
  for (const city of cities) {
    chipBar.append(makeCityChip(`📍 ${city}`, city));
  }

  chipBar.append(
    el('button', {
      type: 'button',
      class: `chip ${onlyAvailable ? 'active' : ''}`,
      text: '✅ Seats Available',
      onclick: () => {
        onlyAvailable = !onlyAvailable;
        renderChips(cities);
        load();
      },
    }),
  );

  chipBar.append(
    el('button', {
      type: 'button',
      class: 'chip',
      text: '🎁 Free Events',
      onclick: () => {
        document.querySelector('#maxPrice').value = '0';
        load();
      },
    }),
  );
}

async function fillCities() {
  try {
    const { events } = await api.listEvents();
    const cities = [...new Set(events.map((e) => e.city))].sort();
    citySelect.append(...cities.map((city) => el('option', { value: city, text: city })));
    renderChips(cities);
  } catch {
    renderChips([]);
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  load();
});
for (const id of ['city', 'sort']) {
  document.querySelector(`#${id}`).addEventListener('change', load);
}

await mountShell('/');
await fillCities();
load();

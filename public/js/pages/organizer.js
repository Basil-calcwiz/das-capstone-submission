import * as api from '../api.js';
import { isLoggedIn, getUser, clearSession } from '../session.js';
import { el, clear, formatMoney } from '../ui.js';

const authCheck = document.querySelector('#auth-check');
const dashboard = document.querySelector('#dashboard-content');
const formCreateEvent = document.querySelector('#form-create-event');
const createEventError = document.querySelector('#create-event-error');

const tierSection = document.querySelector('#tier-section');
const activeEventTitle = document.querySelector('#active-event-title');
const activeEventMeta = document.querySelector('#active-event-meta');
const formAddTier = document.querySelector('#form-add-tier');
const tierError = document.querySelector('#tier-error');
const tiersList = document.querySelector('#active-tiers-list');
const btnPublish = document.querySelector('#btn-publish');
const btnUnpublish = document.querySelector('#btn-unpublish');
const publishStatus = document.querySelector('#publish-status');
const navLogin = document.querySelector('#nav-login');

let currentEvent = null;

function checkAuth() {
  if (!isLoggedIn()) {
    authCheck.innerHTML = 'You must be logged in as an <strong>organizer</strong>. <a href="/login">Log in here</a>.';
    return false;
  }
  const user = getUser();
  if (user?.role !== 'organizer' && user?.role !== 'staff') {
    authCheck.innerHTML = `You are logged in as <strong>${user?.role || 'attendee'}</strong>. Only organizers can access this dashboard. <a href="/login">Switch account</a>.`;
    return false;
  }

  navLogin.textContent = `Sign Out (${user.name || user.email})`;
  navLogin.href = '#';
  navLogin.addEventListener('click', (e) => {
    e.preventDefault();
    clearSession();
    location.href = '/login';
  });

  authCheck.textContent = '';
  dashboard.style.display = 'block';
  return true;
}

function renderTiers() {
  clear(tiersList);
  const tiers = currentEvent.tiers || [];
  if (tiers.length === 0) {
    tiersList.append(el('p', { class: 'meta', text: 'No tiers added yet. Add at least one tier to publish.' }));
    btnPublish.disabled = true;
    return;
  }

  btnPublish.disabled = false;
  for (const t of tiers) {
    tiersList.append(
      el('li', { class: 'tier' }, [
        el('h4', { text: t.name }),
        el('p', { class: 'meta', text: `Price: ${formatMoney(t.priceCents)} · Capacity: ${t.capacity} seats` }),
      ])
    );
  }
}

formCreateEvent.addEventListener('submit', async (e) => {
  e.preventDefault();
  createEventError.textContent = '';
  const data = new FormData(formCreateEvent);
  const title = data.get('title');
  const city = data.get('city');
  const venue = data.get('venue');
  const startsAt = new Date(data.get('startsAt')).toISOString();

  const submitBtn = formCreateEvent.querySelector('button[type="submit"]');
  submitBtn.disabled = true;

  try {
    const res = await api.createEvent({ title, city, venue, startsAt });
    currentEvent = res.event || res;
    currentEvent.tiers = [];

    activeEventTitle.textContent = currentEvent.title;
    activeEventMeta.textContent = `${currentEvent.city} · ${currentEvent.venue || 'TBA'} (Status: ${currentEvent.status})`;
    tierSection.style.display = 'block';
    renderTiers();
    formCreateEvent.reset();
  } catch (err) {
    createEventError.textContent = err.message || 'Could not create event';
  } finally {
    submitBtn.disabled = false;
  }
});

formAddTier.addEventListener('submit', async (e) => {
  e.preventDefault();
  tierError.textContent = '';
  const data = new FormData(formAddTier);
  const name = data.get('name');
  const priceNaira = Number(data.get('priceNaira'));
  const capacity = Number(data.get('capacity'));

  const submitBtn = formAddTier.querySelector('button[type="submit"]');
  submitBtn.disabled = true;

  try {
    const tier = await api.addTier(currentEvent.id, {
      name,
      priceCents: Math.round(priceNaira * 100),
      capacity,
    });
    currentEvent.tiers.push(tier);
    renderTiers();
    formAddTier.reset();
  } catch (err) {
    tierError.textContent = err.message || 'Could not add tier';
  } finally {
    submitBtn.disabled = false;
  }
});

btnPublish.addEventListener('click', async () => {
  publishStatus.textContent = 'Publishing…';
  try {
    await api.publishEvent(currentEvent.id);
    currentEvent.status = 'published';
    activeEventMeta.textContent = `${currentEvent.city} · ${currentEvent.venue || 'TBA'} (Status: published)`;
    btnPublish.style.display = 'none';
    btnUnpublish.style.display = 'inline-block';
    publishStatus.textContent = 'Event is live and published!';
  } catch (err) {
    publishStatus.textContent = `Error publishing: ${err.message}`;
  }
});

btnUnpublish.addEventListener('click', async () => {
  publishStatus.textContent = 'Unpublishing…';
  try {
    await api.unpublishEvent(currentEvent.id);
    currentEvent.status = 'draft';
    activeEventMeta.textContent = `${currentEvent.city} · ${currentEvent.venue || 'TBA'} (Status: draft)`;
    btnPublish.style.display = 'inline-block';
    btnUnpublish.style.display = 'none';
    publishStatus.textContent = 'Event unpublished (draft).';
  } catch (err) {
    publishStatus.textContent = `Error: ${err.message}`;
  }
});

if (checkAuth()) {
  // Ready
}

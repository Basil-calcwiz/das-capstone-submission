import * as api from '../api.js';
import { isLoggedIn, getUser } from '../session.js';
import { mountShell } from '../shell.js';
import { el, clear, formatMoney, formatDate, showToast, downloadCsv } from '../ui.js';

const authCheck = document.querySelector('#auth-check');
const dashboard = document.querySelector('#dashboard-content');
const kpiStrip = document.querySelector('#kpi-strip');
const btnToggleCreate = document.querySelector('#btn-toggle-create');
const createCard = document.querySelector('#create-card');
const formCreateEvent = document.querySelector('#form-create-event');
const createEventError = document.querySelector('#create-event-error');
const myEventsList = document.querySelector('#my-events-list');
const workspace = document.querySelector('#event-workspace');

let myEvents = [];
let selectedEventId = null;
let activeSubTab = 'tiers';

function toDateTimeLocal(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function checkAuth() {
  clear(authCheck);
  if (!isLoggedIn()) {
    authCheck.append(
      el('div', { class: 'form-card', style: 'max-width: 500px; margin: 20px auto; text-align: center;' }, [
        el('h2', { text: 'Organizer Sign-In Required' }),
        el('p', { class: 'meta', text: 'Log in with an Organizer account (or use ⚡ Demo Roles in the header) to access your studio.' }),
        el('p', { style: 'margin-top: 16px;' }, [
          el('a', { href: '/login', class: 'icon-btn', style: 'background: var(--brand); color: #fff; border-color: transparent;', text: 'Go to Login' }),
        ]),
      ]),
    );
    return false;
  }

  const user = getUser();
  if (user?.role !== 'organizer') {
    authCheck.append(
      el('div', { class: 'form-card', style: 'max-width: 500px; margin: 20px auto; text-align: center;' }, [
        el('h2', { text: 'Organizer Access Only' }),
        el('p', { class: 'meta', text: `You are signed in as "${user?.role || 'attendee'}". Only organizers can create or manage events.` }),
        el('p', { style: 'margin-top: 16px;' }, [
          el('a', { href: '/login', class: 'icon-btn', text: 'Switch Account' }),
        ]),
      ]),
    );
    return false;
  }

  dashboard.style.display = 'block';
  btnToggleCreate.style.display = 'inline-flex';
  return true;
}

function renderKpis() {
  clear(kpiStrip);
  const totalRevenue = myEvents.reduce((sum, ev) => sum + (ev.stats?.revenueCents || 0), 0);
  const totalSold = myEvents.reduce(
    (sum, ev) => sum + (ev.tiers || []).reduce((s, t) => s + (t.sold || 0), 0),
    0,
  );
  const totalCap = myEvents.reduce(
    (sum, ev) => sum + (ev.tiers || []).reduce((s, t) => s + (t.capacity || 0), 0),
    0,
  );
  const publishedCount = myEvents.filter((ev) => ev.status === 'published').length;
  const totalCheckins = myEvents.reduce((sum, ev) => sum + (ev.stats?.checkedInTickets || 0), 0);

  const cards = [
    { label: 'Gross Revenue', value: formatMoney(totalRevenue) },
    { label: 'Tickets Sold', value: `${totalSold} / ${totalCap}` },
    { label: 'Published Events', value: `${publishedCount} / ${myEvents.length}` },
    { label: 'Door Check-ins', value: String(totalCheckins) },
  ];

  for (const c of cards) {
    kpiStrip.append(
      el('div', { class: 'kpi-card' }, [
        el('div', { class: 'kpi-label', text: c.label }),
        el('div', { class: 'kpi-value', text: c.value }),
      ]),
    );
  }
}

function renderEventSidebar() {
  clear(myEventsList);
  if (myEvents.length === 0) {
    myEventsList.append(el('p', { class: 'meta', text: 'No events yet. Click "+ Create New Event" to launch your first one.' }));
    return;
  }

  for (const ev of myEvents) {
    const isSelected = ev.id === selectedEventId;
    myEventsList.append(
      el(
        'button',
        {
          type: 'button',
          class: `event-pick-item ${isSelected ? 'active' : ''}`,
          onclick: () => {
            selectedEventId = ev.id;
            renderEventSidebar();
            renderWorkspace();
          },
        },
        [
          el('div', { style: 'display: flex; justify-content: space-between; align-items: center; gap: 6px; width: 100%;' }, [
            el('strong', { text: ev.title }),
            el('span', { class: `badge badge-${ev.status}`, text: ev.status }),
          ]),
          el('span', { class: 'meta', style: 'font-size: 0.78rem;', text: `${ev.city} · ${formatMoney(ev.stats?.revenueCents || 0)}` }),
        ],
      ),
    );
  }
}

async function renderWorkspace() {
  clear(workspace);
  const event = myEvents.find((e) => e.id === selectedEventId);
  if (!event) {
    workspace.append(el('p', { class: 'meta', text: 'Select an event on the left to manage its tiers, details, staff, and bookings.' }));
    return;
  }

  const headerRow = el('div', { style: 'display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 12px; margin-bottom: 16px;' }, [
    el('div', {}, [
      el('div', { style: 'display: flex; align-items: center; gap: 10px;' }, [
        el('h2', { style: 'margin: 0;', text: event.title }),
        el('span', { class: `badge badge-${event.status}`, text: event.status }),
      ]),
      el('p', { class: 'meta', style: 'margin-top: 4px;', text: `📍 ${event.venue ? `${event.venue}, ` : ''}${event.city} · 📅 ${formatDate(event.startsAt)}` }),
    ]),
    el('div', { style: 'display: flex; gap: 8px; flex-wrap: wrap;' }, [
      event.status === 'draft'
        ? el('button', {
            type: 'button',
            class: 'primary',
            disabled: (event.tiers || []).length === 0,
            text: '🚀 Publish Live',
            onclick: async () => {
              try {
                await api.publishEvent(event.id);
                showToast(`${event.title} is now published!`);
                await loadEvents();
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          })
        : el('button', {
            type: 'button',
            class: 'secondary',
            text: 'Unpublish (Hide from Public)',
            onclick: async () => {
              try {
                await api.unpublishEvent(event.id);
                showToast('Event unpublished. Existing paid tickets remain valid for check-in & refunds.');
                await loadEvents();
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          }),
      el('a', { href: `/event?id=${encodeURIComponent(event.id)}`, class: 'icon-btn', text: 'Preview ↗' }),
    ]),
  ]);

  const subTabs = [
    { id: 'tiers', label: `🎫 Tiers (${(event.tiers || []).length})` },
    { id: 'bookings', label: `📊 Bookings (${event.stats?.bookingCount || 0})` },
    { id: 'edit', label: '✏️ Edit Details' },
    { id: 'staff', label: '🛡️ Assign Door Staff' },
  ];

  const tabBar = el(
    'div',
    { class: 'tabs' },
    subTabs.map((t) =>
      el('button', {
        type: 'button',
        class: `tab-btn ${activeSubTab === t.id ? 'active' : ''}`,
        text: t.label,
        onclick: () => {
          activeSubTab = t.id;
          renderWorkspace();
        },
      }),
    ),
  );

  const panel = el('div');
  workspace.append(headerRow, tabBar, panel);

  if (activeSubTab === 'tiers') {
    renderTiersPanel(panel, event);
  } else if (activeSubTab === 'bookings') {
    await renderBookingsPanel(panel, event);
  } else if (activeSubTab === 'edit') {
    renderEditPanel(panel, event);
  } else if (activeSubTab === 'staff') {
    renderStaffPanel(panel, event);
  }
}

function renderTiersPanel(panel, event) {
  const errEl = el('p', { role: 'alert', class: 'error' });
  const form = el('form', { style: 'margin-bottom: 20px;' }, [
    el('div', { class: 'filters' }, [
      el('div', { class: 'field' }, [
        el('label', { for: 't-name', text: 'Tier Name' }),
        el('input', { id: 't-name', name: 'name', type: 'text', required: true, placeholder: 'e.g. Regular, VIP' }),
      ]),
      el('div', { class: 'field' }, [
        el('label', { for: 't-price', text: 'Price (₦)' }),
        el('input', { id: 't-price', name: 'priceNaira', type: 'number', min: 0, step: 50, required: true, placeholder: '5000' }),
      ]),
      el('div', { class: 'field' }, [
        el('label', { for: 't-cap', text: 'Capacity' }),
        el('input', { id: 't-cap', name: 'capacity', type: 'number', min: 1, required: true, placeholder: '100' }),
      ]),
      el('button', { type: 'submit', class: 'primary', text: '+ Add Tier' }),
    ]),
    errEl,
  ]);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.textContent = '';
    const fd = new FormData(form);
    try {
      await api.addTier(event.id, {
        name: fd.get('name'),
        priceCents: Math.round(Number(fd.get('priceNaira')) * 100),
        capacity: Number(fd.get('capacity')),
      });
      showToast('Ticket tier added!');
      await loadEvents();
    } catch (err) {
      errEl.textContent = err.message;
    }
  });

  const list = el('ul', { class: 'tier-list' });
  if ((event.tiers || []).length === 0) {
    list.append(el('p', { class: 'meta', text: 'Add at least one ticket tier before publishing this event.' }));
  } else {
    for (const t of event.tiers) {
      const pct = t.capacity > 0 ? Math.round((t.sold / t.capacity) * 100) : 0;
      list.append(
        el('li', { class: 'tier' }, [
          el('div', { style: 'flex: 1;' }, [
            el('h4', { style: 'margin: 0;', text: t.name }),
            el('p', { class: 'meta', text: `${formatMoney(t.priceCents)} · ${t.sold} sold / ${t.capacity} capacity (${t.seatsLeft} left)` }),
            el('div', { class: 'scarcity-bar', style: 'max-width: 260px;' }, [
              el('div', { class: `scarcity-fill ${pct >= 85 ? 'hot' : ''}`, style: `width: ${pct}%` }),
            ]),
          ]),
        ]),
      );
    }
  }

  panel.append(form, list);
}

async function renderBookingsPanel(panel, event) {
  panel.append(el('p', { class: 'status', text: 'Loading bookings for this event…' }));
  try {
    const res = await api.listEventBookings(event.id);
    const bookings = res.bookings || [];
    clear(panel);

    const topBar = el('div', { style: 'display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; flex-wrap: wrap; gap: 10px;' }, [
      el('p', { class: 'meta', text: `${bookings.length} booking(s) recorded for ${event.title}` }),
      el('button', {
        type: 'button',
        class: 'secondary',
        disabled: bookings.length === 0,
        text: '⬇ Export Bookings CSV',
        onclick: () => {
          const headers = ['Reference', 'Event', 'Tier', 'Quantity', 'Amount (Naira)', 'Status', 'Created At', 'Checked In At'];
          const rows = bookings.map((b) => [
            b.reference,
            event.title,
            b.tierName || b.tierId,
            b.quantity,
            formatMoney(b.amountCents),
            b.status,
            b.createdAt || '',
            b.checkedInAt || '',
          ]);
          const slug = event.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30);
          downloadCsv(`pulsetix-${slug}-bookings.csv`, headers, rows);
          showToast('Exported UTF-8 Excel-safe CSV!');
        },
      }),
    ]);

    if (bookings.length === 0) {
      panel.append(topBar, el('p', { class: 'meta', text: 'No tickets have been booked for this event yet.' }));
      return;
    }

    const tbody = el(
      'tbody',
      {},
      bookings.map((b) =>
        el('tr', {}, [
          el('td', { style: 'font-family: monospace; font-weight: 700;', text: b.reference }),
          el('td', { text: b.tierName || b.tierId }),
          el('td', { text: String(b.quantity) }),
          el('td', { text: formatMoney(b.amountCents) }),
          el('td', {}, [el('span', { class: `badge badge-${b.status}`, text: b.status.replace('_', ' ') })]),
          el('td', { text: formatDate(b.createdAt) }),
          el('td', { text: b.checkedInAt ? formatDate(b.checkedInAt) : '—' }),
        ]),
      ),
    );

    const table = el('div', { class: 'data-table-wrap' }, [
      el('table', { class: 'data-table' }, [
        el('thead', {}, [
          el('tr', {}, [
            el('th', { text: 'Ref' }),
            el('th', { text: 'Tier' }),
            el('th', { text: 'Qty' }),
            el('th', { text: 'Amount' }),
            el('th', { text: 'Status' }),
            el('th', { text: 'Booked' }),
            el('th', { text: 'Checked In' }),
          ]),
        ]),
        tbody,
      ]),
    ]);

    panel.append(topBar, table);
  } catch (err) {
    clear(panel);
    panel.append(el('p', { class: 'error', text: err.message }));
  }
}

function renderEditPanel(panel, event) {
  const errEl = el('p', { role: 'alert', class: 'error' });
  const form = el('form', { style: 'display: flex; flex-direction: column; gap: 14px; max-width: 520px;' }, [
    el('div', { class: 'field' }, [
      el('label', { for: 'ed-title', text: 'Event Title' }),
      el('input', { id: 'ed-title', name: 'title', type: 'text', required: true, value: event.title }),
    ]),
    el('div', { class: 'field' }, [
      el('label', { for: 'ed-city', text: 'City' }),
      el('input', { id: 'ed-city', name: 'city', type: 'text', required: true, value: event.city }),
    ]),
    el('div', { class: 'field' }, [
      el('label', { for: 'ed-venue', text: 'Venue' }),
      el('input', { id: 'ed-venue', name: 'venue', type: 'text', value: event.venue || '' }),
    ]),
    el('div', { class: 'field' }, [
      el('label', { for: 'ed-date', text: 'Start Date & Time (must be in the future)' }),
      el('input', { id: 'ed-date', name: 'startsAt', type: 'datetime-local', required: true, value: toDateTimeLocal(event.startsAt) }),
    ]),
    errEl,
    el('button', { type: 'submit', class: 'primary', style: 'width: fit-content;', text: 'Save Event Changes' }),
  ]);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.textContent = '';
    const fd = new FormData(form);
    try {
      await api.updateEvent(event.id, {
        title: fd.get('title'),
        city: fd.get('city'),
        venue: fd.get('venue'),
        startsAt: new Date(fd.get('startsAt')).toISOString(),
      });
      showToast('Event details updated!');
      await loadEvents();
    } catch (err) {
      errEl.textContent = err.message;
    }
  });

  panel.append(form);
}

function renderStaffPanel(panel, event) {
  const errEl = el('p', { role: 'alert', class: 'error' });
  const okEl = el('p', { class: 'status' });
  const form = el('form', { style: 'display: flex; flex-direction: column; gap: 12px; max-width: 460px;' }, [
    el('p', { class: 'meta', text: 'Assign an existing Door Staff account (role: staff) to scan tickets for this event. Default-deny policy blocks unassigned staff.' }),
    el('div', { class: 'field' }, [
      el('label', { for: 'staff-email', text: 'Door Staff Email' }),
      el('input', { id: 'staff-email', name: 'email', type: 'email', required: true, placeholder: 'staff@pulsetix.ng' }),
    ]),
    errEl,
    okEl,
    el('button', { type: 'submit', class: 'primary', style: 'width: fit-content;', text: 'Assign Staff to Gate' }),
  ]);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.textContent = '';
    okEl.textContent = '';
    const fd = new FormData(form);
    try {
      const assigned = await api.assignStaff(event.id, { email: fd.get('email') });
      okEl.textContent = `Assigned ${assigned.name || assigned.email} to ${event.title}.`;
      showToast('Door staff assigned!');
      form.reset();
    } catch (err) {
      errEl.textContent = err.message;
    }
  });

  panel.append(form);
}

async function loadEvents() {
  try {
    const res = await api.listOrganizerEvents();
    myEvents = res.events || [];
    if (!selectedEventId && myEvents.length > 0) {
      selectedEventId = myEvents[0].id;
    }
    renderKpis();
    renderEventSidebar();
    await renderWorkspace();
  } catch (err) {
    showToast(`Failed to load organizer events: ${err.message}`, 'error');
  }
}

btnToggleCreate.addEventListener('click', () => {
  const open = createCard.style.display === 'none';
  createCard.style.display = open ? 'block' : 'none';
});

formCreateEvent.addEventListener('submit', async (e) => {
  e.preventDefault();
  createEventError.textContent = '';
  const fd = new FormData(formCreateEvent);
  try {
    const created = await api.createEvent({
      title: fd.get('title'),
      city: fd.get('city'),
      venue: fd.get('venue'),
      startsAt: new Date(fd.get('startsAt')).toISOString(),
    });
    selectedEventId = created.id;
    activeSubTab = 'tiers';
    formCreateEvent.reset();
    createCard.style.display = 'none';
    showToast(`Draft "${created.title}" created! Now add a ticket tier.`);
    await loadEvents();
  } catch (err) {
    createEventError.textContent = err.message;
  }
});

await mountShell('/organizer');
if (checkAuth()) {
  await loadEvents();
}

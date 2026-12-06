import * as api from '../api.js';
import { isLoggedIn, getUser } from '../session.js';
import { mountShell } from '../shell.js';
import { el, clear, formatDate, showToast, base64UrlDecodeString } from '../ui.js';

const statusEl = document.querySelector('#page-status');
const accessGate = document.querySelector('#access-gate');
const workspace = document.querySelector('#scanner-workspace');
const gateKpis = document.querySelector('#gate-kpis');
const form = document.querySelector('#checkin-form');
const tokenInput = document.querySelector('#ticket-token');
const eventSelect = document.querySelector('#event-select');
const submitBtn = document.querySelector('#checkin-btn');
const resultEl = document.querySelector('#checkin-result');
const historyEl = document.querySelector('#scan-history');
const netPill = document.querySelector('#network-status');
const btnSimOffline = document.querySelector('#btn-sim-offline');
const syncBanner = document.querySelector('#offline-sync-banner');
const countText = document.querySelector('#offline-count-text');
const btnSync = document.querySelector('#btn-sync-offline');
const cameraControls = document.querySelector('#camera-controls');

const STORAGE_KEY = 'pulsetix_offline_scans';
const scanHistory = [];
let simulatedOffline = false;
let cameraStream = null;
let cameraScanTimer = null;

const stats = { admitted: 0, duplicates: 0, denied: 0 };

function isEffectivelyOnline() {
  return navigator.onLine && !simulatedOffline;
}

function playGateTone(ok) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = ok ? 'sine' : 'sawtooth';
    osc.frequency.value = ok ? 880 : 220;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.14 : 0.28));
  } catch {}
}

function getOfflineQueue() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
  } catch {
    return [];
  }
}

function saveOfflineQueue(queue) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
  } catch {}
  updateOfflineBanner();
  renderKpis();
}

function renderKpis() {
  clear(gateKpis);
  const queued = getOfflineQueue().length;
  const items = [
    { label: 'Admitted Online', value: String(stats.admitted) },
    { label: 'Duplicates Blocked', value: String(stats.duplicates) },
    { label: 'Forged / Denied', value: String(stats.denied) },
    { label: 'Offline Queue', value: String(queued) },
  ];
  for (const item of items) {
    gateKpis.append(
      el('div', { class: 'kpi-card' }, [
        el('div', { class: 'kpi-label', text: item.label }),
        el('div', { class: 'kpi-value', text: item.value }),
      ]),
    );
  }
}

function updateOfflineBanner() {
  const queue = getOfflineQueue();
  if (queue.length > 0) {
    syncBanner.style.display = 'flex';
    countText.textContent = `Offline venue buffer: ${queue.length} scan(s) queued — Pending Online Signature Sync`;
  } else {
    syncBanner.style.display = 'none';
  }
}

function updateNetworkStatus() {
  const online = isEffectivelyOnline();
  netPill.className = `badge ${online ? 'badge-paid' : 'badge-pending'}`;
  netPill.textContent = online ? '● Online Mode' : '● Offline Venue Mode';
  btnSimOffline.textContent = simulatedOffline ? '📶 Restore Online Mode' : '📡 Simulate Venue Offline';
  updateOfflineBanner();
  if (online && getOfflineQueue().length > 0) {
    autoSyncOfflineScans();
  }
}

window.addEventListener('online', updateNetworkStatus);
window.addEventListener('offline', updateNetworkStatus);

btnSimOffline.addEventListener('click', () => {
  simulatedOffline = !simulatedOffline;
  showToast(
    simulatedOffline
      ? 'Offline Venue Mode simulated — scans will queue locally pending signature sync.'
      : 'Online Mode restored.',
    simulatedOffline ? 'warn' : 'success',
  );
  updateNetworkStatus();
});

async function autoSyncOfflineScans() {
  const queue = getOfflineQueue();
  if (queue.length === 0 || !isEffectivelyOnline()) return;

  try {
    const res = await api.checkInBatch({ items: queue });
    saveOfflineQueue([]);
    stats.admitted += res.successful.length;
    stats.denied += res.failed.length;
    renderKpis();
    showResult({
      kind: 'admitted',
      title: '✓ OFFLINE SYNC COMPLETE',
      message: `Verified & admitted ${res.successful.length} queued scan(s) on server.`,
      details: res.failed.map((f) => `Conflict (${f.code}): ${f.message}`),
    });
    showToast(`Synced ${res.successful.length} offline scan(s)!`);
  } catch (err) {
    showToast(`Sync failed: ${err.message}`, 'error');
  }
}

btnSync.addEventListener('click', async () => {
  if (!isEffectivelyOnline()) {
    showToast('Reconnect to the network (or disable Simulated Offline) before syncing.', 'warn');
    return;
  }
  btnSync.disabled = true;
  btnSync.textContent = 'Syncing…';
  await autoSyncOfflineScans();
  btnSync.disabled = false;
  btnSync.textContent = '🔄 Sync to Server Now';
});

function renderHistory() {
  clear(historyEl);
  if (scanHistory.length === 0) {
    historyEl.append(el('p', { class: 'meta', text: 'No scans recorded in this session yet.' }));
    return;
  }

  for (const scan of scanHistory.slice(0, 20)) {
    const badgeClass = scan.kind === 'admitted' ? 'badge-paid' : scan.kind === 'queued' ? 'badge-pending' : 'badge-soldout';
    const label = scan.kind === 'admitted' ? 'ADMITTED' : scan.kind === 'queued' ? 'QUEUED' : 'DENIED';
    historyEl.append(
      el('div', { class: 'card', style: 'padding: 12px 14px; margin-bottom: 10px;' }, [
        el('div', { style: 'display: flex; justify-content: space-between; align-items: center; gap: 8px;' }, [
          el('strong', { style: 'font-family: monospace;', text: scan.reference || 'Unknown' }),
          el('span', { class: `badge ${badgeClass}`, text: label }),
        ]),
        el('p', { class: 'meta', style: 'margin-top: 4px;', text: scan.message }),
        el('p', { class: 'meta', style: 'font-size: 0.75rem;', text: scan.time }),
      ]),
    );
  }
}

function showResult({ kind, title, message, details = [] }) {
  clear(resultEl);
  resultEl.append(
    el('div', { class: `scan-result-banner ${kind}` }, [
      el('h3', { style: 'margin: 0 0 6px;', text: title }),
      el('p', { style: 'margin: 0; font-weight: 600;', text: message }),
      ...details.map((d) => el('p', { class: 'meta', style: 'margin-top: 4px;', text: d })),
    ]),
  );
}

function handleOfflineScan(token, eventId) {
  let payload;
  try {
    const parts = token.split('.');
    if (parts.length !== 2) throw new Error('Malformed token');
    payload = JSON.parse(base64UrlDecodeString(parts[0]));
    if (!payload?.reference) throw new Error('Missing reference');
  } catch {
    stats.denied += 1;
    renderKpis();
    playGateTone(false);
    showResult({
      kind: 'denied',
      title: '✗ MALFORMED QR TOKEN',
      message: 'Token structure is invalid and cannot be queued.',
    });
    return;
  }

  const queue = getOfflineQueue();
  const duplicate = queue.find((q) => q.token === token || q.reference === payload.reference);
  if (duplicate) {
    stats.duplicates += 1;
    renderKpis();
    playGateTone(false);
    showResult({
      kind: 'denied',
      title: '✗ DUPLICATE SCAN (LOCAL GATE BUFFER)',
      message: `Reference ${payload.reference} was already scanned locally at ${formatDate(duplicate.offlineScannedAt)}.`,
    });
    return;
  }

  const nowIso = new Date().toISOString();
  queue.push({ token, eventId, reference: payload.reference, offlineScannedAt: nowIso });
  saveOfflineQueue(queue);
  playGateTone(true);

  showResult({
    kind: 'queued',
    title: '⏳ QUEUED LOCALLY — PENDING ONLINE SIGNATURE SYNC',
    message: `Booking Reference: ${payload.reference}`,
    details: [
      'Payload format read offline. Cryptographic HMAC-SHA256 verification will complete automatically when synced online.',
    ],
  });

  scanHistory.unshift({
    kind: 'queued',
    reference: payload.reference,
    message: 'Queued Locally — Pending Online Signature Sync',
    time: formatDate(nowIso),
  });

  tokenInput.value = '';
  tokenInput.focus();
  renderHistory();
}

async function processToken(token, eventId) {
  if (!token) return;

  if (!isEffectivelyOnline()) {
    handleOfflineScan(token, eventId);
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Verifying HMAC Signature…';

  try {
    const res = await api.checkInTicket({ token, eventId });
    const timeStr = formatDate(res.checkedInAt || new Date().toISOString());
    stats.admitted += 1;
    renderKpis();
    playGateTone(true);

    showResult({
      kind: 'admitted',
      title: '✓ ADMITTED — ENTRY GRANTED',
      message: `Booking Reference: ${res.reference}`,
      details: [`Quantity: ${res.quantity} ticket(s) admitted`, `Checked in at: ${timeStr}`],
    });

    scanHistory.unshift({
      kind: 'admitted',
      reference: res.reference,
      message: `${res.quantity} ticket(s) verified & admitted`,
      time: timeStr,
    });

    tokenInput.value = '';
    tokenInput.focus();
  } catch (err) {
    if (err.code === 'NETWORK_ERROR') {
      handleOfflineScan(token, eventId);
      return;
    }

    playGateTone(false);
    let title = '✗ REJECTED — ENTRY DENIED';
    let message = err.message;
    if (err.code === 'DUPLICATE_SCAN') {
      stats.duplicates += 1;
      title = '✗ DUPLICATE SCAN — ALREADY USED';
    } else {
      stats.denied += 1;
      if (err.code === 'INVALID_TOKEN') title = '✗ FORGED / INVALID SIGNATURE';
      else if (err.code === 'FORBIDDEN') title = '✗ UNAUTHORIZED FOR THIS EVENT';
    }
    renderKpis();

    showResult({ kind: 'denied', title, message });
    scanHistory.unshift({
      kind: 'denied',
      reference: `${token.slice(0, 14)}…`,
      message: `${title}: ${message}`,
      time: new Date().toLocaleTimeString(),
    });
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Verify & Admit Attendee';
    renderHistory();
  }
}

// Progressive-enhancement zero-dependency native BarcodeDetector camera QR scanner
function initCameraScanner() {
  clear(cameraControls);
  const supported = 'BarcodeDetector' in window && Boolean(navigator.mediaDevices?.getUserMedia);

  if (!supported) {
    cameraControls.append(
      el('p', {
        class: 'meta',
        style: 'font-size: 0.8rem;',
        text: '💡 Paste any signed QR token copied from /tickets below (live camera QR scanning activates automatically on Chromium/Android browsers supporting BarcodeDetector).',
      }),
    );
    return;
  }

  const videoWrap = el('div', { class: 'camera-box', style: 'display: none;' });
  const video = el('video', { autoplay: true, playsinline: true, muted: true });
  videoWrap.append(video);

  const stopCamera = () => {
    if (cameraScanTimer) clearInterval(cameraScanTimer);
    cameraScanTimer = null;
    if (cameraStream) {
      cameraStream.getTracks().forEach((t) => t.stop());
      cameraStream = null;
    }
    videoWrap.style.display = 'none';
    toggleBtn.textContent = '📷 Start Live Camera QR Scanner';
  };

  const toggleBtn = el('button', {
    type: 'button',
    class: 'secondary',
    style: 'width: 100%; margin-bottom: 10px;',
    text: '📷 Start Live Camera QR Scanner',
    onclick: async () => {
      if (cameraStream) {
        stopCamera();
        return;
      }
      try {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        video.srcObject = cameraStream;
        videoWrap.style.display = 'block';
        toggleBtn.textContent = '⏹️ Stop Camera Scanner';

        let lastScanned = '';
        cameraScanTimer = setInterval(async () => {
          if (video.readyState < 2) return;
          try {
            const codes = await detector.detect(video);
            if (codes.length > 0 && codes[0].rawValue && codes[0].rawValue !== lastScanned) {
              lastScanned = codes[0].rawValue;
              tokenInput.value = lastScanned;
              await processToken(lastScanned, eventSelect.value || undefined);
              setTimeout(() => {
                lastScanned = '';
              }, 3000);
            }
          } catch {}
        }, 450);
      } catch (err) {
        showToast(`Camera unavailable: ${err.message}`, 'warn');
        stopCamera();
      }
    },
  });

  cameraControls.append(toggleBtn, videoWrap);
}

async function initGate() {
  clear(accessGate);
  if (!isLoggedIn()) {
    statusEl.textContent = 'Authentication required.';
    accessGate.append(
      el('div', { class: 'form-card', style: 'max-width: 500px; margin: 20px auto; text-align: center;' }, [
        el('h2', { text: 'Door Staff Sign-In Required' }),
        el('p', { class: 'meta', text: 'Log in as Door Staff or Organizer (or click ⚡ Demo Roles → Musa Danjuma) to open the scanner.' }),
        el('p', { style: 'margin-top: 16px;' }, [
          el('a', { href: '/login', class: 'icon-btn', style: 'background: var(--brand); color: #fff; border-color: transparent;', text: 'Go to Login' }),
        ]),
      ]),
    );
    return;
  }

  const user = getUser();
  if (user.role !== 'staff' && user.role !== 'organizer') {
    statusEl.textContent = 'Access restricted.';
    accessGate.append(
      el('div', { class: 'form-card', style: 'max-width: 500px; margin: 20px auto; text-align: center;' }, [
        el('h2', { text: 'Staff Access Only' }),
        el('p', { class: 'error', text: 'Attendee accounts cannot operate the door check-in terminal.' }),
      ]),
    );
    return;
  }

  statusEl.textContent = `Active gate operator: ${user.name || user.email} (${user.role}). Default-deny event assignment enforced.`;
  gateKpis.style.display = 'grid';
  workspace.style.display = 'grid';

  try {
    const res = await api.listStaffEvents();
    const events = res.events || [];
    clear(eventSelect);
    eventSelect.append(el('option', { value: '', text: `All Assigned Events (${events.length})` }));
    for (const ev of events) {
      eventSelect.append(el('option', { value: ev.id, text: `${ev.title} (${ev.city})` }));
    }
  } catch {}

  renderKpis();
  initCameraScanner();
  updateNetworkStatus();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  await processToken(tokenInput.value.trim(), eventSelect.value || undefined);
});

await mountShell('/checkin');
await initGate();

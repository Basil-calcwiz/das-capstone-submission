// Small helpers for building the page. All data goes in as text/DOM nodes, never innerHTML.

const SVG_NS = 'http://www.w3.org/2000/svg';

// el('button', { class: 'primary', text: 'Book', onclick: fn }, [child, 'text'])
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, String(value));
  }
  const list = [].concat(children).filter((child) => child !== null && child !== undefined && child !== false);
  node.append(...list);
  return node;
}

export function svgEl(tag, attrs = {}, children = []) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  for (const child of children) {
    if (child) node.append(child);
  }
  return node;
}

export function clear(node) {
  node.replaceChildren();
}

// The only place money is formatted. Amounts are whole cents/kobo: 250000 -> ₦2,500
export function formatMoney(cents) {
  const naira = Number(cents || 0) / 100;
  return '₦' + naira.toLocaleString('en-NG', {
    minimumFractionDigits: Number(cents || 0) % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

export function formatDate(iso) {
  if (!iso) return 'TBA';
  return new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

// 600 seconds -> "10:00"
export function formatCountdown(totalSeconds) {
  const safe = Math.max(0, totalSeconds);
  const minutes = String(Math.floor(safe / 60)).padStart(2, '0');
  const seconds = String(safe % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

export function base64UrlDecodeString(str) {
  const normalized = String(str).replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const binary = atob(normalized + '='.repeat(padLen));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

// Non-blocking toast notification (replaces browser alert())
export function showToast(message, type = 'success') {
  let stack = document.querySelector('#toast-stack');
  if (!stack) {
    stack = el('div', { id: 'toast-stack', class: 'toast-stack', role: 'status', 'aria-live': 'polite' });
    document.body.append(stack);
  }
  const toast = el('div', { class: `toast ${type}`, text: message });
  stack.append(toast);
  setTimeout(() => {
    toast.remove();
  }, 4200);
}

// Accessible modal confirmation dialog (replaces browser confirm())
export function showConfirmModal({ title, bodyNode, confirmText = 'Confirm', cancelText = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    const backdrop = el('div', { class: 'modal-backdrop', role: 'dialog', 'aria-modal': 'true' });
    const close = (result) => {
      backdrop.remove();
      resolve(result);
    };

    const btnCancel = el('button', { type: 'button', class: 'secondary', text: cancelText, onclick: () => close(false) });
    const btnConfirm = el('button', {
      type: 'button',
      class: danger ? 'danger' : 'primary',
      text: confirmText,
      onclick: () => close(true),
    });

    const card = el('div', { class: 'modal-card' }, [
      el('h3', { text: title }),
      bodyNode,
      el('div', { class: 'modal-actions' }, [btnCancel, btnConfirm]),
    ]);

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close(false);
    });
    backdrop.append(card);
    document.body.append(backdrop);
    btnConfirm.focus();
  });
}

// Classify event for visual poster palette
export function detectCategory(event) {
  const text = `${event.title || ''} ${event.venue || ''}`.toLowerCase();
  if (/afrobeat|concert|jazz|music|live|festival/.test(text)) {
    return { label: 'Live Music', c1: '#4c1d95', c2: '#db2777', c3: '#f59e0b' };
  }
  if (/tech|dev|code|innovation|safari|ai|hack|summit|design/.test(text)) {
    return { label: 'Tech & Design', c1: '#064e3b', c2: '#00b876', c3: '#3b82f6' };
  }
  if (/comedy|laugh|standup/.test(text)) {
    return { label: 'Comedy', c1: '#7c2d12', c2: '#ea580c', c3: '#facc15' };
  }
  if (/book|food|art|culture|fair/.test(text)) {
    return { label: 'Culture & Arts', c1: '#1e3a8a', c2: '#6366f1', c3: '#14b8a6' };
  }
  return { label: 'Featured Event', c1: '#0f172a', c2: '#0b7a41', c3: '#6c47ff' };
}

// Pure createElementNS procedural SVG poster (zero innerHTML, 100% offline-proof & CSP-safe)
export function eventPosterSvg(event) {
  const { c1, c2, c3 } = detectCategory(event);
  const gradId = `g-${String(event.id || 'ev').replace(/[^a-zA-Z0-9]/g, '')}-${Math.floor(Math.random() * 10000)}`;

  const defs = svgEl('defs', {}, [
    svgEl('linearGradient', { id: gradId, x1: '0%', y1: '0%', x2: '100%', y2: '100%' }, [
      svgEl('stop', { offset: '0%', 'stop-color': c1 }),
      svgEl('stop', { offset: '55%', 'stop-color': c2 }),
      svgEl('stop', { offset: '100%', 'stop-color': c3 }),
    ]),
  ]);

  return svgEl('svg', { viewBox: '0 0 400 180', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' }, [
    defs,
    svgEl('rect', { width: '400', height: '180', fill: `url(#${gradId})` }),
    svgEl('circle', { cx: '340', cy: '36', r: '88', fill: 'rgba(255,255,255,0.10)' }),
    svgEl('circle', { cx: '65', cy: '155', r: '72', fill: 'rgba(255,255,255,0.08)' }),
    svgEl('path', {
      d: 'M0,132 Q110,92 210,132 T400,120 L400,180 L0,180 Z',
      fill: 'rgba(15,23,42,0.28)',
    }),
  ]);
}

// CSV cell sanitizer: neutralizes Excel formula injection (^[=+\-@\t\r]) and escapes quotes/commas.
export function escapeCsvCell(value) {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadCsv(filename, headers, rows) {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  // UTF-8 BOM (\uFEFF) ensures Excel renders ₦ cleanly.
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

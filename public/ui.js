// Small DOM and API helpers shared by the user app and the admin panel.

// Builds an element. Strings become text nodes, so data is never parsed as HTML.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'class') el.className = value;
    else if (key === 'value' || key === 'checked') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}

export const faDigits = (value) => String(value).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);

const dateFormat = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short' });
export const faDate = (iso) => dateFormat.format(new Date(iso));

export function icon(name, props = {}) {
  const { class: cls = '', ...rest } = props;
  return h('span', { class: `material-symbols-outlined ${cls}`.trim(), 'aria-hidden': 'true', ...rest }, name);
}

export function emblemSvg(size = 32) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('class', 'emblem-svg');
  svg.setAttribute('aria-hidden', 'true');

  const rect = document.createElementNS(ns, 'rect');
  rect.setAttribute('width', '100');
  rect.setAttribute('height', '100');
  rect.setAttribute('rx', '24');
  rect.setAttribute('fill', '#EBF2ED');

  const c1 = document.createElementNS(ns, 'circle');
  c1.setAttribute('cx', '42');
  c1.setAttribute('cy', '50');
  c1.setAttribute('r', '22');
  c1.setAttribute('stroke', '#4A6B5D');
  c1.setAttribute('stroke-width', '6');
  c1.setAttribute('stroke-linecap', 'round');

  const c2 = document.createElementNS(ns, 'circle');
  c2.setAttribute('cx', '58');
  c2.setAttribute('cy', '50');
  c2.setAttribute('r', '22');
  c2.setAttribute('stroke', '#D97A53');
  c2.setAttribute('stroke-width', '6');
  c2.setAttribute('stroke-linecap', 'round');

  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M50 41 C 52 46 52 54 50 59 C 48 54 48 46 50 41 Z');
  path.setAttribute('fill', '#4A6B5D');
  path.setAttribute('fill-opacity', '0.35');

  svg.append(rect, c1, c2, path);
  return svg;
}

export class OfflineError extends Error {}

export async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  try {
    const rawToken = localStorage.getItem('qotd.token');
    const token = rawToken ? (rawToken.startsWith('"') ? JSON.parse(rawToken) : rawToken) : null;
    if (token) headers.authorization = `Bearer ${token}`;
  } catch { /* ignore storage errors */ }
  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new OfflineError('اینترنت وصل نیست.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'یه مشکلی پیش اومد. دوباره امتحان کن.');
    error.status = response.status;
    throw error;
  }
  return data;
}

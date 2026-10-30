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

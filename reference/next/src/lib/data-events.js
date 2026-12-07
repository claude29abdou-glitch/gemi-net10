'use client';

// Automatic stats refresh after every operation.
// Any successful write request (POST / PUT / PATCH / DELETE) to /api/* emits a single
// "gemi:data-changed" event (debounced), so counters, dashboard and inventory figures
// refresh without each page having to remember to notify them.

export const DATA_CHANGED_EVENT = 'gemi:data-changed';

// Legacy events still dispatched by some pages: treated as data changes too
const LEGACY_EVENTS = ['gemi:equipment-updated', 'gemi:document-created', 'gemi:organization-updated'];

// Writes that don't change business data
const IGNORED_PATHS = [/^\/api\/auth\//];

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const DEBOUNCE_MS = 300;

let timer = null;

export function notifyDataChanged() {
  if (typeof window === 'undefined') return;
  clearTimeout(timer);
  timer = setTimeout(() => window.dispatchEvent(new Event(DATA_CHANGED_EVENT)), DEBOUNCE_MS);
}

function requestInfo(input, init) {
  const method = String(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const rawUrl = typeof input === 'string' ? input : (input instanceof URL ? input.href : input?.url || '');
  let path = '';
  try {
    const url = new URL(rawUrl, window.location.origin);
    if (url.origin === window.location.origin) path = url.pathname;
  } catch {
    path = '';
  }
  return { method, path };
}

// Patch window.fetch once (idempotent)
export function installDataChangeTracking() {
  if (typeof window === 'undefined' || window.__gemiFetchTracked) return;
  window.__gemiFetchTracked = true;
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const response = await originalFetch(input, init);
    try {
      const { method, path } = requestInfo(input, init);
      if (response.ok && WRITE_METHODS.has(method) && path.startsWith('/api/')
        && !IGNORED_PATHS.some((re) => re.test(path))) {
        notifyDataChanged();
      }
    } catch {
      // never break the request because of the tracker
    }
    return response;
  };
}

// Installed as soon as this module is loaded in the browser (and again, harmlessly, by the Navbar)
installDataChangeTracking();

// Subscribe to data changes (new and legacy events). Returns an unsubscribe function.
export function onDataChanged(callback) {
  if (typeof window === 'undefined') return () => {};
  const events = [DATA_CHANGED_EVENT, ...LEGACY_EVENTS];
  events.forEach((name) => window.addEventListener(name, callback));
  return () => events.forEach((name) => window.removeEventListener(name, callback));
}

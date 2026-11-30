const TOKEN_KEY = 'fa_token';

export const getToken = () => {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
};
export const setToken = (t) => {
  try { localStorage.setItem(TOKEN_KEY, t); } catch { /* ignore */ }
};
export const clearToken = () => {
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
};

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function qs(params) {
  if (!params) return '';
  const p = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') p.append(k, v);
  });
  const s = p.toString();
  return s ? `?${s}` : '';
}

function handleUnauthorized(path) {
  if (path.startsWith('/auth/login')) return;
  clearToken();
  window.dispatchEvent(new Event('fa-unauthorized'));
  window.location.hash = '#/login';
}

async function errorFrom(res) {
  let msg = `Request failed (${res.status})`;
  try {
    const j = await res.clone().json();
    if (j && j.detail) {
      msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail);
    }
  } catch { /* not json */ }
  return new ApiError(msg, res.status);
}

async function request(path, { method = 'GET', body, form, query, blob } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) {
    payload = form;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(`/api${path}${qs(query)}`, { method, headers, body: payload });
  } catch {
    throw new ApiError('Cannot reach the backend. Is it running?', 0);
  }
  if (res.status === 401) {
    handleUnauthorized(path);
    throw await errorFrom(res);
  }
  if (!res.ok) throw await errorFrom(res);
  if (blob) return res;
  if (res.status === 204) return null;
  const ct = res.headers.get('content-type') || '';
  return ct.includes('json') ? res.json() : res.text();
}

export const api = {
  get: (path, query) => request(path, { query }),
  post: (path, body, query) => request(path, { method: 'POST', body, query }),
  put: (path, body) => request(path, { method: 'PUT', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  del: (path) => request(path, { method: 'DELETE' }),
  upload: (path, formData) => request(path, { method: 'POST', form: formData }),
};

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** POST a JSON body and save the response as a file (used for backup). */
export async function downloadPost(path, body, fallbackName) {
  const res = await request(path, { method: 'POST', body, blob: true });
  const cd = res.headers.get('content-disposition') || '';
  const m = /filename="?([^";]+)"?/i.exec(cd);
  saveBlob(await res.blob(), m ? m[1] : fallbackName);
}

/** GET download using ?token= so the browser/Electron handles it natively. */
export function downloadUrl(path, query) {
  const q = { ...query, token: getToken() };
  return `/api${path}${qs(q)}`;
}
export function download(path, query) {
  const a = document.createElement('a');
  a.href = downloadUrl(path, query);
  a.download = '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function wsUrl(path, query) {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/api${path}${qs({ ...query, token: getToken() })}`;
}

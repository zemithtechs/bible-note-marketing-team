// Password login, signed session cookie, login rate limit. No dependencies.
//
// Small bookkeeping rows (failed logins, refresh lock) live in the docs table with
// ids starting "_system:", so the schema stays unchanged. api.js hides them.

const COOKIE = '__Host-bm_session';
const SESSION_SECONDS = 60 * 60 * 24 * 30;
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;

const encoder = new TextEncoder();

export function configured(env) {
  return Boolean(env.DASHBOARD_PASSWORD && env.SESSION_SECRET);
}

async function hmac(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function sameString(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Compare two secrets without leaking where they differ or how long they are.
export async function safeEqual(a, b) {
  const salt = crypto.randomUUID();
  return sameString(await hmac(salt, String(a)), await hmac(salt, String(b)));
}

// Changing the password or the session secret signs everybody out.
const signSession = (env, expires) => hmac(env.SESSION_SECRET, `${expires}|${env.DASHBOARD_PASSWORD}`);

function cookie(value, maxAge) {
  return `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

export const clearCookie = () => cookie('', 0);

export async function hasSession(request, env) {
  if (!configured(env)) return false;
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const [name, value = ''] = part.trim().split('=');
    if (name !== COOKIE) continue;
    const [expires, signature] = value.split('.');
    if (!signature || !(Number(expires) > Date.now() / 1000)) continue;
    if (sameString(signature, await signSession(env, expires))) return true;
  }
  return false;
}

export function sameOrigin(request) {
  return request.headers.get('Origin') === new URL(request.url).origin;
}

// Counts the attempt first (one atomic statement), so parallel guesses cannot slip through.
async function countAttempt(env, id) {
  const now = new Date();
  const cutoff = new Date(now.getTime() - WINDOW_MS).toISOString();
  const row = await env.DB.prepare(
    `INSERT INTO docs (id, title, updated_at) VALUES (?1, '1', ?2)
     ON CONFLICT(id) DO UPDATE SET
       title = CASE WHEN docs.updated_at < ?3 THEN '1' ELSE CAST(CAST(docs.title AS INTEGER) + 1 AS TEXT) END,
       updated_at = CASE WHEN docs.updated_at < ?3 THEN ?2 ELSE docs.updated_at END
     RETURNING title`,
  ).bind(id, now.toISOString(), cutoff).first();
  return Number(row?.title || 1);
}

// Returns {status, body, cookie?}.
export async function login(request, env, password) {
  if (!configured(env)) {
    return { status: 503, body: { error: 'Login is not set up yet. DASHBOARD_PASSWORD and SESSION_SECRET are missing.' } };
  }
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const id = `_system:login:${(await hmac(env.SESSION_SECRET, ip)).slice(0, 24)}`;
  if ((await countAttempt(env, id)) > MAX_ATTEMPTS) {
    return { status: 429, body: { error: 'Too many tries. Wait 15 minutes and try again.' } };
  }
  if (typeof password !== 'string' || !(await safeEqual(password, env.DASHBOARD_PASSWORD))) {
    return { status: 401, body: { error: 'Wrong password.' } };
  }
  await env.DB.prepare('DELETE FROM docs WHERE id = ?1').bind(id).run();
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  return {
    status: 200,
    body: { ok: true },
    cookie: cookie(`${expires}.${await signSession(env, expires)}`, SESSION_SECONDS),
  };
}

export async function clearOldAttempts(env) {
  const cutoff = new Date(Date.now() - WINDOW_MS).toISOString();
  await env.DB.prepare("DELETE FROM docs WHERE id LIKE '\\_system:login:%' ESCAPE '\\' AND updated_at < ?1")
    .bind(cutoff).run();
}

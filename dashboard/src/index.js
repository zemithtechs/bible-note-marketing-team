// The front door: every page, file and API call is checked here first.
import { clearCookie, clearOldAttempts, configured, hasSession, login, safeEqual, sameOrigin } from './auth.js';
import { handleApi, json, readBody } from './api.js';
import { collect } from './collect.js';

const LOGIN_PAGES = new Set(['/login', '/login.html']);

function secured(response, isLogin) {
  const out = new Response(response.body, response);
  // The login page is one self-contained file, so only it may run an inline script.
  out.headers.set('Content-Security-Policy',
    `default-src 'self'; script-src 'self'${isLogin ? " 'unsafe-inline'" : ''}; style-src 'self' 'unsafe-inline'; ` +
    "img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  out.headers.set('X-Content-Type-Options', 'nosniff');
  out.headers.set('X-Frame-Options', 'DENY');
  out.headers.set('Referrer-Policy', 'same-origin');
  out.headers.set('X-Robots-Tag', 'noindex, nofollow');
  out.headers.set('Strict-Transport-Security', 'max-age=31536000');
  out.headers.set('Cache-Control', isLogin ? 'no-store' : out.headers.get('Cache-Control') || 'no-store');
  return out;
}

async function route(request, env) {
  const url = new URL(request.url);
  const { pathname } = url;
  const method = request.method;
  const reading = method === 'GET' || method === 'HEAD';

  if (pathname === '/api/login' && method === 'POST') {
    const origin = request.headers.get('Origin');
    if (origin && !sameOrigin(request)) return json({ error: 'Not allowed from another site.' }, 403);
    const body = await readBody(request, 2000).catch(() => ({}));
    const result = await login(request, env, body.password);
    return json(result.body, result.status, result.cookie ? { 'Set-Cookie': result.cookie } : {});
  }

  // Agents use a token instead of a login.
  if (pathname === '/api/ingest') {
    if (method !== 'POST') return json({ error: 'Not found.' }, 404);
    if (!env.INGEST_TOKEN) return json({ error: 'Agent sync is not set up yet. INGEST_TOKEN is missing.' }, 503);
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
    if (!(await safeEqual(token, env.INGEST_TOKEN))) return json({ error: 'Wrong token.' }, 401);
    return handleApi(request, env);
  }

  // /login.html and /login both load the same file (the asset server only answers on /login).
  if (reading && LOGIN_PAGES.has(pathname)) {
    return env.ASSETS.fetch(new Request(new URL('/login', url), request));
  }

  if (!(await hasSession(request, env))) {
    if (pathname.startsWith('/api/')) {
      return json({ error: configured(env) ? 'Please log in.' : 'Login is not set up yet.' }, 401);
    }
    return new Response(null, { status: 302, headers: { Location: '/login' } });
  }

  if (!reading && !sameOrigin(request)) return json({ error: 'Not allowed from another site.' }, 403);

  if (pathname === '/api/logout' && method === 'POST') return json({ ok: true }, 200, { 'Set-Cookie': clearCookie() });
  if (pathname.startsWith('/api/')) return handleApi(request, env);
  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    try {
      return secured(await route(request, env), LOGIN_PAGES.has(pathname));
    } catch (error) {
      console.error('request failed', pathname, error?.message);
      return secured(json({ error: 'Something went wrong on our side.' }, 500), false);
    }
  },

  // Daily at 05:00 UTC.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(Promise.allSettled([collect(env), clearOldAttempts(env)]).then(([result]) => {
      if (result.status === 'rejected') console.error('daily collect failed', result.reason?.message);
    }));
  },
};

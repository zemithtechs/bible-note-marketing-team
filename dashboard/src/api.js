// JSON API. Session and same-origin checks happen in index.js before these run.
import { collect } from './collect.js';
import { emailReady, sendEmail, withOptOut } from './email.js';

const GOAL = 1000000;
const MAX_ROWS = 500;
const MAX_TEXT = 200000;
const REFRESH_MS = 60 * 60 * 1000;
const STATUSES = ['proposed', 'approved', 'contacted', 'replied', 'hired', 'rejected'];
const METRICS = ['views', 'likes', 'comments', 'shares'];
const EMAIL_RE = /^[^\s@<>,;"']+@[^\s@<>,;"']+\.[^\s@<>,;"']+$/;
const VISIBLE_DOCS = "id NOT LIKE '\\_%' ESCAPE '\\'";

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}

class Refused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const refuse = (status, message) => { throw new Refused(status, message); };

export async function readBody(request, limit = 100000) {
  const text = await request.text();
  if (text.length > limit) refuse(413, 'That is too much data at once.');
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    refuse(400, 'The request was not valid JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) refuse(400, 'The request was not valid.');
  return body;
}

const all = async (env, sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results;
const one = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).first();
const run = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).run();

const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const httpUrl = (value) => (typeof value === 'string' && /^https?:\/\//i.test(value.trim()) ? value.trim() : null);

// Adds up the values that exist; null (not zero) when there are none.
function total(values) {
  const known = values.filter((v) => v !== null && v !== undefined);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
}

// ---------- overview ----------

// Post numbers are running totals, so "this week" is the growth between two snapshots.
function gain(post, history, metric, from, to) {
  const rows = history.filter((r) => r[metric] !== null && r.date <= to);
  if (!rows.length) return null;
  const end = rows[rows.length - 1];
  if (end.date <= from) return post.published_at?.slice(0, 10) > from ? end[metric] : null;
  const before = rows.filter((r) => r.date <= from).pop();
  let base;
  if (before) base = before[metric];
  else if (post.published_at?.slice(0, 10) > from) base = 0;
  else base = rows[0][metric]; // older post: only count what we watched it gain
  return Math.max(0, end[metric] - base);
}

function weekTotals(posts, history, from, to) {
  const out = {
    posts: posts.filter((p) => {
      const day = p.published_at?.slice(0, 10);
      return p.status === 'live' && day > from && day <= to;
    }).length,
  };
  for (const m of METRICS) out[m] = total(posts.map((p) => gain(p, history.get(p.id) || [], m, from, to)));
  return out;
}

function followerChange(rows) {
  const known = rows.filter((r) => r.followers !== null);
  if (!known.length) return { followers: null, change: null };
  const end = known[known.length - 1];
  const cutoff = daysAgo(7);
  const base = known.filter((r) => r.date <= cutoff).pop() || known[0];
  return { followers: end.followers, change: base.date < end.date ? end.followers - base.followers : null };
}

function verdictFor(now, before, hasTwoWeeks, followersChange) {
  if (hasTwoWeeks && now.views !== null && before.views !== null && (now.views || before.views)) {
    if (now.views > before.views * 1.1) return 'growing';
    if (now.views < before.views * 0.9) return 'falling';
    return 'flat';
  }
  if (followersChange === null) return 'not enough data';
  return followersChange > 0 ? 'growing' : followersChange < 0 ? 'falling' : 'flat';
}

const POSTS_WITH_LATEST = `
  SELECT p.*, m.date AS metrics_date, m.views, m.likes, m.comments, m.shares, m.saves, m.clicks
  FROM posts p
  LEFT JOIN post_metrics m ON m.post_id = p.id
    AND m.date = (SELECT MAX(date) FROM post_metrics WHERE post_id = p.id)`;

async function overview(env) {
  const [posts, latestPosts, metrics, accounts, installRows, actions, runs, spend] = await Promise.all([
    all(env, 'SELECT id, platform, published_at, status FROM posts'),
    all(env, `${POSTS_WITH_LATEST} WHERE m.views IS NOT NULL ORDER BY m.views DESC LIMIT 5`),
    all(env, 'SELECT post_id, date, views, likes, comments, shares FROM post_metrics ORDER BY date'),
    all(env, 'SELECT platform, date, followers FROM account_metrics ORDER BY date'),
    all(env, 'SELECT date, total, new_installs FROM installs ORDER BY date'),
    all(env, "SELECT * FROM actions WHERE status = 'open' ORDER BY date DESC, id LIMIT 50"),
    all(env, 'SELECT * FROM agent_runs ORDER BY date DESC, rowid DESC LIMIT 10'),
    one(env, 'SELECT COALESCE(SUM(spend_usd), 0) AS usd, COALESCE(SUM(spend_credits), 0) AS credits FROM agent_runs WHERE date >= ?1', daysAgo(29)),
  ]);

  const history = new Map();
  for (const row of metrics) {
    if (!history.has(row.post_id)) history.set(row.post_id, []);
    history.get(row.post_id).push(row);
  }

  const now = today();
  const weekAgo = daysAgo(7);
  const names = [...new Set([...posts.map((p) => p.platform), ...accounts.map((a) => a.platform)])].sort();
  const platforms = names.map((platform) => {
    const mine = posts.filter((p) => p.platform === platform);
    const current = weekTotals(mine, history, weekAgo, now);
    const previous = weekTotals(mine, history, daysAgo(14), weekAgo);
    const hasTwoWeeks = mine.some((p) => history.get(p.id)?.[0]?.date <= daysAgo(13));
    const { followers, change } = followerChange(accounts.filter((a) => a.platform === platform));
    const reactions = total([current.likes, current.comments, current.shares]);
    return {
      platform,
      followers,
      followers_change_7d: change,
      ...current,
      engagement_rate: current.views && reactions !== null ? reactions / current.views : null,
      verdict: verdictFor(current, previous, hasTwoWeeks, change),
    };
  });

  const withTotal = installRows.filter((r) => r.total !== null);
  const latest = withTotal[withTotal.length - 1];
  let new7d = total(installRows.filter((r) => r.date > weekAgo).map((r) => r.new_installs));
  if (new7d === null && latest) {
    const base = withTotal.filter((r) => r.date <= weekAgo).pop();
    if (base && latest.date > weekAgo) new7d = latest.total - base.total;
  }

  const dates = [metrics, accounts, installRows, runs]
    .flatMap((rows) => rows.map((r) => r.date))
    .filter(Boolean)
    .sort();

  return json({
    goal: GOAL,
    installs: { latest_total: latest?.total ?? null, new_7d: new7d, series: installRows.slice(-90) },
    totals_7d: weekTotals(posts, history, weekAgo, now),
    platforms,
    best_posts: latestPosts.map((p) => ({ ...p, url: httpUrl(p.url) })),
    actions,
    runs,
    spend_30d: { usd: Math.round(spend.usd * 10000) / 10000, credits: spend.credits },
    updated_at: dates[dates.length - 1] ?? null,
  });
}

// ---------- lists ----------

const LISTS = {
  posts: `${POSTS_WITH_LATEST} ORDER BY p.published_at DESC, p.id`,
  research: 'SELECT * FROM research ORDER BY date DESC, id',
  sounds: 'SELECT * FROM sounds ORDER BY updated_at DESC, uses DESC, id',
  creators: 'SELECT * FROM creators ORDER BY score DESC, added_at DESC, id',
  briefs: 'SELECT * FROM briefs ORDER BY updated_at DESC, id',
  runs: 'SELECT * FROM agent_runs ORDER BY date DESC, rowid DESC',
  actions: "SELECT * FROM actions ORDER BY status = 'done', date DESC, id",
  docs: `SELECT * FROM docs WHERE ${VISIBLE_DOCS} ORDER BY title, id`,
};

async function list(env, name) {
  const items = await all(env, `${LISTS[name]} LIMIT ${MAX_ROWS}`);
  return json({ items: items.map((row) => ('url' in row ? { ...row, url: httpUrl(row.url) } : row)) });
}

// ---------- creators ----------

function text(value, max, label) {
  if (value === null) return '';
  if (typeof value !== 'string') refuse(400, `${label} must be text.`);
  if (value.length > max) refuse(400, `${label} is too long.`);
  return value;
}

const findCreator = async (env, id) =>
  (await one(env, 'SELECT * FROM creators WHERE id = ?1', id)) || refuse(404, 'That creator was not found.');

async function patchCreator(request, env, id) {
  const body = await readBody(request);
  await findCreator(env, id);
  const changes = {};
  if ('status' in body) {
    if (!STATUSES.includes(body.status)) refuse(400, 'That status is not allowed.');
    changes.status = body.status;
  }
  if ('email' in body) {
    // '' (not NULL) records that you removed it, so an agent sync will not put it back.
    changes.email = text(body.email, 254, 'Email').trim();
    if (changes.email && !EMAIL_RE.test(changes.email)) refuse(400, 'That email address does not look right.');
  }
  if ('notes' in body) changes.notes = text(body.notes, 5000, 'Notes');
  if ('draft_subject' in body) changes.draft_subject = text(body.draft_subject, 200, 'Subject');
  if ('draft_body' in body) changes.draft_body = text(body.draft_body, 10000, 'Message');

  const columns = Object.keys(changes);
  if (!columns.length) refuse(400, 'Nothing to change.');
  const sets = columns.map((c) => `${c} = ?`);
  const values = columns.map((c) => changes[c]);
  if (changes.status === 'contacted') {
    sets.push('contacted_at = COALESCE(contacted_at, ?)');
    values.push(new Date().toISOString());
  }
  await run(env, `UPDATE creators SET ${sets.join(', ')} WHERE id = ?`, ...values, id);
  return json({ ok: true, item: await findCreator(env, id) });
}

async function sha256(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sendToCreator(request, env, id) {
  const body = await readBody(request);
  if (body.confirm !== true) refuse(400, 'Please confirm before sending.');
  const subject = text(body.subject ?? null, 200, 'Subject').replace(/[\r\n]+/g, ' ').trim();
  const message = text(body.body ?? null, 10000, 'Message').trim();
  if (!subject || !message) refuse(400, 'Write a subject and a message first.');
  const resend = body.resend === true;

  const creator = await findCreator(env, id);
  const to = (creator.email || '').trim();
  const earlier = await one(env,
    "SELECT 1 AS x FROM emails WHERE (creator_id = ?1 OR lower(to_email) = lower(?2)) AND status <> 'failed' LIMIT 1",
    id, to);
  const already = Boolean(creator.contacted_at || creator.status === 'contacted' || earlier);
  if (already && !resend) refuse(409, 'You already contacted this person. Choose "send again" if you really mean to.');
  const allowed = already ? ['approved', 'contacted', 'replied'] : ['approved'];
  if (!allowed.includes(creator.status)) refuse(409, 'Approve this creator before sending.');
  if (!EMAIL_RE.test(to)) refuse(400, 'This creator has no usable email address.');
  if (!emailReady(env)) refuse(503, 'Email is not set up yet. RESEND_API_KEY and EMAIL_FROM are missing.');

  const full = withOptOut(message);
  const emailId = crypto.randomUUID();
  const now = new Date();
  // Claim the send in one statement, so a double click cannot send twice.
  // A first send is blocked by any earlier send; "send again" only by one in the last 2 minutes.
  const since = resend ? new Date(now.getTime() - 120000).toISOString() : '';
  const claim = await run(env,
    `INSERT INTO emails (id, creator_id, to_email, subject, body, status, sent_at)
     SELECT ?1, ?2, ?3, ?4, ?5, 'sending', ?6
     WHERE NOT EXISTS (SELECT 1 FROM emails
       WHERE (creator_id = ?2 OR lower(to_email) = lower(?3)) AND status <> 'failed' AND sent_at >= ?7)`,
    emailId, id, to, subject, full, now.toISOString(), since);
  if (!claim.meta.changes) refuse(409, 'An email to this person was just sent or is being sent.');

  const result = await sendEmail(env, {
    to,
    subject,
    text: full,
    idempotencyKey: resend ? emailId : `outreach-${await sha256(`${id}\n${to}\n${subject}\n${full}`)}`,
  });

  if (!result.ok) {
    await run(env, 'UPDATE emails SET status = ?1, error = ?2 WHERE id = ?3',
      result.uncertain ? 'unknown' : 'failed', result.error, emailId);
    refuse(502, result.uncertain
      ? `${result.error} It may or may not have been sent. Check the email service before sending again.`
      : `Not sent: ${result.error}`);
  }

  await env.DB.batch([
    env.DB.prepare("UPDATE emails SET status = 'sent', provider_id = ?1 WHERE id = ?2").bind(result.id, emailId),
    env.DB.prepare(
      `UPDATE creators SET status = CASE WHEN status = 'replied' THEN status ELSE 'contacted' END,
       contacted_at = ?1, draft_subject = ?2, draft_body = ?3 WHERE id = ?4`,
    ).bind(now.toISOString(), subject, message, id),
  ]);
  return json({ ok: true, item: await findCreator(env, id) });
}

// ---------- actions, installs, refresh ----------

async function patchAction(request, env, id) {
  const { status } = await readBody(request);
  if (!['done', 'open'].includes(status)) refuse(400, 'Status must be done or open.');
  const result = await run(env, 'UPDATE actions SET status = ?1 WHERE id = ?2', status, id);
  if (!result.meta.changes) refuse(404, 'That action was not found.');
  return json({ ok: true });
}

function count(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) refuse(400, `${label} must be a whole number, 0 or more.`);
  return n;
}

async function addInstalls(request, env) {
  const body = await readBody(request);
  const date = String(body.date || '');
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    refuse(400, 'Pick a date.');
  }
  if (date > daysAgo(-1)) refuse(400, 'That date is in the future.');
  const sum = count(body.total, 'Total installs');
  const fresh = count(body.new_installs, 'New installs');
  if (sum === null && fresh === null) refuse(400, 'Enter total installs or new installs.');
  const note = body.note ? text(body.note, 500, 'Note') : null;
  await run(env,
    `INSERT INTO installs (date, total, new_installs, note) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT(date) DO UPDATE SET total = COALESCE(excluded.total, installs.total),
       new_installs = COALESCE(excluded.new_installs, installs.new_installs),
       note = COALESCE(excluded.note, installs.note)`,
    date, sum, fresh, note);
  return json({ ok: true });
}

async function refresh(env) {
  const now = new Date();
  const claim = await run(env,
    `INSERT INTO docs (id, title, updated_at) VALUES ('_system:refresh', 'last refresh', ?1)
     ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at WHERE docs.updated_at <= ?2`,
    now.toISOString(), new Date(now.getTime() - REFRESH_MS).toISOString());
  if (!claim.meta.changes) refuse(429, 'Numbers were refreshed less than an hour ago. Try again later.');
  try {
    return json(await collect(env));
  } catch (error) {
    console.error('refresh failed', error?.message);
    return refuse(502, 'The refresh did not finish. Try again in an hour.');
  }
}

// ---------- ingest (agents push their findings) ----------

const TABLES = {
  posts: { key: ['id'], columns: ['id', 'platform', 'url', 'external_id', 'title', 'format', 'hook', 'topic', 'sound', 'published_at', 'status'] },
  post_metrics: { key: ['post_id', 'date'], columns: ['post_id', 'date', 'views', 'likes', 'comments', 'shares', 'saves', 'clicks'] },
  account_metrics: { key: ['platform', 'date'], columns: ['platform', 'date', 'followers', 'views', 'likes'] },
  installs: { key: ['date'], columns: ['date', 'total', 'new_installs', 'note'] },
  research: { key: ['id'], columns: ['id', 'date', 'kind', 'title', 'summary', 'body_md', 'source_file'] },
  sounds: { key: ['id'], columns: ['id', 'title', 'author', 'url', 'uses', 'note', 'updated_at'] },
  creators: {
    key: ['id'],
    columns: ['id', 'platform', 'handle', 'url', 'followers', 'avg_views', 'score', 'fit', 'email', 'notes', 'draft_subject', 'draft_body', 'added_at'],
    // What you typed or decided is never replaced; agents may only fill blanks.
    fillOnly: ['email', 'notes', 'draft_subject', 'draft_body', 'added_at'],
  },
  briefs: { key: ['id'], columns: ['id', 'title', 'format', 'body_md', 'updated_at'] },
  agent_runs: { key: ['id'], columns: ['id', 'agent', 'date', 'status', 'summary', 'findings', 'spend_usd', 'spend_credits'] },
  actions: { key: ['id'], columns: ['id', 'date', 'text', 'why', 'platform', 'status'], insertOnly: ['status'] },
  docs: { key: ['id'], columns: ['id', 'title', 'body_md', 'updated_at'] },
};

function cell(table, column, value) {
  if (value === undefined || value === null) return null;
  if (typeof value === 'object') value = JSON.stringify(value);
  if (typeof value === 'boolean') value = Number(value);
  if (typeof value === 'string' && value.length > MAX_TEXT) refuse(400, `${table}.${column} is too long.`);
  if (column === 'url') return httpUrl(value);
  if (column === 'email') return String(value).trim() || null;
  return value;
}

async function ingest(request, env) {
  const { table, rows } = await readBody(request, 5000000);
  if (!Object.hasOwn(TABLES, table)) refuse(400, 'Unknown table.');
  if (!Array.isArray(rows) || rows.length > MAX_ROWS) refuse(400, `Send rows as a list of at most ${MAX_ROWS}.`);
  const spec = TABLES[table];
  const statements = rows.map((row, index) => {
    if (!row || typeof row !== 'object') refuse(400, `Row ${index} is not an object.`);
    for (const k of spec.key) {
      if (typeof row[k] !== 'string' || !row[k]) refuse(400, `Row ${index} is missing "${k}".`);
    }
    if (table === 'docs' && row.id.startsWith('_')) refuse(400, 'Doc ids cannot start with "_".');
    const columns = spec.columns.filter((c) => Object.hasOwn(row, c));
    const values = columns.map((c) => cell(table, c, row[c]));
    const updates = columns
      .filter((c) => !spec.key.includes(c) && !spec.insertOnly?.includes(c))
      .map((c) => (spec.fillOnly?.includes(c) ? `${c} = COALESCE(${table}.${c}, excluded.${c})` : `${c} = excluded.${c}`));
    // Column and table names come from the list above, never from the request.
    const sql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
      ON CONFLICT(${spec.key.join(', ')}) DO ${updates.length ? `UPDATE SET ${updates.join(', ')}` : 'NOTHING'}`;
    return env.DB.prepare(sql).bind(...values);
  });
  if (statements.length) {
    try {
      await env.DB.batch(statements);
    } catch (error) {
      refuse(400, `Nothing was saved. ${String(error?.message).slice(0, 200)}`);
    }
  }
  return json({ ok: true, table, count: statements.length });
}

// ---------- router ----------

export async function handleApi(request, env) {
  const { pathname } = new URL(request.url);
  const method = request.method;
  try {
    const [, , name, rawId, extra, ...rest] = pathname.split('/');
    let id;
    try {
      id = rawId === undefined ? undefined : decodeURIComponent(rawId);
    } catch {
      refuse(400, 'Bad address.');
    }
    if (rest.length === 0 && extra === undefined && id === undefined) {
      if (method === 'GET' && name === 'overview') return await overview(env);
      if (method === 'GET' && Object.hasOwn(LISTS, name)) return await list(env, name);
      if (method === 'POST' && name === 'installs') return await addInstalls(request, env);
      if (method === 'POST' && name === 'refresh') return await refresh(env);
      if (method === 'POST' && name === 'ingest') return await ingest(request, env);
    }
    if (rest.length === 0 && id) {
      if (method === 'PATCH' && name === 'creators' && extra === undefined) return await patchCreator(request, env, id);
      if (method === 'POST' && name === 'creators' && extra === 'send') return await sendToCreator(request, env, id);
      if (method === 'PATCH' && name === 'actions' && extra === undefined) return await patchAction(request, env, id);
    }
    return json({ error: 'Not found.' }, 404);
  } catch (error) {
    if (error instanceof Refused) return json({ error: error.message }, error.status);
    console.error('api error', method, pathname, error?.message);
    return json({ error: 'Something went wrong on our side.' }, 500);
  }
}

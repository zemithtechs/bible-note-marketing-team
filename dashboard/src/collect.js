// Daily numbers for the dashboard. Reads only: nothing is ever posted, edited or deleted.
// Only numbers a source really returned are stored; everything else stays empty (NULL).
//
// Posts are matched to rows already in the table by platform + external_id or url, so it does not
// matter who added them first. New rows get the id "<platform>:<external_id>".

const TIKTOK_HANDLE = 'biblestudynote';
const FB_PAGE = '386228331243143';
const FB_ORG = 'bible-study-notes';
const FB_SINCE = '2026-12-12'; // older posts on the Page are not about the app
const TREG = 'https://treg.to/call/';
const BUFFER = 'https://api.buffer.com';
const SPEND_CAP_USD = 0.02;
const PRICE = { profile: 0.00064, videos: 0.0005, pin: 0.00188 };
const NAMES = { buffer: 'Buffer', tiktok: 'TikTok', pinterest: 'Pinterest', facebook: 'Facebook' };
const METRICS = ['views', 'likes', 'comments', 'shares', 'saves', 'clicks'];

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
const day = (d = new Date()) => d.toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.floor((Date.parse(to) - Date.parse(from)) / 86400000);
const iso = (value) => {
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};
const firstLine = (text) => String(text || '').split('\n')[0].trim().slice(0, 100) || null;

async function request(url, options = {}) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(30000) });
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch { /* handled below */ }
  if (!res.ok || !body) {
    const why = body?.error?.message || body?.message || body?.errors?.[0]?.message || body?.detail || body?.error;
    const error = new Error(`answered ${res.status}${typeof why === 'string' ? `: ${why.slice(0, 150)}` : ''}`);
    error.res = res;
    throw error;
  }
  return { res, body };
}

// ---------- paid lookups (research team), capped per run ----------

async function paid(ctx, estimate, path, options = {}) {
  if (ctx.spend + estimate > SPEND_CAP_USD) throw new Error('skipped to stay inside the spending limit for one run');
  ctx.spend += estimate; // kept if the call dies without telling us the price
  const settle = (res) => {
    const micro = res.headers.get('x-treg-cost-micro');
    ctx.spend += (micro === null ? (res.ok ? estimate : 0) : Number(micro) / 1e6) - estimate;
  };
  try {
    const { res, body } = await request(TREG + path, {
      ...options,
      headers: { 'X-Treg-Token': ctx.env.TREG_RESEARCH_TOKEN, 'content-type': 'application/json' },
    });
    settle(res);
    return body;
  } catch (error) {
    if (error.res) settle(error.res);
    throw error;
  }
}

// ---------- database ----------

async function findPosts(env, platform) {
  const { results } = await env.DB.prepare('SELECT id, url, external_id, published_at FROM posts WHERE platform = ?1')
    .bind(platform).all();
  return results;
}

// keys: every id this post is known by (the platform's own id first).
function postIdFor(rows, platform, keys) {
  const known = keys.filter(Boolean);
  const hit = rows.find((r) => known.some((k) =>
    r.external_id === k || r.id === `${platform}:${k}` || r.id === k || r.url?.includes(k)));
  return hit ? hit.id : `${platform}:${known[0]}`;
}

function savePost(env, p) {
  // Fill blanks only: titles, hooks and topics written by the team are never replaced.
  return env.DB.prepare(
    `INSERT INTO posts (id, platform, url, external_id, title, published_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT(id) DO UPDATE SET url = COALESCE(posts.url, excluded.url),
       external_id = COALESCE(posts.external_id, excluded.external_id),
       title = COALESCE(posts.title, excluded.title),
       published_at = COALESCE(posts.published_at, excluded.published_at)`,
  ).bind(p.id, p.platform, p.url ?? null, p.external_id ?? null, p.title ?? null, p.published_at ?? null);
}

function saveMetrics(env, postId, date, m) {
  const values = METRICS.map((k) => m[k] ?? null);
  if (values.every((v) => v === null)) return null;
  return env.DB.prepare(
    `INSERT INTO post_metrics (post_id, date, ${METRICS.join(', ')}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
     ON CONFLICT(post_id, date) DO UPDATE SET ${METRICS.map((k) => `${k} = COALESCE(excluded.${k}, post_metrics.${k})`).join(', ')}`,
  ).bind(postId, date, ...values);
}

function saveAccount(env, platform, date, m) {
  const values = [m.followers ?? null, m.views ?? null, m.likes ?? null];
  if (values.every((v) => v === null)) return null;
  return env.DB.prepare(
    `INSERT INTO account_metrics (platform, date, followers, views, likes) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT(platform, date) DO UPDATE SET followers = COALESCE(excluded.followers, account_metrics.followers),
       views = COALESCE(excluded.views, account_metrics.views), likes = COALESCE(excluded.likes, account_metrics.likes)`,
  ).bind(platform, date, ...values);
}

async function write(env, statements) {
  const real = statements.filter(Boolean);
  if (real.length) await env.DB.batch(real);
}

// ---------- Buffer (free): finds our TikTok and Pinterest posts, plus its own numbers ----------

async function buffer(ctx) {
  const { env, date } = ctx;
  if (!env.BUFFER_API_TOKEN) throw new Error('not set up: BUFFER_API_TOKEN is missing');
  const gql = async (query, variables) => {
    const { body } = await request(BUFFER, {
      method: 'POST', // GraphQL reads use POST; these are queries only, never mutations
      headers: { Authorization: `Bearer ${env.BUFFER_API_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
    if (body.errors?.length) throw new Error(String(body.errors[0].message).slice(0, 150));
    return body.data;
  };

  const orgs = (await gql('query { account { organizations { id } } }')).account.organizations;
  const found = [];
  for (const org of orgs.slice(0, 2)) {
    const { channels } = await gql('query($i: ChannelsInput!) { channels(input: $i) { id service name } }',
      { i: { organizationId: org.id } });
    const ours = channels.filter((c) => c.service === 'pinterest' || (c.service === 'tiktok' && c.name === TIKTOK_HANDLE));
    if (!ours.length) continue;
    const data = await gql(
      `query($i: PostsInput!) { posts(first: 50, input: $i) { edges { node {
         id channelService text externalLink sentAt metricsUpdatedAt metrics { type value } } } } }`,
      { i: { organizationId: org.id, filter: { channelIds: ours.map((c) => c.id), status: ['sent'] } } });
    found.push(...data.posts.edges.map((e) => e.node));
  }

  const existing = { tiktok: await findPosts(env, 'tiktok'), pinterest: await findPosts(env, 'pinterest') };
  const statements = [];
  let posts = 0;
  let withNumbers = 0;
  for (const node of found) {
    const platform = node.channelService;
    const native = node.externalLink?.match(platform === 'pinterest' ? /\/pin\/(\d+)/ : /\/(?:video|photo)\/(\d+)/)?.[1];
    if (!native) continue;
    const id = postIdFor(existing[platform], platform, [native, node.id]);
    posts += 1;
    statements.push(savePost(env, {
      id, platform, url: node.externalLink, external_id: native, title: firstLine(node.text), published_at: iso(node.sentAt),
    }));
    // Before its first sync Buffer shows zeros that nobody measured; ignore those.
    if (!node.metricsUpdatedAt || Date.parse(node.metricsUpdatedAt) <= Date.parse(node.sentAt)) continue;
    const got = Object.fromEntries((node.metrics || []).map((m) => [m.type, num(m.value)]));
    const saved = saveMetrics(env, id, date, {
      views: got.views ?? got.impressions, likes: got.reactions, comments: got.comments,
      shares: got.shares, saves: got.saves, clicks: got.clicks,
    });
    if (saved) {
      statements.push(saved);
      withNumbers += 1;
    }
  }
  await write(env, statements);
  return `Found ${posts} published posts; Buffer had fresh numbers for ${withNumbers} of them.`;
}

// ---------- TikTok ----------

async function tiktok(ctx) {
  const { env, date } = ctx;
  if (!env.TREG_RESEARCH_TOKEN) throw new Error('not set up: TREG_RESEARCH_TOKEN is missing');
  const read = async (price, endpoint, input) => {
    const body = await paid(ctx, price, endpoint, { method: 'POST', body: JSON.stringify(input) });
    return body?.rows ?? [];
  };
  const notes = [];
  const problems = [];
  const statements = [];

  try {
    const me = (await read(PRICE.profile, 'crawl4ai.tiktok.user.profile', { username: TIKTOK_HANDLE }))[0];
    const saved = me && saveAccount(env, 'tiktok', date, { followers: num(me.followers), likes: num(me.likes) });
    if (!saved) throw new Error('returned no account numbers');
    statements.push(saved);
    notes.push(`${num(me.followers)} followers`);
  } catch (error) {
    problems.push(`account: ${error.message}`);
  }

  try {
    const videos = await read(PRICE.videos, 'crawl4ai.tiktok.user.videos', { account: TIKTOK_HANDLE, limit: 30 });
    if (!videos.length) throw new Error('returned no videos');
    const existing = await findPosts(env, 'tiktok');
    for (const v of videos) {
      if (!v.post_id || (v.author?.username && v.author.username !== TIKTOK_HANDLE)) continue;
      const id = postIdFor(existing, 'tiktok', [String(v.post_id)]);
      const s = v.stats || {};
      statements.push(
        savePost(env, {
          id, platform: 'tiktok', url: v.url, external_id: String(v.post_id), title: firstLine(v.description), published_at: iso(v.created_at),
        }),
        saveMetrics(env, id, date, {
          views: num(s.plays), likes: num(s.likes), comments: num(s.comments), shares: num(s.shares), saves: num(s.saves),
        }),
      );
    }
    notes.push(`${videos.length} videos read`);
  } catch (error) {
    problems.push(`videos: ${error.message}`);
  }

  await write(env, statements);
  if (!notes.length) throw new Error(problems.join('; '));
  return [...notes, ...problems].join('; ');
}

// ---------- Pinterest (public pin page) ----------

async function pinterest(ctx) {
  const { env, date } = ctx;
  if (!env.TREG_RESEARCH_TOKEN) throw new Error('not set up: TREG_RESEARCH_TOKEN is missing');
  const pins = (await findPosts(env, 'pinterest'))
    .map((p) => ({ id: p.id, at: p.published_at || '', pin: (p.url?.match(/\/pin\/(\d+)/) || p.external_id?.match(/^(\d+)$/))?.[1] }))
    .filter((p) => p.pin)
    .sort((a, b) => b.at.localeCompare(a.at));
  if (!pins.length) return 'No pins to check yet.';

  const statements = [];
  const problems = [];
  let read = 0;
  let followersSaved = false;
  for (const p of pins) {
    if (ctx.spend + PRICE.pin > SPEND_CAP_USD) break;
    try {
      const url = `https://www.pinterest.com/pin/${p.pin}/`;
      const pin = await paid(ctx, PRICE.pin, `scrapecreators.x.v1-pinterest-pin?url=${encodeURIComponent(url)}`);
      const saved = saveMetrics(env, p.id, date, {
        likes: num(pin.totalReactionCount),
        comments: num(pin.aggregatedPinData?.commentCount),
        shares: num(pin.shareCount),
        saves: num(pin.aggregatedPinData?.aggregatedStats?.saves),
      });
      if (!saved) throw new Error('returned no numbers');
      statements.push(saved);
      read += 1;
      const followers = num(pin.pinner?.followerCount);
      if (!followersSaved && followers !== null) {
        statements.push(saveAccount(env, 'pinterest', date, { followers }));
        followersSaved = true;
      }
    } catch (error) {
      problems.push(error.message);
    }
  }
  await write(env, statements);
  if (!read) throw new Error(problems[0] || 'no pin could be read');
  return `${read} of ${pins.length} pins read${problems.length ? `; ${problems.length} failed: ${problems[0]}` : ''}`;
}

// ---------- Facebook Page (our own connection, read only) ----------

async function facebook(ctx) {
  const { env, date } = ctx;
  if (!env.TREG_PUBLISH_TOKEN) throw new Error('not set up: TREG_PUBLISH_TOKEN is missing');
  // GET only. This key can also publish, so no other method is ever used with it.
  const graph = async (path) => (await request(`${TREG}facebook/${path}`, {
    method: 'GET',
    headers: { 'X-Treg-Token': env.TREG_PUBLISH_TOKEN, 'X-Treg-Org': FB_ORG },
  })).body;
  const notes = [];
  const problems = [];
  const statements = [];

  try {
    const page = await graph(`${FB_PAGE}?fields=followers_count`);
    const saved = saveAccount(env, 'facebook', date, { followers: num(page.followers_count) });
    if (!saved) throw new Error('returned no follower number');
    statements.push(saved);
    notes.push(`${page.followers_count} followers`);
  } catch (error) {
    problems.push(`Page: ${error.message}`);
  }

  try {
    const views = await graph(`${FB_PAGE}/insights?metric=page_media_view&period=day`);
    for (const v of views.data?.[0]?.values ?? []) {
      // end_time closes the day it measures, so the numbers belong to the day before.
      const end = Date.parse(v.end_time);
      if (!Number.isNaN(end)) statements.push(saveAccount(env, 'facebook', day(new Date(end - 86400000)), { views: num(v.value) }));
    }
  } catch (error) {
    problems.push(`Page views: ${error.message}`);
  }

  try {
    // Asking for like or comment counts on the post itself is refused, so those come from insights.
    const list = await graph(`${FB_PAGE}/posts?fields=id,message,created_time,permalink_url,shares&since=${FB_SINCE}&limit=25`);
    const existing = await findPosts(env, 'facebook');
    let read = 0;
    let failed = '';
    for (const post of (list.data ?? []).filter((p) => p.message).slice(0, 15)) {
      const id = postIdFor(existing, 'facebook', [post.id, post.id.split('_')[1]]);
      statements.push(savePost(env, {
        id, platform: 'facebook', url: post.permalink_url, external_id: post.id, title: firstLine(post.message), published_at: iso(post.created_time),
      }));
      const m = { shares: num(post.shares?.count) };
      try {
        const insights = await graph(
          `${post.id}/insights?metric=post_media_view,post_clicks,post_reactions_by_type_total,post_activity_by_action_type&period=lifetime`);
        const got = Object.fromEntries((insights.data ?? []).map((d) => [d.name, d.values?.[0]?.value]));
        m.views = num(got.post_media_view);
        m.clicks = num(got.post_clicks);
        // Facebook answers {} when there are none yet.
        const reactions = got.post_reactions_by_type_total;
        if (reactions) m.likes = Object.values(reactions).reduce((a, b) => a + b, 0);
        const activity = got.post_activity_by_action_type;
        if (activity) {
          m.comments = num(activity.comment ?? 0);
          m.shares = num(activity.share ?? post.shares?.count ?? 0);
        }
        read += 1;
      } catch (error) {
        failed = error.message;
      }
      statements.push(saveMetrics(env, id, date, m));
    }
    notes.push(`numbers for ${read} posts`);
    if (failed) problems.push(`some post numbers: ${failed}`);
  } catch (error) {
    problems.push(`posts: ${error.message}`);
  }

  await write(env, statements);
  if (!notes.length) throw new Error(problems.join('; '));
  return [...notes, ...problems].join('; ');
}

// ---------- simple to-do rules ----------

function saveAction(env, id, date, text, why, platform, reopen = false) {
  return env.DB.prepare(
    `INSERT INTO actions (id, date, text, why, platform, status) VALUES (?1, ?2, ?3, ?4, ?5, 'open')
     ON CONFLICT(id) DO UPDATE SET date = excluded.date, text = excluded.text, why = excluded.why${reopen ? ", status = 'open'" : ''}`,
  ).bind(id, date, text, why, platform);
}

const closeAction = (env, like, keep = '') =>
  env.DB.prepare("UPDATE actions SET status = 'done' WHERE id LIKE ?1 AND id <> ?2 AND status = 'open'").bind(like, keep);

async function writeActions(env, date, results) {
  const statements = [];

  for (const r of results) {
    const id = `collector:broken:${r.source}`;
    if (r.ok) statements.push(closeAction(env, id));
    else {
      statements.push(saveAction(env, id, date, `Fix the ${NAMES[r.source]} numbers: they could not be read today.`,
        r.detail, r.source === 'buffer' ? null : r.source, true));
    }
  }

  const installs = await env.DB.prepare('SELECT MAX(date) AS last FROM installs').first();
  if (!installs?.last || daysBetween(installs.last, date) >= 7) {
    const id = `collector:installs:${installs?.last || 'never'}`;
    statements.push(saveAction(env, id, date, 'Type in your install numbers from Play Console.',
      installs?.last ? `The last numbers are from ${installs.last}.` : 'No install numbers have been added yet, so growth cannot be seen.', null));
    statements.push(closeAction(env, 'collector:installs:%', id));
  } else statements.push(closeAction(env, 'collector:installs:%'));

  const { results: posts } = await env.DB.prepare(
    `SELECT p.id, p.platform, p.title, p.published_at, m.views FROM posts p
     LEFT JOIN post_metrics m ON m.post_id = p.id AND m.date = (SELECT MAX(date) FROM post_metrics WHERE post_id = p.id)
     WHERE p.status = 'live' AND p.published_at IS NOT NULL ORDER BY p.published_at DESC`).all();

  for (const platform of new Set(posts.map((p) => p.platform))) {
    const name = NAMES[platform] || platform;
    const mine = posts.filter((p) => p.platform === platform);

    const last = mine[0].published_at.slice(0, 10);
    const quiet = daysBetween(last, date);
    const quietId = `collector:quiet:${platform}:${last}`;
    if (quiet >= 2) {
      statements.push(saveAction(env, quietId, date, `Post something new on ${name} today.`,
        `The last ${name} post was ${quiet} days ago.`, platform));
      statements.push(closeAction(env, `collector:quiet:${platform}:%`, quietId));
    } else statements.push(closeAction(env, `collector:quiet:${platform}:%`));

    // Judge a post only after it has had three days.
    const judged = mine.filter((p) => p.views !== null && daysBetween(p.published_at.slice(0, 10), date) >= 3);
    const flop = judged.find((p) => p.views < 10 && daysBetween(p.published_at.slice(0, 10), date) <= 14);
    if (flop) {
      statements.push(saveAction(env, `collector:low:${flop.id}`, date, `Try a different opening line on ${name}.`,
        `"${flop.title || 'A recent post'}" has ${flop.views} views after three days or more.`, platform));
    }
    if (judged.length >= 3) {
      const views = judged.map((p) => p.views).sort((a, b) => a - b);
      const middle = views[Math.floor(views.length / 2)];
      const best = judged.reduce((a, b) => (b.views > a.views ? b : a));
      if (best.views >= 100 && best.views >= middle * 2) {
        statements.push(saveAction(env, `collector:winner:${best.id}`, date, `Make another post like your best one on ${name}.`,
          `"${best.title || 'One post'}" has ${best.views} views; a typical one has ${middle}.`, platform));
      }
    }
  }
  await write(env, statements);
}

// ---------- run ----------

export async function collect(env) {
  const ctx = { env, date: day(), spend: 0 };
  const results = [];
  const secrets = [env.TREG_RESEARCH_TOKEN, env.TREG_PUBLISH_TOKEN, env.BUFFER_API_TOKEN].filter(Boolean);
  const clean = (text) => secrets.reduce((t, s) => t.split(s).join('[hidden]'), String(text)).slice(0, 300);

  // Order matters: Buffer finds new posts first, then the live lookups overwrite its older numbers.
  for (const [source, job] of Object.entries({ buffer, tiktok, pinterest, facebook })) {
    try {
      results.push({ source, ok: true, detail: clean(await job(ctx)) });
    } catch (error) {
      results.push({ source, ok: false, detail: clean(error?.message || 'failed') });
    }
  }

  try {
    await writeActions(env, ctx.date, results);
  } catch (error) {
    results.push({ source: 'actions', ok: false, detail: clean(error?.message) });
  }

  const good = results.filter((r) => r.ok).length;
  try {
    await env.DB.prepare(
      'INSERT INTO agent_runs (id, agent, date, status, summary, findings, spend_usd, spend_credits) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0)',
    ).bind(
      `collector:${new Date().toISOString()}`, 'collector', ctx.date,
      good === results.length ? 'ok' : good ? 'partial' : 'failed',
      `Read the latest numbers: ${good} of ${results.length} sources worked.`,
      results.map((r) => `${NAMES[r.source] || r.source}: ${r.ok ? '' : 'FAILED, '}${r.detail}`).join('\n'),
      Math.round(ctx.spend * 1e6) / 1e6,
    ).run();
  } catch (error) {
    results.push({ source: 'run log', ok: false, detail: clean(error?.message) });
  }

  return { ok: good > 0, results };
}

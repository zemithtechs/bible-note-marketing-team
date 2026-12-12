import { h, link, safeUrl, num, short, signed, has, day, todayLocal, platformName, badge, card, empty, stat, pageHead, toast, api, items } from './dom.js';
import { lineChart, barList } from './charts.js';
import { markdown } from './markdown.js';

const VERDICTS = {
  growing: ['good', '▲ Growing', 'Keep going. Make more posts like your best one.'],
  flat: ['warn', '► Flat', 'Try a new first line on the next few posts.'],
  falling: ['bad', '▼ Falling', 'Compare your recent posts with your best one and change the opening.'],
  'not enough data': ['', 'Too early to tell', 'Keep posting. A verdict needs more days of numbers.'],
};
const verdictOf = (p) => VERDICTS[p.verdict] || VERDICTS['not enough data'];
const verdictBadge = (p) => badge(verdictOf(p)[1], verdictOf(p)[0]);

// The API gives a share of views (0.05 means 5%).
const rateValue = (r) => has(r) ? Number(r) * 100 : null;
const rate = (r) => has(r) ? rateValue(r).toFixed(1) + '%' : '—';

const metricsOf = (p) => ({ ...p, ...(p.latest || {}), ...(p.metrics || {}) });
const byDateDesc = (key) => (a, b) => String(b[key] || '').localeCompare(String(a[key] || ''));

function focusPlatform(platforms) {
  const order = { falling: 0, flat: 1 };
  const eng = (p) => rateValue(p.engagement_rate) ?? Infinity;
  const weak = platforms.filter((p) => p.verdict in order)
    .sort((a, b) => order[a.verdict] - order[b.verdict] || eng(a) - eng(b));
  if (weak.length) {
    const p = weak[0];
    return { tone: p.verdict === 'falling' ? 'bad' : 'warn', title: `Work on ${platformName(p.platform)} first`,
      text: (p.verdict === 'falling' ? 'It is going down. ' : 'It has stopped moving. ') + verdictOf(p)[2] };
  }
  if (platforms.some((p) => p.verdict === 'growing')) {
    const rated = platforms.filter((p) => has(p.engagement_rate));
    const low = rated.length > 1 ? [...rated].sort((a, b) => eng(a) - eng(b))[0] : null;
    return { tone: 'good', title: 'Nothing is going down', text: low
      ? `To do better, work on ${platformName(low.platform)}: fewest people react there (${rate(low.engagement_rate)} of views).`
      : 'Keep the same rhythm and repeat what is working.' };
  }
  return { tone: '', title: 'Too early to say which one needs work', text: 'Keep posting. Verdicts appear after a few days of numbers.' };
}

function actionList(actions, rerender) {
  if (!actions.length) return empty('Nothing waiting for you', 'When the agents find something you should do, it shows here.');
  return h('ul', { class: 'list' }, actions.map((a) => {
    const done = a.status === 'done';
    const btn = h('button', { class: 'btn', type: 'button', onclick: async () => {
      btn.disabled = true;
      try {
        await api('/api/actions/' + encodeURIComponent(a.id), { method: 'PATCH', body: { status: done ? 'open' : 'done' } });
        toast(done ? 'Moved back to your list.' : 'Marked as done.');
        rerender();
      } catch (e) { toast(e.message); btn.disabled = false; }
    } }, done ? 'Undo' : 'Done');
    return h('li', { class: 'task' + (done ? ' done' : '') },
      h('div', null, h('b', null, a.text),
        a.why ? h('p', { class: 'muted small' }, 'Why: ' + a.why) : null,
        h('p', { class: 'muted small' }, [a.platform ? platformName(a.platform) : null, day(a.date)].filter(Boolean).join(' · '))),
      btn);
  }));
}

function installsCard(o) {
  const ins = o.installs || {};
  const goal = o.goal || 1000000;
  const series = [...(ins.series || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const title = 'Goal: ' + num(goal) + ' installs';
  if (!has(ins.latest_total) && !series.length) {
    return card(title, empty('No install numbers yet', 'Copy the number from Google Play Console and add it here. Then you can see progress.',
      h('a', { class: 'btn primary', href: '#/installs' }, 'Add install numbers')));
  }
  const pct = has(ins.latest_total) ? ins.latest_total / goal * 100 : null;
  const meter = h('div', { class: 'meter', role: 'img', 'aria-label': 'Progress to the goal' }, h('i'));
  meter.firstChild.style.width = Math.min(100, pct || 0) + '%';
  if (pct > 0) meter.firstChild.style.minWidth = '6px';
  const totals = series.filter((s) => has(s.total)).map((s) => ({ date: s.date, value: Number(s.total) }));
  const news = series.filter((s) => has(s.new_installs)).map((s) => ({ date: s.date, value: Number(s.new_installs) }));
  const pts = totals.length ? totals : news;
  return h('section', { class: 'card' },
    h('div', { class: 'title' }, h('h2', null, title), h('a', { class: 'btn', href: '#/installs' }, 'Add numbers')),
    h('div', { class: 'row between' },
      h('div', null, h('div', { class: 'hero' }, num(ins.latest_total)), h('p', { class: 'muted' }, 'installs so far')),
      h('div', { class: 'stat' }, h('b', null, signed(ins.new_7d)), h('span', null, 'new in the last 7 days'))),
    meter,
    h('p', { class: 'small muted' }, pct == null ? 'Add a total to see how far you are.'
      : `${pct > 0 && pct < 0.01 ? 'Less than 0.01' : pct.toFixed(pct < 1 ? 2 : 1)}% of the way. ${num(Math.max(0, goal - ins.latest_total))} to go.`),
    pts.length ? lineChart(pts, { label: totals.length ? 'Total installs' : 'New installs per day' }) : null);
}

const AGENTS = [
  ['market-researcher', 'Market researcher', 'Finds what people in the Bible niche search and watch, and which video styles are taking off.'],
  ['content-planner', 'Content planner', 'Turns research into a week of slideshows and verse posts.'],
  ['brief-writer', 'Brief writer', 'Writes the instructions creators follow.'],
  ['creator-scout', 'Creator scout', 'Finds creators and scores them for you to approve.'],
  ['media-maker', 'Media maker', 'Makes background music and sound effects.'],
  ['growth-analyst', 'Growth analyst', 'Reads the numbers and says what to repeat, drop or fix.'],
  ['collector', 'Number collector', 'Fetches views, likes and followers every day.'],
];
const agentName = (a) => (AGENTS.find((x) => x[0] === a) || [a, a])[1];

function statusBadge(s) {
  const t = String(s || '').toLowerCase();
  if (['ok', 'success', 'done', 'completed'].includes(t)) return badge('✓ Finished', 'good');
  if (['error', 'failed', 'fail'].includes(t)) return badge('✕ Failed', 'bad');
  if (['partial', 'warning', 'warn'].includes(t)) return badge('! Partly done', 'warn');
  return badge(s || 'Unknown');
}
function runItem(r, named = true) {
  return h('li', null,
    h('div', { class: 'row between' }, h('b', null, named ? agentName(r.agent) : day(r.date)), statusBadge(r.status)),
    named ? h('p', { class: 'muted small' }, day(r.date)) : null,
    r.summary ? h('p', null, r.summary) : null,
    r.findings ? h('details', null, h('summary', null, 'What it found'), markdown(r.findings, { breaks: true })) : null);
}

function postCard(p) {
  const m = metricsOf(p);
  const open = link(p.url, 'Open post', 'btn');
  const extra = [p.format, p.topic, p.sound ? 'Sound: ' + p.sound : null, p.status && p.status !== 'live' ? 'Status: ' + p.status : null].filter(Boolean).join(' · ');
  return h('article', { class: 'card stack' },
    h('div', { class: 'row between' }, badge(platformName(p.platform), 'info'),
      h('span', { class: 'muted small' }, day(p.published_at) || 'Date unknown')),
    h('div', null, h('h3', null, p.title || p.hook || 'Untitled post'),
      p.hook && p.title ? h('p', { class: 'small' }, 'First line: ' + p.hook) : null,
      extra ? h('p', { class: 'muted small' }, extra) : null),
    h('div', { class: 'stats' }, stat('Views', short(m.views)), stat('Likes', short(m.likes)), stat('Comments', short(m.comments)),
      stat('Shares', short(m.shares)), has(m.saves) ? stat('Saves', short(m.saves)) : null, has(m.clicks) ? stat('Link clicks', short(m.clicks)) : null),
    open ? h('div', null, open) : null);
}

async function today(rerender) {
  const o = await api('/api/overview');
  const actions = o.actions || [], platforms = o.platforms || [], t = o.totals_7d || {};
  const todo = actions.filter((a) => a.status !== 'done').length;
  const names = (v) => platforms.filter((p) => p.verdict === v).map((p) => platformName(p.platform)).join(' and ');
  const falling = names('falling'), flat = names('flat'), growing = names('growing');
  const news = [falling && `Going down: ${falling}.`, flat && `Not moving: ${flat}.`, growing && `Growing: ${growing}.`].filter(Boolean).join(' ')
    || 'Not enough numbers yet to judge your platforms.';
  const tone = falling ? 'bad' : flat || todo ? 'warn' : growing ? 'good' : '';

  const refresh = h('button', { class: 'btn', type: 'button', onclick: async () => {
    refresh.disabled = true; refresh.textContent = 'Updating…';
    try {
      const res = await api('/api/refresh', { method: 'POST', body: {} });
      const failed = (res.results || []).filter((r) => !r.ok).map((r) => platformName(r.source));
      toast(failed.length ? 'Updated, but these did not work: ' + failed.join(', ') : 'Numbers updated.');
      rerender();
    } catch (e) { toast(e.message); refresh.disabled = false; refresh.textContent = 'Update numbers now'; }
  } }, 'Update numbers now');

  return [
    pageHead('Today', o.updated_at ? 'Newest numbers: ' + (o.updated_at === todayLocal() ? 'today' : day(o.updated_at)) : 'No numbers collected yet', refresh),
    h('div', { class: 'stack' },
      h('div', { class: 'verdict ' + tone },
        h('strong', null, todo ? `You have ${todo} thing${todo === 1 ? '' : 's'} to do.` : 'Nothing on your to-do list.'), h('p', null, news)),
      h('div', { class: 'cols' },
        h('div', { class: 'stack' },
          card('What to do', actionList(actions, rerender)),
          installsCard(o)),
        h('div', { class: 'stack' },
          card('Your platforms', platforms.length ? [
            h('ul', { class: 'list' }, platforms.map((p) => h('li', { class: 'row between' },
              h('div', null, h('b', null, platformName(p.platform)), h('p', { class: 'muted small' }, `${num(p.followers)} followers · ${short(p.views)} views`)),
              verdictBadge(p)))),
            h('p', null, h('a', { href: '#/platforms' }, 'See growth and what to improve'))]
            : empty('No platform numbers yet', 'They appear after the first daily update.')),
          card('All posts, last 7 days', h('div', { class: 'stats' }, stat('Posts', short(t.posts)), stat('Views', short(t.views)), stat('Likes', short(t.likes)), stat('Comments', short(t.comments)), stat('Shares', short(t.shares)))),
          card('What your agents found', findings((o.runs || []).slice(0, 3)), h('p', null, h('a', { href: '#/team' }, 'See the whole team'))))),
      (o.best_posts || []).length ? [h('h2', null, 'Your best posts'), h('div', { class: 'grid' }, o.best_posts.slice(0, 3).map(postCard))] : null),
  ];
}

function findings(runs) {
  if (!runs.length) return empty('No agent has reported yet', 'After the agents run, what they found appears here.');
  return h('ul', { class: 'list' }, runs.map((r) => runItem(r)));
}

async function platformsView() {
  const o = await api('/api/overview');
  const list = o.platforms || [];
  const head = pageHead('Platforms', 'Where you are growing and where to put effort.');
  if (!list.length) return [head, empty('No platform numbers yet', 'They appear after the first daily update. You can start one from the Today screen.')];
  const focus = focusPlatform(list);
  const bars = (value, fmt) => {
    const rows = list.filter((p) => has(value(p))).map((p) => ({ label: platformName(p.platform), value: Number(value(p)) })).sort((a, b) => b.value - a.value);
    return rows.length ? barList(rows, fmt) : h('p', { class: 'muted' }, 'No numbers yet.');
  };
  return [head, h('div', { class: 'stack' },
    h('div', { class: 'verdict ' + focus.tone }, h('strong', null, focus.title), h('p', null, focus.text)),
    h('div', { class: 'grid' }, list.map((p) => h('article', { class: 'card stack' },
      h('div', { class: 'row between' }, h('h2', null, platformName(p.platform)), verdictBadge(p)),
      h('div', { class: 'stats' },
        stat('Followers', num(p.followers)), stat('Change in 7 days', signed(p.followers_change_7d)), stat('React after viewing', rate(p.engagement_rate))),
      h('div', { class: 'stats' }, stat('Posts', short(p.posts)), stat('Views', short(p.views)), stat('Likes', short(p.likes)), stat('Comments', short(p.comments)), stat('Shares', short(p.shares))),
      h('p', { class: 'small' }, h('b', null, 'What to do: '), verdictOf(p)[2])))),
    h('div', { class: 'cols' },
      card('Which gets the most views', bars((p) => p.views, short)),
      card('Where people react most', h('p', { class: 'muted small gap' }, 'Out of every 100 views, how many liked, commented or shared.'),
        bars((p) => rateValue(p.engagement_rate), (v) => v.toFixed(1) + '%'))))];
}

async function postsView() {
  const all = await items('/api/posts');
  const head = pageHead('Posts', 'Everything you have published, with the latest numbers.');
  if (!all.length) return [head, empty('No posts yet', 'Posts appear here after they are published and recorded.')];
  let platform = '', sort = 'new';
  const grid = h('div', { class: 'grid' });
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Choose platform' });
  const draw = () => {
    const rows = all.filter((p) => !platform || p.platform === platform)
      .sort(sort === 'new' ? byDateDesc('published_at') : (a, b) => (Number(metricsOf(b).views) || 0) - (Number(metricsOf(a).views) || 0));
    grid.replaceChildren(...rows.map(postCard));
    chips.replaceChildren(...['', ...new Set(all.map((p) => p.platform))].map((p) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(p === platform), onclick: () => { platform = p; draw(); } }, p ? platformName(p) : 'All')));
  };
  draw();
  const sorter = h('select', { class: 'auto', 'aria-label': 'Order', onchange: (e) => { sort = e.target.value; draw(); } },
    h('option', { value: 'new' }, 'Newest first'), h('option', { value: 'views' }, 'Most views first'));
  return [head, h('div', { class: 'row between gap' }, chips, sorter), grid];
}

function reader(title, meta, body, extra) {
  return h('li', null, h('b', null, title), meta ? h('p', { class: 'muted small' }, meta) : null, extra,
    body ? h('details', null, h('summary', null, 'Read it'), markdown(body)) : null);
}

async function worksView() {
  const [research, docs, o] = await Promise.all([items('/api/research'), items('/api/docs'), api('/api/overview')]);
  const best = o.best_posts || [];
  research.sort(byDateDesc('date'));
  let kind = '';
  const list = h('div');
  const chips = h('div', { class: 'chips' });
  const kinds = [...new Set(research.map((r) => r.kind))];
  const draw = () => {
    chips.replaceChildren(...(kinds.length > 1 ? ['', ...kinds] : []).map((k) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(k === kind), onclick: () => { kind = k; draw(); } }, k ? k[0].toUpperCase() + k.slice(1) : 'All')));
    list.replaceChildren(h('ul', { class: 'list' }, research.filter((r) => !kind || r.kind === kind)
      .map((r) => reader(r.title, [day(r.date), r.kind].filter(Boolean).join(' · '), r.body_md, r.summary ? h('p', null, r.summary) : null))));
  };
  draw();
  return [pageHead('What works', 'Your plan, and what the research says people watch.'), h('div', { class: 'stack' },
    card('Working for you now', best.length ? h('ul', { class: 'list' }, best.slice(0, 5).map((p) => {
      const m = metricsOf(p);
      return h('li', null, h('b', null, p.title || p.hook || 'Untitled post'),
        h('p', { class: 'muted small' }, [platformName(p.platform), p.format, short(m.views) + ' views'].filter(Boolean).join(' · ')), link(p.url, 'Open post'));
    })) : empty('No winners yet', 'Your best posts show here once there are numbers. Judge a post after 4 days, not the same day.')),
    h('div', { class: 'cols' },
      card('Research', research.length ? [chips, list] : empty('No research yet', 'The research agent saves its findings here.')),
      card('Strategy and plans', docs.length ? h('ul', { class: 'list' }, docs.map((d) => reader(d.title, d.updated_at ? 'Updated ' + day(d.updated_at) : '', d.body_md)))
        : empty('No plans synced yet', 'Strategy files appear here after the next sync.'))))];
}

async function copyText(text, done, fallback) {
  try { await navigator.clipboard.writeText(text); toast(done); }
  catch { if (fallback) fallback(); else toast('Could not copy. Select the text and copy it.'); }
}

async function soundsView() {
  const all = await items('/api/sounds');
  const head = pageHead('TikTok sounds', 'Most used first. Listen to a sound before you use it.');
  if (!all.length) return [head, empty('No sounds yet', 'The research agent adds popular Christian sounds here.')];
  all.sort((a, b) => (Number(b.uses) || 0) - (Number(a.uses) || 0));
  const list = h('ul', { class: 'list' });
  const draw = (q) => {
    const rows = all.filter((s) => `${s.title || ''} ${s.author || ''} ${s.note || ''}`.toLowerCase().includes(q.toLowerCase()));
    list.replaceChildren(...(rows.length ? rows.map((s) => {
      const url = safeUrl(s.url);
      return h('li', null, h('b', null, s.title || 'Untitled sound'),
        h('p', { class: 'muted small' }, [s.author, has(s.uses) ? short(s.uses) + ' videos use it' : null].filter(Boolean).join(' · ')),
        s.note ? h('p', { class: 'small' }, s.note) : null,
        url ? h('div', { class: 'row top' }, link(url, 'Open in TikTok', 'btn'),
          h('button', { class: 'btn', type: 'button', onclick: () => copyText(url, 'Link copied.', () => window.prompt('Copy this link:', url)) }, 'Copy link')) : null);
    }) : [h('li', { class: 'muted' }, 'No sound matches that.')]));
  };
  draw('');
  return [head, h('div', { class: 'stack' },
    h('input', { type: 'search', placeholder: 'Search by name or singer', 'aria-label': 'Search sounds', oninput: (e) => draw(e.target.value) }),
    h('section', { class: 'card' }, list))];
}

async function briefsView() {
  const all = await items('/api/briefs');
  const head = pageHead('Briefs', 'The instructions a creator gets before filming.');
  if (!all.length) return [head, empty('No briefs yet', 'The brief writer creates one once a video style is chosen to test.')];
  all.sort(byDateDesc('updated_at'));
  return [head, h('section', { class: 'card' }, h('ul', { class: 'list' }, all.map((b) => {
    const li = reader(b.title, [b.format, b.updated_at ? 'Updated ' + day(b.updated_at) : null].filter(Boolean).join(' · '), b.body_md);
    if (b.body_md) li.append(h('div', null, h('button', { class: 'btn', type: 'button', onclick: () => copyText(b.body_md, 'Brief copied.') }, 'Copy brief')));
    return li;
  })))];
}

async function teamView() {
  const runs = (await items('/api/runs')).sort(byDateDesc('date'));
  const extra = [...new Set(runs.map((r) => r.agent))].filter((a) => !AGENTS.some((x) => x[0] === a)).map((a) => [a, a, '']);
  return [pageHead('Team', 'Your agents, their jobs and what they did.'), h('div', { class: 'grid' }, [...AGENTS, ...extra].map(([id, name, job]) => {
    const mine = runs.filter((r) => r.agent === id);
    return h('article', { class: 'card stack' },
      h('div', null, h('h2', null, name), h('p', { class: 'muted small' }, job)),
      mine.length ? h('ul', { class: 'list' }, runItem(mine[0], false)) : h('p', { class: 'muted small' }, 'Has not reported yet.'),
      mine.length > 1 ? h('details', null, h('summary', null, `Earlier runs (${mine.length - 1})`), h('ul', { class: 'list' }, mine.slice(1, 10).map((r) => runItem(r, false)))) : null);
  }))];
}

const usd = (n) => '$' + (Number(n) || 0).toFixed(Number(n) && Math.abs(n) < 1 ? 3 : 2);

async function spendView() {
  const [o, runs] = await Promise.all([api('/api/overview'), items('/api/runs')]);
  const spend = o.spend_30d || {};
  const since = (days) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const recent = runs.filter((r) => String(r.date).slice(0, 10) >= since(30)).sort(byDateDesc('date'));
  const week = recent.filter((r) => String(r.date).slice(0, 10) > since(7)).reduce((s, r) => s + (Number(r.spend_credits) || 0), 0);
  const paid = recent.filter((r) => Number(r.spend_usd) || Number(r.spend_credits));
  return [pageHead('Spend', 'What the agents used in the last 30 days.'), h('div', { class: 'stack' },
    h('div', { class: 'cols' },
      card('Last 30 days', h('div', { class: 'stats' }, stat('Money', usd(spend.usd)), stat('Audio credits', num(spend.credits || 0)))),
      card('Audio credits, last 7 days', h('div', { class: 'stats' }, stat('Used', num(week)), stat('Weekly limit without asking', num(20000))),
        h('p', { class: 'top' }, week > 20000 ? badge('! Over the weekly limit', 'bad') : badge('✓ Within the limit', 'good')))),
    card('Where it went', paid.length ? h('div', { class: 'scroll' }, h('table', null,
      h('tr', null, h('th', null, 'Date'), h('th', null, 'Who'), h('th', { class: 'num' }, 'Money'), h('th', { class: 'num' }, 'Credits')),
      paid.map((r) => h('tr', null, h('td', null, day(r.date)), h('td', null, agentName(r.agent), r.summary ? h('div', { class: 'muted small' }, r.summary) : null),
        h('td', { class: 'num' }, usd(r.spend_usd)), h('td', { class: 'num' }, num(r.spend_credits || 0))))))
      : empty('Nothing spent', 'No agent run in the last 30 days recorded a cost.')),
    h('p', { class: 'muted small' }, 'This only counts what the agents recorded. Creator payments and ads are not included.'))];
}

async function installsView(rerender) {
  const o = await api('/api/overview');
  const series = [...((o.installs || {}).series || [])].sort(byDateDesc('date'));
  const msg = h('p', { class: 'msg bad', role: 'status' });
  const date = h('input', { type: 'date', required: true, value: todayLocal(), max: todayLocal() });
  const whole = () => h('input', { type: 'number', min: 0, step: 1, inputmode: 'numeric' });
  const total = whole(), fresh = whole();
  const note = h('input', { type: 'text', maxlength: 200 });
  const save = h('button', { class: 'btn primary', type: 'submit' }, 'Save');
  const form = h('form', { class: 'card stack', onsubmit: async (e) => {
    e.preventDefault();
    if (total.value === '' && fresh.value === '') { msg.textContent = 'Type the total installs or the new installs.'; return; }
    const body = { date: date.value };
    if (total.value !== '') body.total = Number(total.value);
    if (fresh.value !== '') body.new_installs = Number(fresh.value);
    if (note.value.trim()) body.note = note.value.trim();
    save.disabled = true; msg.textContent = '';
    try { await api('/api/installs', { method: 'POST', body }); toast('Saved.'); rerender(); }
    catch (err) { msg.textContent = err.message; save.disabled = false; }
  } },
    h('div', { class: 'formgrid' },
      h('label', { class: 'field' }, 'Date', date),
      h('label', { class: 'field' }, 'Total installs', total, h('small', null, 'All installs up to that date')),
      h('label', { class: 'field' }, 'New installs that day', fresh, h('small', null, 'Optional if you typed the total')),
      h('label', { class: 'field' }, 'Note', note, h('small', null, 'For example: posted 3 videos'))),
    msg, h('div', null, save));
  return [pageHead('Add installs', 'Open Google Play Console, find your install numbers, and copy them here.'), h('div', { class: 'stack' }, form,
    card('Saved so far', series.length ? h('div', { class: 'scroll' }, h('table', null,
      h('tr', null, h('th', null, 'Date'), h('th', { class: 'num' }, 'Total'), h('th', { class: 'num' }, 'New')),
      series.slice(0, 30).map((s) => h('tr', null, h('td', null, day(s.date)), h('td', { class: 'num' }, num(s.total)), h('td', { class: 'num' }, num(s.new_installs))))))
      : empty('Nothing saved yet', 'Your first number appears here.')))];
}

export const views = { today, platforms: platformsView, posts: postsView, works: worksView, sounds: soundsView, briefs: briefsView, team: teamView, spend: spendView, installs: installsView };

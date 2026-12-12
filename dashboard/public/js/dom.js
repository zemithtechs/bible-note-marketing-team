// Small DOM helpers. All text goes in through text nodes, never innerHTML.
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  if (tag === 'select' && attrs && attrs.value != null) el.value = attrs.value;
  return el;
}
export function add(el, kids) {
  for (const k of [kids].flat(Infinity)) {
    if (k == null || k === false || k === '') continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}
export function svg(tag, attrs, ...kids) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  return add(el, kids);
}

export function safeUrl(u) {
  if (typeof u !== 'string') return null;
  try {
    const x = new URL(u.trim());
    return x.protocol === 'http:' || x.protocol === 'https:' ? x.href : null;
  } catch { return null; }
}
export function link(url, text, cls) {
  const href = safeUrl(url);
  return href ? h('a', { href, target: '_blank', rel: 'noopener noreferrer', class: cls }, text) : null;
}

const isNum = (n) => n != null && n !== '' && Number.isFinite(Number(n));
export const num = (n) => isNum(n) ? Number(n).toLocaleString('en-US') : '—';
export const short = (n) => isNum(n)
  ? new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(n)) : '—';
export const signed = (n) => isNum(n) ? (Number(n) > 0 ? '+' : '') + num(n) : '—';
export const has = isNum;

export function day(s) {
  if (!s) return '';
  const d = new Date(/^\d{4}-\d\d-\d\d$/.test(s) ? s + 'T12:00:00' : s);
  return Number.isNaN(d.getTime()) ? String(s) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
export function todayLocal() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const NAMES = { tiktok: 'TikTok', facebook: 'Facebook', pinterest: 'Pinterest', instagram: 'Instagram', youtube: 'YouTube', buffer: 'Buffer' };
export const platformName = (p) => NAMES[String(p || '').toLowerCase()] || (p ? String(p) : 'General');

export function badge(text, tone) { return h('span', { class: 'badge ' + (tone || '') }, text); }
export function card(title, ...kids) {
  return h('section', { class: 'card' }, title ? h('div', { class: 'title' }, h('h2', null, title)) : null, kids);
}
export function empty(title, text, action) {
  return h('div', { class: 'empty' }, h('b', null, title), text, action ? h('div', null, action) : null);
}
export function stat(label, value) { return h('div', { class: 'stat' }, h('b', null, value), h('span', null, label)); }
export function pageHead(title, sub, right) {
  return h('header', { class: 'head' }, h('div', null, h('h1', null, title), sub ? h('p', { class: 'sub' }, sub) : null), right);
}

let toastTimer;
export function toast(text) {
  const t = document.getElementById('toast');
  t.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.textContent = ''; }, 4500);
}

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method, credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw new Error('No internet connection. Check it and try again.'); }
  if (res.status === 401) { location.replace('/login'); throw new Error('Please log in again.'); }
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok || data === null) {
    const err = new Error((data && (data.error || data.detail)) || `Something went wrong (code ${res.status}). Try again.`);
    err.status = res.status;
    throw err;
  }
  return data;
}
export const items = async (path) => (await api(path)).items || [];

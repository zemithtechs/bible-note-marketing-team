import { h, svg, pageHead, empty, api, toast } from './dom.js';
import { views } from './views.js';
import { creatorsView } from './creators.js';

views.creators = creatorsView;

const PAGES = [
  ['today', 'Today', 'M3 11l9-8 9 8M5 10v10h14V10'],
  ['platforms', 'Platforms', 'M4 20V11M12 20V4M20 20v-6'],
  ['posts', 'Posts', 'M4 4h16v16H4zM4 9h16M9 9v11'],
  ['works', 'What works', 'M9 18h6M10 21h4M12 3a6 6 0 00-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0012 3z'],
  ['sounds', 'Sounds', 'M9 18V5l11-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zM20 16a3 3 0 11-6 0 3 3 0 016 0z'],
  ['creators', 'Creators', 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M16 4a4 4 0 010 7M18 15a7 7 0 014 6'],
  ['briefs', 'Briefs', 'M6 3h9l4 4v14H6zM9 12h7M9 16h7'],
  ['team', 'Team', 'M5 8h14v11H5zM12 8V4M9 13h.01M15 13h.01'],
  ['spend', 'Spend', 'M3 6h18v12H3zM12 9a3 3 0 100 6 3 3 0 000-6z'],
  ['installs', 'Add installs', 'M12 5v14M5 12h14'],
];
const TABS = ['today', 'platforms', 'creators', 'installs'];

const icon = (d) => svg('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, svg('path', { d }));
const route = () => { const r = location.hash.replace(/^#\//, ''); return PAGES.some((p) => p[0] === r) ? r : 'today'; };
const navLink = ([id, name, d], cls, here) => h('a', { class: cls, href: '#/' + id, 'aria-current': id === here ? 'page' : null }, icon(d), h('span', null, name));

const main = document.getElementById('main');
const sheet = document.getElementById('sheet');

async function logout() {
  try { await api('/api/logout', { method: 'POST', body: {} }); location.replace('/login'); }
  catch (e) { toast(e.message); }
}

function drawNav(here) {
  document.getElementById('sidenav').replaceChildren(...PAGES.map((p) => navLink(p, 'navlink', here)));
  const more = h('button', { class: 'tab', type: 'button', 'aria-current': TABS.includes(here) ? null : 'page', onclick: () => sheet.showModal() },
    icon('M5 12h.01M12 12h.01M19 12h.01'), h('span', null, 'More'));
  document.getElementById('tabbar').replaceChildren(...TABS.map((id) => navLink(PAGES.find((p) => p[0] === id), 'tab', here)), more);
  sheet.replaceChildren(...PAGES.filter((p) => !TABS.includes(p[0])).map((p) => navLink(p, 'navlink', here)),
    h('button', { class: 'btn', type: 'button', onclick: logout }, 'Log out'));
}

let turn = 0;
// keep=true redraws the same screen after a change without jumping to the top.
async function render(keep) {
  const mine = ++turn, here = route(), y = window.scrollY;
  if (sheet.open) sheet.close();
  drawNav(here);
  if (!keep) main.replaceChildren(h('p', { class: 'muted', role: 'status' }, 'Loading…'));
  let nodes;
  try {
    nodes = await views[here](() => render(true));
  } catch (e) {
    nodes = [pageHead(PAGES.find((p) => p[0] === here)[1]),
      empty('This screen could not load', e.message, h('button', { class: 'btn primary', type: 'button', onclick: () => render() }, 'Try again'))];
  }
  if (mine !== turn) return;
  main.replaceChildren(...nodes.flat().filter(Boolean));
  window.scrollTo(0, keep ? y : 0);
}

document.querySelector('[data-logout]').addEventListener('click', logout);
document.querySelector('.skip').addEventListener('click', (e) => { e.preventDefault(); main.focus(); });
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
window.addEventListener('hashchange', () => render());
render();

import { h, svg, num, short, day } from './dom.js';

function niceMax(v) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 4, 5, 8, 10].map((m) => m * p).find((m) => m >= v);
}
const DAY = 86400000;

// One-series line over real dates, with a touch/mouse/keyboard readout.
export function lineChart(points, { label }) {
  const box = h('div', { class: 'chart' });
  const tip = h('div', { class: 'tip' });
  tip.hidden = true;
  const height = 170, left = 40, right = 10, top = 10, bottom = 22;
  const times = points.map((p) => Date.parse(p.date + 'T00:00:00Z'));
  const max = niceMax(Math.max(...points.map((p) => p.value)));
  let drawn = 0;

  function draw() {
    const width = Math.round(box.clientWidth);
    if (!width || width === drawn) return;
    drawn = width;
    const span = Math.max(times[times.length - 1] - times[0], DAY);
    const x = (i) => points.length === 1 ? (left + width - right) / 2 : left + (times[i] - times[0]) / span * (width - left - right);
    const y = (v) => top + (1 - v / max) * (height - top - bottom);
    const root = svg('svg', { viewBox: `0 0 ${width} ${height}`, height, role: 'img', 'aria-label': label, tabindex: 0 });
    for (const f of [0, 0.5, 1]) {
      root.append(svg('line', { x1: left, x2: width - right, y1: y(max * f), y2: y(max * f), stroke: f ? '#efeee9' : '#c3c2b7' }));
      root.append(svg('text', { x: left - 6, y: y(max * f) + 4, 'text-anchor': 'end' }, short(max * f)));
    }
    const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.value)}`).join('');
    if (points.length > 1) {
      root.append(svg('path', { d: `${path}L${x(points.length - 1)},${y(0)}L${x(0)},${y(0)}Z`, fill: '#2a78d6', opacity: 0.1 }));
      root.append(svg('path', { d: path, fill: 'none', stroke: '#2a78d6', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
    }
    const dot = (i) => svg('circle', { cx: x(i), cy: y(points[i].value), r: 4.5, fill: '#2a78d6', stroke: '#fff', 'stroke-width': 2 });
    root.append(dot(points.length - 1));
    root.append(svg('text', { x: points.length > 1 ? x(0) : x(0), y: height - 5, 'text-anchor': points.length > 1 ? 'start' : 'middle' }, day(points[0].date)));
    if (points.length > 1) root.append(svg('text', { x: width - right, y: height - 5, 'text-anchor': 'end' }, day(points[points.length - 1].date)));

    const hair = svg('line', { y1: top, y2: y(0), stroke: '#8a8983', visibility: 'hidden' });
    const mark = dot(0);
    mark.setAttribute('visibility', 'hidden');
    root.append(hair, mark);
    let at = points.length - 1;
    const show = (i) => {
      at = i;
      hair.setAttribute('x1', x(i)); hair.setAttribute('x2', x(i));
      mark.setAttribute('cx', x(i)); mark.setAttribute('cy', y(points[i].value));
      hair.setAttribute('visibility', 'visible'); mark.setAttribute('visibility', 'visible');
      tip.textContent = `${day(points[i].date)}: ${num(points[i].value)}`;
      tip.hidden = false;
      tip.style.left = Math.min(Math.max(x(i), 70), width - 70) + 'px';
    };
    const hide = () => { tip.hidden = true; hair.setAttribute('visibility', 'hidden'); mark.setAttribute('visibility', 'hidden'); };
    const move = (e) => {
      const px = e.clientX - root.getBoundingClientRect().left;
      let best = 0;
      points.forEach((_, i) => { if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i; });
      show(best);
    };
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerdown', move);
    root.addEventListener('pointerleave', hide);
    root.addEventListener('focus', () => show(at));
    root.addEventListener('blur', hide);
    root.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      if (step) { e.preventDefault(); show(Math.min(points.length - 1, Math.max(0, at + step))); }
    });
    box.replaceChildren(root, tip);
  }
  new ResizeObserver(draw).observe(box);

  return h('div', null, box, h('details', null,
    h('summary', null, 'See the numbers as a list'),
    h('table', null, h('tr', null, h('th', null, 'Date'), h('th', { class: 'num' }, label)),
      [...points].reverse().map((p) => h('tr', null, h('td', null, day(p.date)), h('td', { class: 'num' }, num(p.value)))))));
}

// Horizontal bars, one colour, every value written beside its bar.
export function barList(rows, format = num) {
  const max = Math.max(...rows.map((r) => r.value), 0);
  return h('div', { class: 'bars' }, rows.map((r) => {
    const fill = h('i');
    fill.style.width = (max ? r.value / max * 100 : 0) + '%';
    if (!r.value) fill.style.minWidth = '0';
    return h('div', { class: 'bar', title: `${r.label}: ${format(r.value)}` },
      h('span', null, r.label), h('div', { class: 'track' }, fill), h('span', { class: 'val' }, format(r.value)));
  }));
}

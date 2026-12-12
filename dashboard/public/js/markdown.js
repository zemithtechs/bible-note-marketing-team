// Tiny safe Markdown: builds DOM nodes, so stored text can never become markup.
import { h, safeUrl } from './dom.js';

const INLINE = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|(https?:\/\/[^\s<>()|]+[^\s<>()|.,;:!?'"])/g;

function inline(text) {
  const out = [];
  let last = 0;
  for (const m of String(text).matchAll(INLINE)) {
    out.push(text.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1] !== undefined || m[5]) {
      const href = safeUrl(m[2] || m[5]);
      const label = m[1] !== undefined ? m[1] : m[5];
      out.push(href ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label) : label);
    } else if (m[3]) out.push(h('strong', null, m[3]));
    else out.push(h('code', null, m[4]));
  }
  out.push(text.slice(last));
  return out;
}

// breaks: keep single line breaks (agent notes are one item per line).
export function markdown(src, { breaks = false } = {}) {
  const root = h('div', { class: breaks ? 'md breaks' : 'md' });
  const lines = String(src || '').replace(/\r/g, '').split('\n');
  const starts = /^(#{1,6}\s|\s*([-*+]|\d+[.)])\s|\||```)/;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || /^(-{3,}|\*{3,})\s*$/.test(line)) { i++; continue; }
    if (line.startsWith('```')) {
      const code = [];
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++) code.push(lines[i]);
      i++;
      root.append(h('pre', null, code.join('\n')));
      continue;
    }
    const head = line.match(/^(#{1,6})\s+(.*)/);
    if (head) { root.append(h(head[1].length < 3 ? 'h3' : 'h4', null, inline(head[2]))); i++; continue; }
    if (line.startsWith('|')) {
      const rows = [];
      for (; i < lines.length && lines[i].startsWith('|'); i++) {
        if (/^\|[\s:|-]+$/.test(lines[i])) continue;
        rows.push(lines[i].replace(/^\||\|\s*$/g, '').split('|').map((c) => c.trim()));
      }
      root.append(h('div', { class: 'scroll' }, h('table', null,
        rows.map((r, n) => h('tr', null, r.map((c) => h(n ? 'td' : 'th', null, inline(c))))))));
      continue;
    }
    const li = line.match(/^\s*([-*+]|\d+[.)])\s+/);
    if (li) {
      const ordered = /\d/.test(li[1]);
      const list = h(ordered ? 'ol' : 'ul', ordered ? { start: parseInt(li[1], 10) } : null);
      while (i < lines.length) {
        const m = lines[i].match(/^\s*([-*+]|\d+[.)])\s+(.*)/);
        if (!m) break;
        let text = m[2];
        for (i++; i < lines.length && /^\s{2,}\S/.test(lines[i]) && !starts.test(lines[i].trim()); i++) text += ' ' + lines[i].trim();
        list.append(h('li', null, inline(text)));
      }
      root.append(list);
      continue;
    }
    const para = [line];
    for (i++; i < lines.length && lines[i].trim() && !starts.test(lines[i]); i++) para.push(lines[i]);
    root.append(h('p', null, inline(para.join(breaks ? '\n' : ' '))));
  }
  return root;
}

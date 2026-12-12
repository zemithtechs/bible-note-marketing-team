import { h, link, short, has, day, platformName, badge, empty, pageHead, toast, api, items } from './dom.js';

const STATUSES = [
  ['proposed', 'To review', 'info'], ['approved', 'Approved', 'good'], ['contacted', 'Emailed', 'warn'],
  ['replied', 'Replied', 'good'], ['hired', 'Hired', 'good'], ['rejected', 'Rejected', ''],
];
const label = (s) => STATUSES.find((x) => x[0] === s) || [s, s, ''];
const statusTag = (s) => badge(label(s)[1], label(s)[2]);
let filter = '';

export async function creatorsView(rerender) {
  const all = await items('/api/creators');
  const head = pageHead('Creators', 'Review people, write the email, then send it yourself. Nothing is sent without you.');
  if (!all.length) return [head, empty('No creator leads yet', 'The creator scout adds people here for you to approve.')];
  all.sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0));
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Pipeline stage' });
  const grid = h('div', { class: 'grid' });
  const draw = () => {
    chips.replaceChildren(...[['', 'All'], ...STATUSES].map(([id, name]) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(id === filter), onclick: () => { filter = id; draw(); } },
      `${name} (${id ? all.filter((c) => c.status === id).length : all.length})`)));
    const rows = all.filter((c) => !filter || c.status === filter);
    grid.replaceChildren(...(rows.length ? rows.map((c) => h('article', { class: 'card stack' },
      h('div', { class: 'row between' }, h('h3', null, c.handle), statusTag(c.status)),
      h('p', { class: 'muted small' }, [platformName(c.platform), has(c.followers) ? short(c.followers) + ' followers' : null, has(c.avg_views) ? short(c.avg_views) + ' views usually' : null, has(c.score) ? 'score ' + c.score + ' out of 10' : null].filter(Boolean).join(' · ')),
      c.fit ? h('p', { class: 'small' }, 'Fit: ' + c.fit) : null,
      h('p', { class: 'small muted' }, c.contacted_at ? 'Emailed ' + day(c.contacted_at) : c.email ? 'Has an email address' : 'No email address'),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: () => openCreator(c, rerender) }, c.status === 'proposed' ? 'Review' : 'Open'), link(c.url, 'See profile', 'btn'))))
      : [empty('Nobody at this stage', 'Choose another stage above.')]));
  };
  draw();
  return [head, chips, grid];
}

function openCreator(creator, rerender) {
  let saved = { ...creator };
  let changed = false, busy = false;
  const dlg = h('dialog', { class: 'modal', 'aria-label': 'Creator ' + creator.handle });
  const msg = h('p', { class: 'msg', role: 'status' });
  const say = (text, tone = 'bad') => { msg.className = 'msg ' + tone; msg.textContent = text; };
  const update = () => refreshButtons();

  const email = h('input', { type: 'email', value: creator.email || '', autocomplete: 'off', oninput: update });
  const status = h('select', { value: creator.status, onchange: update }, STATUSES.map(([id, name]) => h('option', { value: id }, name)));
  const notes = h('textarea', { rows: 3, value: creator.notes || '', oninput: update });
  const subject = h('input', { type: 'text', value: creator.draft_subject || '', maxlength: 200, oninput: update });
  const body = h('textarea', { rows: 9, value: creator.draft_body || '', oninput: update });
  const fields = { email, status, notes, draft_subject: subject, draft_body: body };
  // Compare with what the browser actually shows (it normalises line endings).
  const shown = Object.fromEntries(Object.entries(fields).map(([k, el]) => [k, el.value]));

  const diff = () => Object.fromEntries(Object.entries(fields)
    .filter(([k, el]) => el.value !== shown[k])
    .map(([k, el]) => [k, k === 'email' ? el.value.trim() : el.value]));
  const dirty = () => Object.keys(diff()).length > 0;

  async function save(extra = {}) {
    const patch = { ...diff(), ...extra };
    if (!Object.keys(patch).length) return true;
    busy = true; update();
    try {
      const res = await api('/api/creators/' + encodeURIComponent(creator.id), { method: 'PATCH', body: patch });
      saved = { ...saved, ...patch, ...res.item }; changed = true;
      if (patch.status) status.value = patch.status;
      for (const [k, el] of Object.entries(fields)) shown[k] = el.value;
      say('Saved.', 'good');
      return true;
    } catch (e) { say(e.message); return false; }
    finally { busy = false; update(); }
  }

  const saveBtn = h('button', { class: 'btn', type: 'button', onclick: () => save() }, 'Save changes');
  const approve = h('button', { class: 'btn primary', type: 'button', onclick: async () => { if (await save({ status: 'approved' })) say('Approved. You can now send the email.', 'good'); } }, 'Approve');
  const reject = h('button', { class: 'btn danger', type: 'button', onclick: async () => { if (await save({ status: 'rejected' })) say('Rejected.', 'good'); } }, 'Reject');
  const sendBtn = h('button', { class: 'btn primary', type: 'button', onclick: async () => { if (await save()) confirmStep(); } });
  const why = h('p', { class: 'small muted' });

  function blocker() {
    const wasEmailed = saved.status === 'contacted' || !!saved.contacted_at;
    if (!(wasEmailed ? ['approved', 'contacted', 'replied'] : ['approved']).includes(status.value)) return status.value === 'proposed' ? 'Approve this person before you can email them.' : 'Email can only be sent to someone marked Approved.';
    if (!email.value.trim()) return 'Add an email address to send. Or message them on their profile.';
    if (!email.checkValidity()) return 'That email address does not look right.';
    if (!subject.value.trim() || !body.value.trim()) return 'Write a subject and a message first.';
    return '';
  }
  function refreshButtons() {
    const reason = blocker();
    sendBtn.disabled = busy || !!reason;
    sendBtn.textContent = saved.status === 'contacted' || saved.contacted_at ? 'Send again…' : 'Check and send…';
    why.textContent = reason;
    saveBtn.disabled = busy || !dirty();
    approve.hidden = !['proposed', 'rejected'].includes(status.value);
    reject.hidden = !['proposed', 'approved'].includes(status.value);
    approve.disabled = reject.disabled = busy;
  }

  const editor = h('div', { class: 'body' },
    h('div', { class: 'row between' }, h('h2', null, creator.handle), h('button', { class: 'btn ghost', type: 'button', onclick: () => close() }, 'Close')),
    h('div', { class: 'row' }, badge(platformName(creator.platform), 'info'), link(creator.url, 'See profile'),
      h('span', { class: 'muted small' }, creator.added_at ? 'Found ' + day(creator.added_at) : '')),
    creator.fit ? h('p', null, h('b', null, 'Fit: '), creator.fit) : null,
    h('div', { class: 'formgrid' },
      h('label', { class: 'field' }, 'Email address', email),
      h('label', { class: 'field' }, 'Stage', status),
      h('label', { class: 'field wide' }, 'Your notes', notes),
      h('label', { class: 'field wide' }, 'Email subject', subject),
      h('label', { class: 'field wide' }, 'Email message', body)),
    msg, why,
    h('div', { class: 'row between' }, h('div', { class: 'row' }, saveBtn, approve, reject), sendBtn));

  function confirmStep() {
    // The server refuses a second email unless we say this is a resend.
    const again = saved.status === 'contacted' || !!saved.contacted_at;
    const out = h('p', { class: 'msg bad', role: 'status' });
    const back = h('button', { class: 'btn', type: 'button', onclick: () => { dlg.replaceChildren(editor); } }, 'Go back');
    const yes = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      busy = true; yes.disabled = back.disabled = true; yes.textContent = 'Sending…'; out.textContent = '';
      try {
        const payload = { subject: subject.value, body: body.value, confirm: true };
        if (again) payload.resend = true;
        await api(`/api/creators/${encodeURIComponent(creator.id)}/send`, { method: 'POST', body: payload });
        busy = false; changed = true; toast('Email sent to ' + saved.email); dlg.close();
      } catch (e) {
        // Stay disabled: a second press could send twice. Close and reopen to see the true stage.
        busy = false; changed = true; back.disabled = false; yes.textContent = 'Not sent';
        out.textContent = e.message + (e.status ? '' : ' Before you try again, close this and check whether this person shows as Emailed.');
      }
    } }, again ? 'Yes, send it again' : 'Yes, send this email now');
    dlg.replaceChildren(h('div', { class: 'body' },
      h('h2', null, again ? 'Send a second email?' : 'Send this email?'),
      again ? h('p', { class: 'verdict warn' }, 'You already emailed this person' + (saved.contacted_at ? ' on ' + day(saved.contacted_at) : '') + '.') : null,
      h('p', null, h('b', null, 'To: '), saved.email),
      h('p', null, h('b', null, 'Subject: '), subject.value),
      h('div', { class: 'preview' }, body.value),
      h('p', { class: 'small muted' }, 'A short line saying how to opt out is added at the end. One email, to this person only.'),
      out, h('div', { class: 'row between' }, back, yes)));
    back.focus();
  }

  function close() {
    if (busy) return;
    if (dirty() && !window.confirm('Close without saving your changes?')) return;
    dlg.close();
  }
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('close', () => { dlg.remove(); if (changed) rerender(); });
  dlg.append(editor);
  document.body.append(dlg);
  refreshButtons();
  dlg.showModal();
}

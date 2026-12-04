import { bus, all, get, save, remove, uid } from './core.js';
import { el, toast, attempt, nice, PLAN, offered, markdown } from './util.js';
import { btn, hint, head, dialog, fill, appNote } from './ui.js';
import { nav, openNote } from './nav.js';
import { addTask, editTask } from './tasks.js';
import { addNote } from './notes.js';
import { ask, stop, retry, live, conn, online, sharing, setSharing, statusLine, waitLine, moved, pcSeen } from './ai.js';
import { connectDialog } from './connect.js';
import { PROVIDERS } from './providers.js';
import { DO, actionsOf, confirmAct, skipAct } from './actions.js';

function linkDialog(q) {
  const search = el('input', { type: 'search', placeholder: 'Search notes and tasks', ariaLabel: 'Search' }), list = el('div', { className: 'picklist' });
  const draw = () => {
    const s = search.value.toLowerCase(), cur = get(q.id)?.links || [];
    const things = [...all('note').map(n => [n.id, n.title + '.txt']), ...all('task').filter(t => !t.done || cur.includes(t.id)).map(t => [t.id, 'Task: ' + t.title])].filter(x => x[1].toLowerCase().includes(s)).sort((a, b) => cur.includes(b[0]) - cur.includes(a[0]));
    list.replaceChildren(...things.slice(0, 100).map(([id, name]) => el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: cur.includes(id), onchange: attempt(async e => { const now = get(q.id); if (now) await save({ ...now, links: e.target.checked ? [...now.links, id] : now.links.filter(x => x !== id) }); }) }), el('span', { textContent: name }))));
    if (!things.length) list.append(hint('Nothing to link yet.'));
  };
  search.oninput = draw; draw();
  dialog('Link to', el('div', { className: 'stack' }, search, list), close => [btn('Done', close, 'primary')]);
}
const link = async (q, ids, more = {}) => { const now = get(q.id); if (now) await save({ ...now, ...more, links: [...(now.links || []), ...ids] }); };
export function answer(q) {
  const body = el('div', { className: 'a' }), text = live.has(q.id) ? live.get(q.id) : q.answer, clean = (text || '').replace(PLAN, '').replace(DO, '').trim(), acts = el('div', { className: 'acts' });
  if (clean) markdown(body, clean);
  if (live.has(q.id) || q.status === 'answering') { if (!clean) body.append(hint('Thinking. The first answer can take a few minutes while the AI loads.')); acts.append(btn('Stop', () => stop(q.id), 'plain')); }
  else if (q.status === 'pending') {
    body.append(hint(waitLine(q)));
    if (moved(q)) acts.append(btn('Send to ' + PROVIDERS[conn().provider].name, () => retry(q.id), 'plain'));
    acts.append(btn('Cancel', () => stop(q.id), 'plain'));
  } else {
    if (q.status === 'error') body.append(el('p', { className: 'error', textContent: q.error || 'Something went wrong.' }));
    if (q.status === 'stopped') body.append(hint('Stopped.'));
    const did = q.acts || [];
    if (did.length) body.append(el('ul', { className: 'didlist' }, did.map((x, i) => el('li', { className: x.ok ? 'ok' : x.ok === false ? 'bad' : 'wait' }, el('span', { textContent: x.text }), x.tap && btn('Do it', () => confirmAct(q, i), 'primary'), x.tap && btn('Skip', () => skipAct(q, i), 'plain')))));
    else if (q.status === 'done' && actionsOf(text).length) body.append(hint('The device you asked on carries out what was asked, while the answer is new.'));
    const tasks = offered(text);
    if (tasks.length) body.append(el('div', { className: 'offer' }, el('ul', {}, tasks.map(t => el('li', {}, t.title, ' ', el('small', { textContent: t.due ? nice(t.due) + (t.time ? ' ' + t.time : '') : '' })))),
      el('button', { type: 'button', className: 'primary', disabled: !!q.added, textContent: q.added ? 'Added to plan' : `Add ${tasks.length} task${tasks.length > 1 ? 's' : ''} to plan`, onclick: attempt(async e => { e.target.disabled = true; const ids = []; for (const t of tasks) ids.push((await addTask(t)).id); await link(q, ids, { added: true }); }) })));
    if (clean) acts.append(btn('Save as note', async () => { const n = await addNote(q.text.split('\n')[0].slice(0, 60), clean); await link(q, [n.id]); toast('Saved as ' + n.title + '.txt', 'Open', () => openNote(n.id)); }, 'plain'));
    acts.append(btn('Make task', async () => { const t = await addTask({ title: q.text.slice(0, 200) }); await link(q, [t.id]); toast('Added to plan', 'Edit', () => editTask(get(t.id))); }, 'plain'), btn('Link', () => linkDialog(q), 'plain'));
    if (q.status !== 'done') acts.append(btn('Try again', () => retry(q.id), 'plain'));
    acts.append(btn('Delete', async () => { const old = get(q.id); await remove(q.id); toast('Question deleted', 'Undo', attempt(() => save(old))); }, 'plain'));
  }
  const links = (q.links || []).map(get).filter(Boolean);
  if (links.length) body.append(el('div', { className: 'links left' }, el('small', { textContent: 'Linked:' }), links.map(x => (x.type === 'note' ? btn(x.title + '.txt', () => openNote(x.id), 'plain') : btn(x.title, () => editTask(x), 'plain')))));
  return el('div', { className: 'msg' }, el('p', { className: 'q', textContent: q.text }), body, acts);
}
export function askView(root) {
  const chat = el('div', { className: 'chat' }), input = el('textarea', { rows: 3, placeholder: 'Ask anything, or ask for a plan', ariaLabel: 'Your question' }), about = el('div'), share = el('input', { type: 'checkbox', checked: sharing(), onchange: () => setSharing(share.checked) }), status = el('p', { className: 'hint' }), shareText = el('span'), note = el('div');
  const older = el('select', { ariaLabel: 'Conversation', onchange: () => { nav.convo = older.value || uid(); update(); } });
  nav.convo ||= all('question').sort((a, b) => b.created - a.created)[0]?.convo || uid();
  if (nav.about) nav.convo = uid();
  const send = attempt(async text => { const links = nav.about ? [nav.about] : []; await ask({ text, convo: nav.convo, links, share: share.checked }); nav.about = null; input.value = ''; update(); chat.scrollTop = chat.scrollHeight; });
  function update() {
    const n = nav.about && get(nav.about);
    about.replaceChildren(...(n ? [el('p', { className: 'hint' }, `About ${n.title}.txt `, btn('Remove', () => { nav.about = null; update(); }, 'plain'))] : []));
    status.textContent = statusLine(); share.checked = sharing();
    note.replaceChildren(...[conn()?.provider === 'pc' && !pcSeen() && appNote('Your AI')].filter(Boolean));
    shareText.textContent = online() ? `Let ${PROVIDERS[conn().provider].name} read my dashboard` : 'Let it read my dashboard';
    const firsts = {}; for (const q of all('question').sort((a, b) => a.created - b.created)) firsts[q.convo] ??= q;
    const opts = Object.values(firsts).reverse().map(q => el('option', { value: q.convo, textContent: q.text.slice(0, 50) }));
    if (!firsts[nav.convo]) opts.unshift(el('option', { value: '', textContent: 'New conversation' }));
    if (document.activeElement !== older) { older.replaceChildren(...opts); older.value = firsts[nav.convo] ? nav.convo : ''; }
    const near = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 120, list = all('question').filter(q => q.convo === nav.convo).sort((a, b) => a.created - b.created);
    fill(chat, () => (list.length ? list.map(answer) : !conn() ? [el('div', { className: 'stack starts' }, el('h2', { textContent: 'Connect your AI' }), hint('Use one on your own computer for free, or an online service with your own key.'), btn('Connect an AI', () => connectDialog(), 'primary'))] : [hint('Ask general questions, or questions about what you’ve written.'), el('div', { className: 'stack starts' }, ['Plan my week', 'What should I do first today?', 'What should I watch or play next?', 'How is my spending this month?'].map(q => btn(q, () => send(q))))]));
    if (near) chat.scrollTop = chat.scrollHeight;
  }
  input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && innerWidth > 800) { e.preventDefault(); if (input.value.trim()) send(input.value.trim()); } };
  root.append(head('Ask', older, btn('New', () => { nav.convo = uid(); update(); input.focus(); })), chat, about,
    el('form', { className: 'askform', onsubmit: e => { e.preventDefault(); if (input.value.trim()) send(input.value.trim()); } }, input, el('div', { className: 'row between' }, el('label', { className: 'check' }, share, shareText), el('button', { className: 'primary', textContent: 'Ask' })), status, note));
  update(); chat.scrollTop = chat.scrollHeight;
  bus.addEventListener('sync', update); bus.addEventListener('openconvo', update);
  update.leave = () => { bus.removeEventListener('sync', update); bus.removeEventListener('openconvo', update); };
  return update;
}

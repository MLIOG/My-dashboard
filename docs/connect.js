// The step-by-step setup for connecting an AI to this account.
import { el, attempt, toast } from './util.js';
import { btn, hint, icon, field } from './ui.js';
import { PROVIDERS, isOnline, listModels, chat } from './providers.js';
import { conn, connect, onPC } from './ai.js';

const code = text => el('div', { className: 'cmd' }, el('code', { textContent: text }), btn('Copy', async e => { try { await navigator.clipboard.writeText(text); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Select and copy'; } }));
const out = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', textContent: text });
const steps = (...list) => el('ol', { className: 'steps' }, list.filter(Boolean).map(s => el('li', {}, s)));

function guide(id) {
  const p = PROVIDERS[id], mac = /Mac/.test(navigator.userAgent), win = /Windows/.test(navigator.userAgent), here = location.origin;
  if (id === 'pc') return steps(['Install ', out('https://nodejs.org', 'Node.js'), ' and ', out('https://ollama.com/download', 'Ollama'), ' on your PC.'], ['Download a model:', code('ollama pull qwen3.5:9b')], ['Get this project from ', out('https://github.com/MLIOG/My-dashboard', 'GitHub'), ' and run Start Dashboard.bat.'], 'Sign in and unlock it at http://localhost:4321. It answers while that page is open, for your phone too.');
  if (id === 'ollama') return steps(['Install ', out('https://ollama.com/download', 'Ollama'), ' on this computer.'], ['Download a model. This one suits a graphics card with 8 GB; try qwen3.5:4b for less:', code('ollama pull qwen3.5:9b')],
    !onPC && [`Let this site use it. ${win ? 'In PowerShell' : mac ? 'In Terminal' : 'Set this before Ollama starts'}:`, code(win ? `[Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS","${here}","User")` : mac ? `launchctl setenv OLLAMA_ORIGINS "${here}"` : `OLLAMA_ORIGINS="${here}"`), 'This replaces any sites you allowed before. Then quit Ollama completely and open it again.'],
    !onPC && 'If the browser asks to connect to this device or your local network, allow it. Chrome, Edge and Firefox on a computer work best.');
  if (id === 'lmstudio') return steps(['Install ', out('https://lmstudio.ai', 'LM Studio'), ' on this computer and download a model.'], 'In its Developer tab, turn on CORS in the server settings and start the server on port 1234.', !onPC && 'If the browser asks to connect to this device or your local network, allow it.');
  return steps([out(p.keys, `Create a ${p.name} key`), ' in your own account there.'], 'Set a spending limit there if it offers one. Usage is billed to your account.', 'Paste the key below.');
}

export function connectDialog() {
  const d = el('dialog', { className: 'wide', ariaLabel: 'Connect an AI' }), stop = new AbortController();
  d.addEventListener('close', () => { stop.abort(); d.remove(); });
  function pick() {
    const now = conn()?.provider;
    const tile = id => { const p = PROVIDERS[id], b = btn('', () => setup(id), 'addtile'); b.setAttribute('aria-pressed', id === now); b.append(icon(p.where === 'online' ? 'ask' : 'panel'), el('span', { className: 'grow' }, el('span', { textContent: p.name }), p.about && el('small', { textContent: p.about })), id === now ? el('small', { textContent: 'In use' }) : ''); return b; };
    const of = w => Object.keys(PROVIDERS).filter(k => PROVIDERS[k].where === w).map(tile);
    d.replaceChildren(el('h2', { textContent: 'Connect an AI' }), el('h3', { textContent: 'On your own computer' }), hint('Free and private. Questions stay between your devices and this dashboard’s encrypted storage.'), el('div', { className: 'addgrid two' }, of('local')), el('h3', { textContent: 'Online, with your own key' }), hint('Works on every device, including phones. Questions go to that company, and it may charge you.'), el('div', { className: 'addgrid' }, of('online')), el('div', { className: 'row end' }, btn('Cancel', () => d.close())));
  }
  function setup(id) {
    const p = PROVIDERS[id], web = isOnline(id), saved = conn()?.provider === id ? conn() : null, err = el('p', { className: 'error', role: 'alert' });
    const key = el('input', { type: 'password', autocomplete: 'off', spellcheck: false, ariaLabel: `${p.name} key`, placeholder: saved?.key ? 'Saved. Paste a new one to replace it' : 'Paste your key', maxLength: 400 });
    const model = el('input', { type: 'text', ariaLabel: 'Model', placeholder: 'Choose a model', autocomplete: 'off', spellcheck: false, value: saved?.model || '', maxLength: 120 }), names = el('datalist', { id: 'models' }); model.setAttribute('list', 'models');
    const cfg = () => ({ provider: id, key: web ? key.value.trim() || saved?.key || '' : '', model: model.value.trim() });
    const agree = el('input', { type: 'checkbox', id: 'agree' });
    const busy = (b, label, fn) => attempt(async () => { err.textContent = ''; b.disabled = true; const was = b.textContent; b.textContent = label; try { await fn(); } catch (e) { if (e.name !== 'AbortError') err.textContent = e.message; } finally { b.disabled = false; b.textContent = was; } });
    const load = el('button', { type: 'button', textContent: 'Find models' });
    load.onclick = busy(load, 'Looking…', async () => {
      const list = await listModels(cfg(), stop.signal);
      if (!list.length) throw new Error(`${p.name} has no models yet. Download one first.`);
      names.replaceChildren(...list.map(m => el('option', { value: m })));
      if (!list.includes(model.value)) model.value = web ? '' : list.find(m => /qwen/i.test(m)) || list[0];
      model.placeholder = `Choose from ${list.length} models`; model.focus();
    });
    const go = el('button', { type: 'button', className: 'primary', textContent: id === 'pc' ? 'Use this' : 'Test and connect' });
    go.onclick = busy(go, 'Testing…', async () => {
      const c = cfg();
      if (id !== 'pc') {
        if (web && !c.key) throw new Error('Paste your key first.');
        if (web && /\s/.test(c.key)) throw new Error('That key has spaces in it. Copy it again.');
        if (!c.model) throw new Error('Choose a model. Press Find models to see them.');
        if (web && !agree.checked) throw new Error(`Tick the box to send questions to ${p.name}.`);
        let got = ''; await chat(c, [{ role: 'user', content: 'Reply with the word OK.' }], stop.signal, t => { got += t; });
        if (!got.trim()) throw new Error('It connected, but no answer came back. Try another model.');
      }
      await connect(c); d.close(); toast(`Connected to ${p.name}`);
    });
    d.replaceChildren(el('h2', { textContent: p.name }), guide(id), ...[
      web && field('Key', key), id !== 'pc' && el('div', { className: 'stack tight' }, el('div', { className: 'row nowrap' }, model, load), names),
      web && el('label', { className: 'check' }, agree, el('span', { textContent: `Send my questions to ${p.name} under its terms. Some services may keep or learn from what’s sent, especially on free plans.` })),
      web && hint('The key is encrypted with your account and used straight from your device. Your dashboard stays private until you tick “Let it read my dashboard” in Ask.'),
      id !== 'pc' && hint('The test sends one short message.')].filter(Boolean), err, el('div', { className: 'row end' }, btn('Back', pick), btn('Cancel', () => d.close()), go));
  }
  pick(); document.body.append(d); d.showModal(); return d;
}

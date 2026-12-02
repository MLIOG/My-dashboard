// Runs the dashboard on this PC and passes questions to the local AI (Ollama). No packages needed.
const http = require('http');
const fs = require('fs');
const https = require('https');
const dns = require('dns');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');

const PORT = Number(process.env.PORT) || 4321;
const MODEL = process.env.DASH_MODEL || 'qwen3.5:9b';
const OLLAMA = 'http://127.0.0.1:11434'; // the AI, on this computer
const CONTEXT_TOKENS = 16384; // the model's working memory; lower this if answers are slow
const SITE = path.join(__dirname, 'docs');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > 500000) { reject(new Error('Too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

// Only models stored on this computer: Ollama's cloud models are never used.
async function pickModel(signal) {
  let data;
  try { data = await (await fetch(`${OLLAMA}/api/tags`, { signal })).json(); } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error('Ollama isn’t running. Open Ollama from the Start menu.');
  }
  const local = (data.models || []).filter(m => !m.remote_host && !m.remote_model && !/cloud$/i.test(m.name)).map(m => m.name);
  if (local.includes(MODEL)) return MODEL;
  const qwen = local.find(n => /^qwen/i.test(n));
  if (!process.env.DASH_MODEL && qwen) return qwen;
  throw new Error(`The local model isn’t downloaded yet. Run “ollama pull ${MODEL}” in PowerShell.`);
}
async function chat(req, res) {
  const { messages } = await readBody(req);
  if (!Array.isArray(messages) || !messages.length || messages.length > 50 || !messages.every(m => ['system', 'user', 'assistant'].includes(m?.role) && typeof m.content === 'string')) return json(res, 400, { error: 'Bad question' });
  const stop = new AbortController();
  res.on('close', () => stop.abort());
  const send = o => { if (!res.writableEnded && !res.destroyed) res.write(JSON.stringify(o) + '\n'); };
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
  try {
    const model = await pickModel(stop.signal);
    const r = await fetch(`${OLLAMA}/api/chat`, { method: 'POST', signal: stop.signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages: messages.map(m => ({ role: m.role, content: m.content })), stream: true, think: false, keep_alive: '10m', options: { num_ctx: CONTEXT_TOKENS, num_predict: 2048, temperature: 0.3 } }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Ollama returned an error (${r.status}).`);
    const decoder = new TextDecoder(); let buffer = '', done = false;
    for await (const chunk of r.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split('\n'); buffer = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const e = JSON.parse(line);
        if (e.error) throw new Error(e.error);
        if (e.message?.content) send({ delta: e.message.content });
        if (e.done) done = true;
      }
    }
    if (!done) throw new Error('The answer was cut off.');
    send({ done: true });
  } catch (e) {
    if (!stop.signal.aborted) send({ error: e.message === 'fetch failed' ? 'Lost contact with Ollama. Check that it is running.' : e.message });
  }
  res.end();
}

/* ----- Home Assistant on the home network ----- */
const HOME_ENTITY = /^(light|switch|fan|media_player|humidifier|input_boolean|scene|script)\.[a-z0-9_]{1,100}$/;
const home4 = new net.BlockList(), home6 = new net.BlockList();
for (const [a, n] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['127.0.0.0', 8], ['169.254.0.0', 16], ['100.64.0.0', 10]]) home4.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['fc00::', 7], ['fe80::', 10], ['::1', 128]]) home6.addSubnet(a, n, 'ipv6');
const atHome = a => (net.isIPv4(a) ? home4.check(a, 'ipv4') : net.isIPv6(a) ? home6.check(a.split('%')[0], 'ipv6') : false);
// The address is checked at the moment of connecting, so the token is never sent outside the home network.
const homeLookup = (host, opts, cb) => dns.lookup(host, { ...opts, all: true }, (e, list) => {
  if (e) return cb(e);
  const ok = list.filter(x => atHome(x.address)); if (!ok.length || ok.length !== list.length) return cb(Object.assign(new Error('outside'), { code: 'OUTSIDE' }));
  if (opts.all) cb(null, ok); else cb(null, ok[0].address, ok[0].family);
});
function homeRequest(base, token, method, p, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(p, base), host = u.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && !atHome(host)) return reject(Object.assign(new Error('outside'), { code: 'OUTSIDE' }));
    const r = (u.protocol === 'https:' ? https : http).request(u, { method, lookup: homeLookup, timeout: 10000, headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) } }, res => {
      const parts = []; let size = 0; res.on('data', c => { size += c.length; if (size > 2e7) r.destroy(new Error('big')); else parts.push(c); });
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(parts).toString('utf8') })); res.on('error', reject);
    });
    r.on('timeout', () => r.destroy(new Error('timeout'))); r.on('error', reject); r.end(body);
  });
}
async function smartHome(req, res) {
  const { url, token, what, entity } = await readBody(req);
  let u; try { u = new URL(url); } catch { return json(res, 400, { error: 'That address is not valid.' }); }
  if (!/^https?:$/.test(u.protocol) || typeof token !== 'string' || !/^[\x21-\x7e]{1,600}$/.test(token) || !['states', 'on', 'off'].includes(what)) return json(res, 400, { error: 'Bad request' });
  if (what !== 'states' && !HOME_ENTITY.test(entity || '')) return json(res, 400, { error: 'That device can’t be used here.' });
  try {
    const r = what === 'states' ? await homeRequest(u.origin, token, 'GET', '/api/states') : await homeRequest(u.origin, token, 'POST', `/api/services/${entity.split('.')[0]}/turn_${what}`, JSON.stringify({ entity_id: entity }));
    if (r.status === 401 || r.status === 403) return json(res, 502, { error: 'Home Assistant did not accept the token.' });
    if (r.status !== 200 && r.status !== 201) return json(res, 502, { error: 'Home Assistant could not do that.' });
    if (what !== 'states') return json(res, 200, {});
    const list = JSON.parse(r.text); if (!Array.isArray(list)) throw new Error('not home assistant');
    json(res, 200, list.filter(s => HOME_ENTITY.test(s?.entity_id || '')).map(s => ({ id: s.entity_id, name: String(s.attributes?.friendly_name || s.entity_id).slice(0, 100), state: String(s.state).slice(0, 50) })));
  } catch (e) {
    json(res, 502, { error: e.code === 'OUTSIDE' ? 'Only a Home Assistant on your home network can be used.' : ['ENOTFOUND', 'EAI_AGAIN'].includes(e.code) ? 'That address was not found on your network. Try its IP address.' : e instanceof SyntaxError || e.message === 'not home assistant' ? 'That address is not Home Assistant.' : 'Could not reach Home Assistant. Check that it’s on.' });
  }
}

/* ----- Steam: the key only ever goes to Steam ----- */
async function steamCall(key, p) {
  const r = await fetch('https://api.steampowered.com/' + p, { headers: { 'x-webapi-key': key }, redirect: 'error', signal: AbortSignal.timeout(20000) });
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error('Steam did not accept the key.'), { own: true });
  if (r.status === 429) throw Object.assign(new Error('Steam is busy. Try again later.'), { own: true });
  if (!r.ok) throw Object.assign(new Error('Steam could not do that right now.'), { own: true });
  return (await r.json()).response || {};
}
async function steam(req, res) {
  const { key, who, what } = await readBody(req);
  if (!/^[0-9a-f]{32}$/i.test(key || '') || typeof who !== 'string' || who.length > 200) return json(res, 400, { error: 'Bad request' });
  try {
    const m = who.trim().match(/^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/(id|profiles)\/([\w-]{2,64})\/?/i), name = m ? m[2] : who.trim();
    if (what === 'id') {
      if (/^7656119\d{10}$/.test(name)) return json(res, 200, { steamid: name });
      if (!/^[\w-]{2,64}$/.test(name)) return json(res, 400, { error: 'Enter your Steam profile link, or the 17-digit Steam ID.' });
      const d = await steamCall(key, 'ISteamUser/ResolveVanityURL/v1/?' + new URLSearchParams({ vanityurl: name }));
      return /^7656119\d{10}$/.test(d.steamid || '') ? json(res, 200, { steamid: d.steamid }) : json(res, 422, { error: 'That Steam profile was not found. Use the link from your profile page.' });
    }
    if (what !== 'games' || !/^7656119\d{10}$/.test(name)) return json(res, 400, { error: 'Bad request' });
    const d = await steamCall(key, 'IPlayerService/GetOwnedGames/v1/?' + new URLSearchParams({ steamid: name, include_appinfo: 'true', include_played_free_games: 'true' }));
    if (!Array.isArray(d.games)) return json(res, 502, { error: 'Steam shared no games. Set Game details to Public in your Steam privacy settings, then try again.' });
    json(res, 200, { games: d.games.filter(g => Number.isInteger(g.appid)).map(g => [g.appid, String(g.name || g.appid).slice(0, 150), g.playtime_forever | 0, g.playtime_2weeks | 0, g.rtime_last_played | 0]) });
  } catch (e) { json(res, 502, { error: e.own ? e.message : 'Could not reach Steam. Check the internet connection.' }); }
}

/* ----- PC control: a fixed list of actions, never anything typed ----- */
const KEY = n => `(New-Object -ComObject WScript.Shell).SendKeys([char]${n})`;
const PC = {
  playpause: ['powershell.exe', KEY(179)], next: ['powershell.exe', KEY(176)], prev: ['powershell.exe', KEY(177)],
  volup: ['powershell.exe', KEY(175)], voldown: ['powershell.exe', KEY(174)], mute: ['powershell.exe', KEY(173)],
  screenoff: ['powershell.exe', "(Add-Type -MemberDefinition '[DllImport(\"user32.dll\")] public static extern int SendMessage(int h, int m, int w, int l);' -Name W -Namespace D -PassThru)::SendMessage(0xffff, 0x0112, 0xF170, 2)"],
  lock: ['rundll32.exe', 'user32.dll,LockWorkStation'],
  sleep: ['powershell.exe', "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)"],
  shutdown: ['shutdown.exe', '/s /t 60 /c "Shutting down from your dashboard. Run shutdown /a to stop it."'], cancel: ['shutdown.exe', '/a']
};
function pcAction(req, res) {
  return readBody(req).then(({ action }) => {
    const a = Object.hasOwn(PC, action) && PC[action];
    if (!a) return json(res, 400, { error: 'That action isn’t available.' });
    if (process.platform !== 'win32') return json(res, 400, { error: 'PC control works on Windows only.' });
    if (process.env.DASH_PC_DRYRUN) { console.log('PC ACTION', action); return json(res, 200, {}); }
    const args = a[0] === 'powershell.exe' ? ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', a[1]] : a[0] === 'shutdown.exe' ? a[1].match(/"[^"]*"|\S+/g).map(x => x.replace(/^"|"$/g, '')) : [a[1]];
    spawn(a[0], args, { windowsHide: true, stdio: 'ignore', detached: action === 'sleep' }).on('error', () => {}).unref();
    json(res, 200, {});
  });
}
/* ----- Calendars: the PC fetches the private calendar address ----- */
async function calendarFeed(req, res) {
  const { url } = await readBody(req);
  let u; try { u = new URL(url); } catch { return json(res, 400, { error: 'That address is not valid.' }); }
  if (u.protocol !== 'https:' || u.username || u.password) return json(res, 400, { error: 'Paste the address that starts with https://' });
  try {
    const ips = await dns.promises.lookup(u.hostname, { all: true });
    if (!ips.length || ips.some(x => atHome(x.address))) return json(res, 400, { error: 'Only calendars on the internet can be added.' }); // never the home network
    const r = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(20000), headers: { Accept: 'text/calendar' } });
    if (r.status === 404 || r.status === 403 || r.status === 401) return json(res, 502, { error: 'The calendar refused. Copy the secret address again, or reset it.' });
    if (!r.ok) return json(res, 502, { error: 'The calendar could not be fetched right now.' });
    const text = await r.text(); if (text.length > 1e7) return json(res, 502, { error: 'That calendar is too big.' });
    json(res, 200, { text });
  } catch (e) { json(res, 502, { error: ['ENOTFOUND', 'EAI_AGAIN'].includes(e.code) ? 'That address was not found.' : 'Could not reach the calendar. Check the internet connection.' }); }
}

const hosts = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
const server = http.createServer(async (req, res) => {
  try {
    // Only this computer's own page may use the AI, so other websites can't.
    if (!hosts.includes(req.headers.host)) return json(res, 403, { error: 'Forbidden' });
    const p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    // Spotify only allows 127.0.0.1 as a return address; send its reply on to the usual page.
    if (p === '/spotify' && req.method === 'GET') { const q = new URL(req.url, 'http://localhost').searchParams, keep = new URLSearchParams(); for (const k of ['code', 'state', 'error']) if (q.has(k)) keep.set(k, q.get(k)); res.writeHead(302, { Location: `http://localhost:${PORT}/?${keep}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); return res.end(); }
    if (p.startsWith('/ai/') || p === '/home' || p === '/steam' || p === '/pc' || p === '/calendar') {
      const { origin } = req.headers, site = req.headers['sec-fetch-site'];
      if ((origin && origin !== `http://${req.headers.host}`) || (site && site !== 'same-origin')) return json(res, 403, { error: 'Forbidden' });
      const isJson = req.method === 'POST' && /^application\/json/.test(req.headers['content-type'] || '');
      if (p === '/pc' && isJson) return await pcAction(req, res);
      if (p === '/calendar' && isJson) return await calendarFeed(req, res);
      if (p === '/steam' && req.method === 'POST' && /^application\/json/.test(req.headers['content-type'] || '')) return await steam(req, res);
      if (p === '/home' && req.method === 'POST' && /^application\/json/.test(req.headers['content-type'] || '')) return await smartHome(req, res);
      if (p === '/ai/status' && req.method === 'GET') { try { return json(res, 200, { model: await pickModel() }); } catch (e) { return json(res, 200, { error: e.message }); } }
      if (p === '/ai/chat' && req.method === 'POST' && /^application\/json/.test(req.headers['content-type'] || '')) return await chat(req, res);
      return json(res, 404, { error: 'Not found' });
    }
    const file = path.join(SITE, p === '/' ? 'index.html' : p), type = TYPES[path.extname(file)];
    if (req.method !== 'GET' || !file.startsWith(SITE + path.sep) || !type || !fs.existsSync(file)) return json(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'" });
    res.end(fs.readFileSync(file));
  } catch (e) {
    console.error(e.message);
    if (!res.headersSent) json(res, 400, { error: 'Bad request' }); else res.end();
  }
});

function openBrowser() {
  if (!process.argv.includes('--open')) return;
  const url = `http://localhost:${PORT}`;
  const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}
server.on('error', e => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.log(`Port ${PORT} is already in use. If the dashboard is already running, use http://localhost:${PORT}`);
  openBrowser(); setTimeout(() => process.exit(0), 1500);
});
server.listen(PORT, '127.0.0.1', () => { console.log(`Dashboard running at http://localhost:${PORT}\nKeep this window open while you use it.`); openBrowser(); });

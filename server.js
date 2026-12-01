// Runs the dashboard on this PC and passes questions to the local AI (Ollama). No packages needed.
const http = require('http');
const fs = require('fs');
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

const hosts = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
const server = http.createServer(async (req, res) => {
  try {
    // Only this computer's own page may use the AI, so other websites can't.
    if (!hosts.includes(req.headers.host)) return json(res, 403, { error: 'Forbidden' });
    const p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (p.startsWith('/ai/')) {
      const { origin } = req.headers, site = req.headers['sec-fetch-site'];
      if ((origin && origin !== `http://${req.headers.host}`) || (site && site !== 'same-origin')) return json(res, 403, { error: 'Forbidden' });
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

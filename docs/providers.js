// The AIs an account can connect to, and how to talk to each one.
export const PROVIDERS = {
  pc: { name: 'Dashboard program', where: 'local', about: 'The program from this project, with Ollama, on your PC' },
  ollama: { name: 'Ollama', where: 'local', about: 'Free models on this computer', base: 'http://localhost:11434' },
  lmstudio: { name: 'LM Studio', where: 'local', about: 'Free models on this computer', base: 'http://localhost:1234/v1' },
  openai: { name: 'OpenAI', where: 'online', base: 'https://api.openai.com/v1', keys: 'https://platform.openai.com/api-keys' },
  gemini: { name: 'Google Gemini', where: 'online', base: 'https://generativelanguage.googleapis.com/v1beta/openai', keys: 'https://aistudio.google.com/apikey' },
  openrouter: { name: 'OpenRouter', where: 'online', base: 'https://openrouter.ai/api/v1', keys: 'https://openrouter.ai/settings/keys' },
  groq: { name: 'Groq', where: 'online', base: 'https://api.groq.com/openai/v1', keys: 'https://console.groq.com/keys' },
  mistral: { name: 'Mistral', where: 'online', base: 'https://api.mistral.ai/v1', keys: 'https://console.mistral.ai/api-keys' },
  deepseek: { name: 'DeepSeek', where: 'online', base: 'https://api.deepseek.com', keys: 'https://platform.deepseek.com/api_keys' }
};
export const isOnline = p => PROVIDERS[p]?.where === 'online';

async function call(c, path, body, signal) {
  const p = PROVIDERS[c.provider], headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (p.where === 'online') { if (!c.key) throw new Error(`Add your ${p.name} key first.`); headers.Authorization = `Bearer ${c.key}`; }
  let r;
  try {
    r = await fetch(p.base + path, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body), signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error(p.where === 'online' ? `Could not reach ${p.name}. Check the internet connection.` : `Could not reach ${p.name}. Check that it’s running here and allows this site.`);
  }
  if (r.ok) return r;
  if (p.where === 'online') { // our own words, so a reply can never echo the key
    if (r.status === 401 || r.status === 403) throw new Error(`${p.name} did not accept the key.`);
    if (r.status === 402) throw new Error(`Your ${p.name} account is out of credit.`);
    if (r.status === 429) throw new Error(`${p.name} says you’ve reached a limit or run out of credit.`);
    if (r.status === 400 && !body) throw new Error(`${p.name} did not accept the key.`);
  } else if (r.status === 403) throw new Error(`${p.name} is running but doesn’t allow this site yet.`);
  if (r.status === 404) throw new Error(`${p.name} doesn’t have that model.`);
  let text = ''; try { const d = await r.json(), e = Array.isArray(d) ? d[0]?.error : d.error; text = typeof e === 'string' ? e : e?.message || ''; } catch { /* no details */ }
  if (c.key) text = text.split(c.key).join('…');
  throw new Error(text.slice(0, 200) || `${p.name} returned an error (${r.status}).`);
}
export async function listModels(c, signal) {
  const d = await (await call(c, c.provider === 'ollama' ? '/api/tags' : '/models', null, signal)).json();
  if (c.provider === 'ollama') return (d.models || []).filter(m => !m.remote_host && !m.remote_model && !/cloud$/i.test(m.name)).map(m => m.name);
  return (d.data || []).map(m => m.id).filter(m => typeof m === 'string' && !/embed|whisper|tts|dall-e|image|moderation|realtime|audio|transcri|rerank|ocr|veo|imagen|guard|sora/i.test(m)).sort();
}
// Streams an answer. onText gets each new piece.
export async function chat(c, messages, signal, onText) {
  const native = c.provider === 'ollama';
  const r = await call(c, native ? '/api/chat' : '/chat/completions', native
    ? { model: c.model, messages, stream: true, think: false, keep_alive: '10m', options: { num_ctx: 16384, num_predict: 2048, temperature: 0.3 } }
    : { model: c.model, messages, stream: true }, signal);
  const reader = r.body.getReader(), dec = new TextDecoder(); let buf = '', done = false;
  const line = l => {
    l = l.trim(); if (!native) { if (!l.startsWith('data:')) return; l = l.slice(5).trim(); }
    if (!l) return; if (l === '[DONE]') { done = true; return; }
    let e; try { e = JSON.parse(l); } catch { return; }
    if (e.error) throw new Error(String(e.error.message || e.error).split(c.key || '\u0000').join('…').slice(0, 200));
    const t = native ? e.message?.content : e.choices?.[0]?.delta?.content;
    if (typeof t === 'string' && t) onText(t);
    if (native ? e.done : e.choices?.[0]?.finish_reason) done = true;
  };
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    buf += dec.decode(part.value, { stream: true });
    const lines = buf.split('\n'); buf = lines.pop(); lines.forEach(line);
  }
  if (buf) line(buf);
  if (!done) throw new Error('The answer was cut off.');
}

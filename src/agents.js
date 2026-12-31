/**
 * The AI at the table. Every agent here does one thing: get text, stream text back.
 *
 * Anybody at the table can put words in front of these agents, so they must not be able to touch the computer they run on.
 *   locked   we switch their tools off ourselves, and a test proves it: claude, opencode, models behind an API
 *   named    the host asked for it by name. We refuse everything it asks for and stop it at its first tool call,
 *            but what it can do before it asks is up to that agent
 */
import { spawn } from 'node:child_process';
import { accessSync, constants, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

const IDLE = 180_000;
/** Agents that speak the open Agent Client Protocol. Any other one works too: { "use": "acp", "run": ["its-command", "--acp"] } */
export const ACP = {
  gemini: ['Gemini', 'gemini', '--acp'], copilot: ['Copilot', 'copilot', '--acp', '--stdio'], cursor: ['Cursor', 'cursor-agent', 'acp'], codex: ['Codex', 'npx', '-y', '@agentclientprotocol/codex-acp'],
  goose: ['Goose', 'goose', 'acp'], kiro: ['Kiro', 'kiro-cli', 'acp'], qwen: ['Qwen', 'qwen', '--acp'], kimi: ['Kimi', 'kimi', 'acp'], vibe: ['Vibe', 'vibe-acp'], droid: ['Droid', 'droid', 'exec', '--output-format', 'acp'], auggie: ['Auggie', 'auggie', '--acp'],
};
export const find = (cmd, path = process.env.PATH ?? '') => {
  for (const dir of path.split(delimiter)) for (const end of process.platform === 'win32' ? ['.exe', '.cmd', ''] : ['']) { const f = join(dir, cmd + end); try { accessSync(f, constants.X_OK); return f; } catch { /* next */ } }
  return null;
};
/** What a child process may know: enough to run and to find its own login, not our secrets. */
const KEEP = /^(PATH|HOME|USER|LOGNAME|SHELL|LANG|LC_.*|TERM|TMPDIR|TEMP|TMP|TZ|XDG_.*|SystemRoot|APPDATA|LOCALAPPDATA|USERPROFILE|PATHEXT|COMSPEC|https?_proxy|no_proxy|HTTPS?_PROXY|NO_PROXY|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE)$/;
const env = (extra = {}) => ({ ...some(KEEP), ...extra });
const some = want => Object.fromEntries(Object.entries(process.env).filter(([k]) => want.test(k)));
const CLOUD = /^(ANTHROPIC_|CLAUDE_CODE_USE_|CLAUDE_CODE_OAUTH_TOKEN$|CLAUDE_CONFIG_DIR$|AWS_|GOOGLE_|CLOUD_ML_|VERTEX_)/, KEYS = /_API_KEY$/;     // logins that locked agents may use
let room; const cwd = () => room ??= mkdtempSync(join(tmpdir(), 'wonderwall-'));     // an empty folder: nothing to find

/** Read a stream line by line. */
const lines = (stream, each) => { let b = ''; stream.setEncoding('utf8'); stream.on('data', d => { b += d; let i; while ((i = b.indexOf('\n')) >= 0) { each(b.slice(0, i)); b = b.slice(i + 1); } if (b.length > 4e6) b = ''; }); };
const parse = l => { try { return JSON.parse(l); } catch { return null; } };
const start = (cmd, args, extra) => { const p = spawn(cmd, args, { cwd: cwd(), env: env(extra), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); p.stdin.on('error', () => {}); p.err = ''; p.stderr.on('data', d => { p.err = (p.err + d).slice(-2000); }); return p; };
/** Run a process for one answer. `wire(p, say)` listens; the promise ends with the process. */
const once = (p, stop, wire, begin) => new Promise((done, fail) => {
  let failed = null; const kill = () => p.kill('SIGKILL'); stop?.addEventListener('abort', kill, { once: true });
  p.once('error', fail); p.once('close', code => { stop?.removeEventListener('abort', kill); if (stop?.aborted) return done(); failed || code ? fail(new Error(failed || p.err.trim().split('\n').at(-1) || `stopped with code ${code}`)) : done(); });
  wire(m => { failed = m; }); begin();
});

/* ---- Claude Code: started ahead of time, so the first words come in about half a second ---- */
function claude({ bin, model, key, system }) {
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--include-partial-messages', '--verbose', '--tools', '', '--strict-mcp-config', '--no-session-persistence', '--effort', 'low', ...(key ? ['--bare'] : ['--safe-mode']), '--system-prompt', system, ...(model ? ['--model', model] : [])];
  const open = () => { const p = start(bin, args, { ...some(CLOUD), CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_FILE_MENTIONS: '1', CLAUDE_CODE_DISABLE_ATTACHMENTS: '1', ...(key ? { ANTHROPIC_API_KEY: key } : {}) }); p.once('exit', () => { if (ready === p) ready = null; }); p.once('error', () => {}); return p; };
  let ready = null, idle; const rest = () => { ready?.kill('SIGKILL'); ready = null; }, warm = () => { ready ??= open(); clearTimeout(idle); idle = setTimeout(rest, IDLE); idle.unref(); };
  let owner = null;
  return { locked: true, warm, close: rest,
    /** A signed-in Claude Code always knows the host's email address. We look it up to be able to keep it off the wall. */
    secrets: () => key ? Promise.resolve([]) : owner ??= new Promise(r => { let out = ''; const p = start(bin, ['auth', 'status'], some(CLOUD)); p.stdout.on('data', d => { out += d; }); p.once('error', () => r([])); p.once('close', () => r([parse(out)?.email].filter(Boolean))); p.stdin.end(); }),
    async run(prompt, say, stop) {
      warm(); const p = ready; ready = null;
      await once(p, stop, fail => lines(p.stdout, l => { const m = parse(l); if (m?.event?.delta?.type === 'text_delta') say(m.event.delta.text); else if (m?.type === 'result' && m.is_error) fail(String(m.result ?? m.subtype).slice(0, 200)); }),
        () => p.stdin.end(`${JSON.stringify({ type: 'user', message: { role: 'user', content: prompt } })}\n`)); warm();
    } };
}
/* ---- opencode: a private copy with every tool denied. Its shared background service ignores that lock, so we never use it ---- */
function opencode({ bin, model, system }) {
  const lock = JSON.stringify({ permissions: [{ action: '*', resource: '*', effect: 'deny' }], permission: { '*': 'deny' }, share: 'disabled', autoupdate: false });
  return { locked: true, warm() {}, close() {}, run: (prompt, say, stop) => { const p = start(bin, ['run', '--standalone', '--format', 'json', '--title', 'wonderwall', ...(model ? ['--model', model] : [])], { ...some(KEYS), OPENCODE_CONFIG_CONTENT: lock });
    return once(p, stop, fail => lines(p.stdout, l => { const m = parse(l); if (m?.type === 'text') say(`${m.part?.text ?? ''}\n`); else if (m?.type === 'error') fail(String(m.error?.data?.message ?? m.error?.message ?? 'no answer').slice(0, 200)); }), () => p.stdin.end(`${system}\n\n${prompt}`)); } };
}
/* ---- any agent that speaks the Agent Client Protocol ---- */
function acp({ run: [cmd, ...args], env: extra, system, model }) {
  let link = null, idle;
  async function open() {
    const p = start(cmd, args, extra), wait = new Map(); let n = 0, ear = null;
    const send = o => p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...o })}\n`), end = e => { if (link?.p === p) link = null; for (const [, no] of wait.values()) no(e); wait.clear(); };
    const ask = (method, params) => new Promise((ok, no) => { const id = n++; wait.set(id, [ok, no]); send({ id, method, params }); });
    p.once('error', end); p.once('close', () => end(new Error(p.err.trim().split('\n').at(-1) || 'it stopped')));
    lines(p.stdout, l => { const m = parse(l); if (!m) return;
      if (m.method && m.id !== undefined) return send({ id: m.id, ...(m.method === 'session/request_permission' ? { result: { outcome: { outcome: 'cancelled' } } } : { error: { code: -32601, message: 'Not here' } }) });
      if (m.method === 'session/update') { const u = m.params?.update; if (u?.sessionUpdate === 'agent_message_chunk') ear?.(u.content?.text ?? ''); else if (u?.sessionUpdate === 'tool_call') { end(new Error('it tried to use a tool, so we stopped it')); p.kill('SIGKILL'); } return; }
      const w = wait.get(m.id); if (w) { wait.delete(m.id); m.error ? w[1](new Error(String(m.error.message ?? 'no answer').slice(0, 200))) : w[0](m.result); } });
    await ask('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'wonderwall', title: 'Wonderwall', version: '1.0.0' } });
    return { p, ask, send, listen: f => { ear = f; } };
  }
  const rest = () => { link?.p?.kill('SIGKILL'); link = null; };
  const calm = s => (s.modes?.availableModes ?? []).find(m => /^(plan|ask|read-?only|chat)$/i.test(m.id));
  return { locked: false, warm() {}, close: rest,
    async run(prompt, say, stop) {
      clearTimeout(idle); link ??= await open(); const l = link;
      const s = await l.ask('session/new', { cwd: cwd(), mcpServers: [] }), mode = calm(s), cancel = () => l.send({ method: 'session/cancel', params: { sessionId: s.sessionId } });
      if (mode) await l.ask('session/set_mode', { sessionId: s.sessionId, modeId: mode.id }).catch(() => {}); if (model) await l.ask('session/set_config_option', { sessionId: s.sessionId, configId: 'model', value: model }).catch(() => {});
      stop?.addEventListener('abort', cancel, { once: true }); l.listen(say);
      try { await l.ask('session/prompt', { sessionId: s.sessionId, prompt: [{ type: 'text', text: `${system}\n\n${prompt}` }] }); } finally { l.listen(null); stop?.removeEventListener('abort', cancel); idle = setTimeout(rest, IDLE); idle.unref(); }
    } };
}
/* ---- models behind an API: no computer in reach, so the best choice for a company ---- */
function anthropic({ key, url, model, system }) {
  let client; return { locked: true, warm() {}, close() {}, async run(prompt, say, stop) {
    if (!client) { let sdk; try { sdk = (await import('@anthropic-ai/sdk')).default; } catch { throw new Error('install @anthropic-ai/sdk first'); } client = new sdk({ apiKey: key, ...(url ? { baseURL: url } : {}) }); }
    const s = client.beta.messages.stream({ model: model || 'claude-opus-5-6', max_tokens: 4000, system, output_config: { effort: 'low' }, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', messages: [{ role: 'user', content: prompt }] }, { signal: stop });
    s.on('text', say); try { const m = await s.finalMessage(); if (m.stop_reason === 'refusal') throw new Error('it would rather not answer that'); } catch (e) { if (!stop?.aborted) throw e; } } };
}
/** Everything that speaks the common chat API: OpenAI, Azure, Mistral, Groq, OpenRouter, LiteLLM, vLLM, Ollama, LM Studio, your own gateway. */
function openai({ url, key, model, system, headers }) {
  return { locked: true, warm() {}, close() {}, async run(prompt, say, stop) {
    let r; try { r = await fetch(`${url.replace(/\/+$/, '')}/chat/completions`, { method: 'POST', signal: stop, headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}`, 'api-key': key } : {}), ...headers }, body: JSON.stringify({ model, stream: true, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] }) }); } catch (e) { if (stop?.aborted) return; throw new Error(`cannot reach ${new URL(url).host}`); }
    if (!r.ok) throw new Error(`${new URL(url).host} said ${r.status}: ${(await r.text()).replace(/\s+/g, ' ').slice(0, 140)}`);
    let b = ''; const read = new TextDecoder(); try { for await (const d of r.body) { b += read.decode(d, { stream: true }); let i; while ((i = b.indexOf('\n')) >= 0) { const l = b.slice(0, i).trim(); b = b.slice(i + 1); const t = l.startsWith('data:') && parse(l.slice(5))?.choices?.[0]?.delta?.content; if (t) say(t); } } } catch (e) { if (!stop?.aborted) throw e; } } };
}
/** Any program that reads a question and prints an answer. */
const command = ({ run: [cmd, ...args], env: extra, system }) => ({ locked: false, warm() {}, close() {}, run: (prompt, say, stop) => { const p = start(cmd, args, extra); return once(p, stop, () => { p.stdout.setEncoding('utf8'); p.stdout.on('data', say); }, () => p.stdin.end(`${system}\n\n${prompt}\n`)); } });

/** From the settings to agents. Without settings: whatever is on this computer and can be locked. */
export function createAgents(list, system) {
  const key = process.env.ANTHROPIC_API_KEY;
  list ??= [find('claude') ? 'claude' : key ? 'anthropic' : null, find('opencode') ? 'opencode' : null].filter(Boolean);
  const used = new Set(); return list.map(x => {
    const o = typeof x === 'string' ? { use: x } : { ...x }, make = (name, engine, bin) => { let id = String(o.id ?? o.name ?? name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'ai'; while (used.has(id)) id += '2'; used.add(id); return { id, name: o.name ?? name, model: o.model ?? null, secrets: async () => [], ...engine, missing: bin && !find(bin) ? bin : null }; };
    if (o.use === 'claude') return make('Claude', claude({ bin: find('claude') ?? 'claude', key: o.key ?? key, model: o.model, system }), 'claude');
    if (o.use === 'opencode') return make('opencode', opencode({ bin: find('opencode') ?? 'opencode', model: o.model, system }), 'opencode');
    if (o.use === 'anthropic') return make('Claude', anthropic({ key: o.key ?? key, url: o.url, model: o.model, system }));
    if (/^https?:\/\//.test(o.use ?? '') || o.use === 'openai') { const url = o.use === 'openai' ? o.url ?? 'https://api.openai.com/v1' : o.use; if (!o.model) throw new Error(`Say which model to use at ${url}: "model"`); return make(o.model, openai({ url, key: o.key, model: o.model, headers: o.headers, system })); }
    if (o.use === 'acp' && Array.isArray(o.run)) return make(o.run[0], acp({ run: o.run, env: o.env, model: o.model, system }), o.run[0]);
    if (o.use === 'command' && Array.isArray(o.run)) return make(o.run[0], command({ run: o.run, env: o.env, system }), o.run[0]);
    if (Object.hasOwn(ACP, o.use ?? '')) { const [name, ...run] = ACP[o.use]; return make(name, acp({ run: o.run ?? run, env: o.env, model: o.model, system }), (o.run ?? run)[0]); }
    throw new Error(`No agent called ${JSON.stringify(o.use)}. Choose claude, opencode, anthropic, openai, ${Object.keys(ACP).join(', ')}, a web address, or { "use": "acp", "run": [...] }`);
  });
}

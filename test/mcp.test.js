// MCP: protocol lifecycle, tools, play_* paging and session limits, and the 20,000-byte response cap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { loadProject } from '../src/core/project.js';
import { createMcpHandler } from '../src/mcp/server.js';
import { MAX_RESPONSE_BYTES } from '../src/mcp/tools.js';
import { makeProject, rm, toyDir, repoRoot, counterProject } from './helpers.js';
import { runBatch } from '../src/core/runner.js';

let nextId = 0;
const req = (method, params) => ({ jsonrpc: '2.0', id: ++nextId, method, params });
/** createMcpHandler + the initialize handshake (requests other than ping are refused before it). */
async function ready(project, opts) {
  const server = await createMcpHandler(project, opts);
  const init = await server.handle(req('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } }));
  assert.ok(init.result, JSON.stringify(init));
  await server.handle({ jsonrpc: '2.0', method: 'notifications/initialized' });
  return server;
}
async function call(server, name, args) {
  const res = await server.handle(req('tools/call', { name, arguments: args }));
  if (res.error) return { isError: false, error: res.error, text: res.error.message, data: null, bytes: Buffer.byteLength(JSON.stringify(res)) };
  const text = res.result.content[0].text;
  const bytes = Buffer.byteLength(JSON.stringify(res), 'utf8');
  assert.ok(bytes < MAX_RESPONSE_BYTES, `${name} response is ${bytes} bytes`);
  return { isError: !!res.result.isError, text, data: res.result.isError ? null : JSON.parse(text), bytes };
}

// A wide game: 64 actions with 80-char labels, long prompts, 40 turns × several stages, big stats.
const wideAdapter = `
const L = s => (s + ' ' + 'x'.repeat(80)).slice(0, 80);
const spec = { protocol: 'seedplay/v0', id: 'wide', version: '1', maxActions: 64, maxDecisionsPerTurn: 10,
  stages: ['a', 'b', 'c', 'd'].map(id => ({ id, perTurn: true })),
  stats: Array.from({ length: 30 }, (_, i) => ({ id: 'stat' + i, primary: i === 0 })),
  endings: Array.from({ length: 40 }, (_, i) => ({ id: 'ending' + i })) };
export default {
  describe: () => JSON.parse(JSON.stringify(spec)),
  reset: seed => ({ seed, turn: 1, k: 0, v: 0 }),
  decision: s => s.turn > 40 ? null : ({ stage: ['a', 'b', 'c', 'd'][s.k], turn: s.turn, prompt: 'P'.repeat(400),
    actions: Array.from({ length: 64 }, (_, i) => ({ id: 'act' + i, label: L('label ' + i), macro: i % 13 === 0 })) }),
  step: (s, id) => { const k = (s.k + 1) % 4, turn = k === 0 ? s.turn + 1 : s.turn, v = s.v + Number(id.slice(3));
    return { state: { ...s, k, turn, v }, events: Array.from({ length: 10 }, (_, i) => ({ id: 'ev' + ((v + i) % 97), text: 'T'.repeat(400) })),
      terminal: turn > 40, outcome: turn > 40 ? { id: 'ending' + (v % 40), score: v } : undefined }; },
  observe: s => ({ stats: Object.fromEntries(Array.from({ length: 30 }, (_, i) => ['stat' + i, s.v * (i + 1) + 0.123456])) })
};`;

test('initialize, tools/list, ping and unknown methods', async () => {
  const server = await createMcpHandler(loadProject(toyDir));
  try {
    const init = await server.handle(req('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } }));
    assert.equal(init.result.protocolVersion, '2025-06-18');
    assert.deepEqual(init.result.capabilities, { tools: { listChanged: false } });
    assert.equal(await server.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
    const list = await server.handle(req('tools/list'));
    assert.deepEqual(list.result.tools.map(t => t.name).sort(), ['compare_results', 'describe_game', 'get_report', 'play_end', 'play_start', 'play_step', 'run_batch', 'sweep']);
    assert.deepEqual((await server.handle(req('ping'))).result, {});
    assert.equal((await server.handle(req('resources/write'))).error.code, -32601);
  } finally { server.close(); }
});

test('run_batch → get_report → compare_results on the toy game; inputs are schema-checked', async () => {
  const server = await ready(loadProject(toyDir));
  try {
    const a = await call(server, 'run_batch', { policies: ['steady', 'random'], seeds: 30 });
    assert.equal(a.isError, false, a.text);
    const b = await call(server, 'run_batch', { policies: ['steady', 'random'], seeds: 30, params: { dishFatigue: 0.3 } });
    for (const section of ['summary', 'markdown', 'progress', 'endings', 'failure', 'diversity', 'dominance', 'pacing']) {
      const r = await call(server, 'get_report', { resultId: a.data.resultId, section });
      assert.equal(r.isError, false, `${section}: ${r.text}`);
    }
    const c = await call(server, 'compare_results', { before: a.data.resultId, after: b.data.resultId });
    assert.match(c.data.markdown, /dishFatigue/);
    // The tool ran and failed: result.isError (tool execution error).
    assert.equal((await call(server, 'run_batch', { params: { dishFatigue: 9 } })).isError, true, 'params schema');
    assert.equal((await call(server, 'run_batch', { policies: ['nope'] })).isError, true, 'unregistered policy');
    // Arguments fail the tool's inputSchema: JSON-RPC -32602 (protocol error), not a tool result.
    assert.equal((await call(server, 'run_batch', { adapter: '../evil.js' })).error?.code, -32602, 'cannot change config');
    assert.equal((await call(server, 'get_report', { resultId: '../../secret' })).error?.code, -32602, 'path traversal');
    assert.equal((await call(server, 'run_batch', { seeds: 100000 })).error?.code, -32602, 'seed cap');
  } finally { server.close(); }
});

test('play_* on the toy game: macros first, full episode, trace saved', async () => {
  const server = await ready(loadProject(toyDir));
  try {
    const s = await call(server, 'play_start', { seed: 'agent-1' });
    let v = s.data.view;
    const session = s.data.session;
    let steps = 0;
    while (!v.terminal) {
      if (v.stage === 'plan') assert.ok(v.actions[0].macro, 'macros listed first');
      const r = await call(server, 'play_step', { session, actionId: v.defaultActionId ?? v.actions[0].id });
      assert.equal(r.isError, false, r.text);
      v = r.data.view;
      steps++;
    }
    const end = await call(server, 'play_end', { session });
    assert.equal(end.data.steps, steps);
    assert.ok(end.data.traceFile.startsWith('.seedplay/sessions/'));
    assert.ok(end.data.traceTail.length <= 20);
    assert.equal((await call(server, 'play_step', { session, page: 0 })).isError, true, 'ended session is gone');
  } finally { server.close(); }
});

test('CI size check: every play_step / get_report response stays under 20,000 bytes on a wide game', async () => {
  const dir = makeProject({ 'package.json': { type: 'module' }, 'adapter.js': wideAdapter, 'seedplay.config.json': { adapter: 'adapter.js', defaults: { policies: ['random', 'greedy'], seeds: 5 } } });
  const server = await ready(loadProject(dir));
  try {
    const s = await call(server, 'play_start', {});
    const session = s.data.session;
    let v = s.data.view, max = s.bytes;
    assert.equal(v.actions.length, 20);
    assert.deepEqual(v.page, { index: 0, count: 4, totalActions: 64 });
    for (const page of [1, 2, 3]) { const p = await call(server, 'play_step', { session, page }); max = Math.max(max, p.bytes); assert.equal(p.data.view.page.index, page); }
    while (!v.terminal) {
      const r = await call(server, 'play_step', { session, actionId: v.actions.at(-1).id });
      max = Math.max(max, r.bytes);
      v = r.data.view;
    }
    max = Math.max(max, (await call(server, 'play_end', { session })).bytes);
    const run = await call(server, 'run_batch', { seeds: 5 });
    for (const section of ['summary', 'markdown', 'progress', 'endings', 'failure', 'diversity', 'dominance', 'pacing']) {
      const r = await call(server, 'get_report', { resultId: run.data.resultId, section });
      max = Math.max(max, r.bytes);
      assert.equal(r.isError, false, r.text.slice(0, 200));
    }
    assert.ok(max < MAX_RESPONSE_BYTES, `max ${max}`);
  } finally { server.close(); rm(dir); }
});

test('session limits: 4 concurrent, steps per session, sessions per server, idle TTL', async () => {
  const server = await ready(loadProject(toyDir), { sessionLimits: { maxStepsPerSession: 3, maxSessionsPerServer: 6, idleTtlMs: 2000 } });
  try {
    const ids = [];
    let v;
    for (let i = 0; i < 4; i++) { const s = await call(server, 'play_start', {}); ids.push(s.data.session); v = v || s.data.view; }
    assert.match((await call(server, 'play_start', {})).text, /too many open sessions \(4\)/);
    for (let i = 0; i < 3; i++) {
      const r = await call(server, 'play_step', { session: ids[0], actionId: v.defaultActionId });
      assert.equal(r.isError, false, r.text);
      v = r.data.view;
    }
    assert.match((await call(server, 'play_step', { session: ids[0], actionId: v.defaultActionId })).text, /reached 3 steps/);
    await new Promise(r => setTimeout(r, 2300)); // TTL generous enough for slow CI runners
    assert.match((await call(server, 'play_step', { session: ids[1], page: 0 })).text, /unknown or expired session/);
    assert.equal(server.ctx.sessions.size, 0, 'idle sessions were reaped');
    for (const id of ids) await call(server, 'play_end', { session: id }).catch(() => {});
    await call(server, 'play_start', {}); // 5th created
    await call(server, 'play_start', {}); // 6th created
    assert.match((await call(server, 'play_start', {})).text, /session limit for this server reached \(6\)/);
  } finally { server.close(); }
});

test('a play session stuck in an infinite loop is terminated', async () => {
  const src = `export default { describe: () => ({ protocol: 'seedplay/v0', id: 'hang', version: '1', stages: [{ id: 'x' }], stats: [{ id: 'v' }] }),
    reset: () => ({ t: 1 }), decision: s => ({ stage: 'x', turn: s.t, actions: [{ id: 'go', label: 'go' }] }), step: () => { for (;;) {} }, observe: () => ({ stats: { v: 0 } }) };`;
  const dir = makeProject({ 'package.json': { type: 'module' }, 'adapter.js': src, 'seedplay.config.json': { adapter: 'adapter.js', defaults: { policies: ['random'] } } });
  const server = await ready(loadProject(dir), { sessionLimits: { callTimeoutMs: 1000 } });
  try {
    const s = await call(server, 'play_start', {});
    const r = await call(server, 'play_step', { session: s.data.session, actionId: 'go' });
    assert.match(r.text, /timed out after 1000 ms; worker terminated/);
    assert.equal(server.ctx.sessions.size, 0);
  } finally { server.close(); rm(dir); }
});

test('stdio transport end to end (spawned `seedplay mcp`)', async () => {
  const child = spawn(process.execPath, [path.join(repoRoot, 'bin', 'seedplay.js'), 'mcp', '--project', toyDir], { stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = [];
  let buf = '';
  child.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
  const send = m => child.stdin.write(JSON.stringify(m) + '\n');
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '0' } } });
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'describe_game', arguments: {} } });
  child.stdin.write('not json\n');
  const t0 = Date.now();
  while (lines.length < 3 && Date.now() - t0 < 15000) await new Promise(r => setTimeout(r, 50));
  child.stdin.end();
  await new Promise(r => child.on('exit', r));
  const byId = id => lines.find(l => l.id === id);
  assert.equal(byId(1).result.protocolVersion, '2024-11-05');
  assert.equal(JSON.parse(byId(2).result.content[0].text).game.id, 'lantern-market');
  assert.equal(byId(null).error.code, -32700);
  assert.equal(lines.length, 3, 'notifications get no reply');
});

test('R4: play_start uses project defaults.params like run/doctor; call params override per key', async () => {
  const dir = counterProject({}, { defaults: { policies: ['random'], params: { turns: 2 } } });
  const project = loadProject(dir);
  const s = await ready(project);
  try {
    const batch = await runBatch(project, { workers: 0, seeds: { count: 1 } });
    assert.equal(batch.params.turns, 2);
    const play = await call(s, 'play_start', {});
    assert.equal(play.data.params.turns, 2, 'schema default is 5; project default 2 must win');
    const over = await call(s, 'play_start', { params: { turns: 3 } });
    assert.equal(over.data.params.turns, 3);
    const run = await call(s, 'run_batch', { seeds: 1 });
    assert.match(run.text, /"turns":\s*2/);
    for (const id of [play.data.session, over.data.session]) await call(s, 'play_end', { session: id });
  } finally { s.close(); rm(dir); }
});

test('R1: JSON-RPC envelope, initialize params and tool errors follow MCP 2025-06-18', async () => {
  const server = await createMcpHandler(loadProject(toyDir));
  const INIT = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } };
  const code = r => r?.error?.code;
  try {
    // invalid envelopes → -32600, id null when the id is unusable
    assert.deepEqual(await server.handle({}), { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'invalid request: jsonrpc must be "2.0"' } });
    assert.equal(code(await server.handle(1)), -32600);
    assert.equal(code(await server.handle('ping')), -32600);
    assert.equal(code(await server.handle(null)), -32600);
    assert.equal(code(await server.handle([req('ping')])), -32600, 'no batches');
    const badId = await server.handle({ jsonrpc: '2.0', id: {}, method: 'ping' });
    assert.equal(code(badId), -32600); assert.equal(badId.id, null);
    assert.equal(code(await server.handle({ jsonrpc: '2.0', id: null, method: 'ping' })), -32600, 'MCP: id must not be null');
    assert.equal(code(await server.handle({ jsonrpc: '2.0', id: 1.5, method: 'ping' })), -32600);
    assert.equal((await server.handle({ jsonrpc: '1.0', id: 7, method: 'ping' })).id, 7);
    assert.equal(code(await server.handle({ jsonrpc: '2.0', id: 8, method: 42 })), -32600);
    assert.equal(code(await server.handle({ jsonrpc: '2.0', id: 9, method: 'ping', params: [1] })), -32600);
    // notifications (even unknown or before init) and client responses are never answered
    assert.equal(await server.handle({ jsonrpc: '2.0', method: 'notifications/whatever' }), null);
    assert.equal(await server.handle({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 1 } }), null);
    assert.equal(await server.handle({ jsonrpc: '2.0', id: 3, result: {} }), null);
    // before initialize: only initialize and ping
    assert.deepEqual((await server.handle(req('ping'))).result, {});
    assert.equal(code(await server.handle(req('tools/list'))), -32600);
    // initialize requires protocolVersion, capabilities, clientInfo{name,version}
    assert.equal(code(await server.handle(req('initialize', {}))), -32602);
    assert.equal(code(await server.handle(req('initialize'))), -32602);
    assert.equal(code(await server.handle(req('initialize', { ...INIT, protocolVersion: 5 }))), -32602);
    assert.equal(code(await server.handle(req('initialize', { ...INIT, capabilities: [] }))), -32602);
    assert.equal(code(await server.handle(req('initialize', { ...INIT, clientInfo: { name: 't' } }))), -32602);
    assert.equal(server.state.initialized, false, 'failed initialize does not initialize');
    const init = await server.handle(req('initialize', { ...INIT, protocolVersion: '2099-01-01' }));
    assert.equal(init.result.protocolVersion, '2025-06-18', 'unsupported version → server latest');
    assert.equal(code(await server.handle(req('initialize', INIT))), -32600, 'second initialize');
    assert.equal(await server.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
    // tools/call: protocol errors vs tool execution errors
    const unknown = await server.handle(req('tools/call', { name: 'missing_tool', arguments: {} }));
    assert.equal(code(unknown), -32602); assert.match(unknown.error.message, /unknown tool: missing_tool/);
    const badArgs = await server.handle(req('tools/call', { name: 'get_report', arguments: {} }));
    assert.equal(code(badArgs), -32602); assert.match(badArgs.error.message, /resultId/);
    assert.equal(code(await server.handle(req('tools/call', { name: 'describe_game', arguments: [] }))), -32602);
    assert.equal(code(await server.handle(req('tools/call', { arguments: {} }))), -32602);
    assert.equal(code(await server.handle(req('tools/list', { cursor: 3 }))), -32602);
    const exec = await server.handle(req('tools/call', { name: 'get_report', arguments: { resultId: 'does-not-exist' } }));
    assert.equal(exec.result.isError, true, 'missing result is an execution error');
    assert.equal(code(await server.handle(req('resources/list'))), -32601);
    const ok = await server.handle(req('tools/call', { name: 'describe_game' }));
    assert.equal(ok.result.isError, undefined, 'arguments may be omitted');
  } finally { server.close(); }
});

test('R1: stdio answers invalid lines with -32600/-32700 in order and never answers notifications', async () => {
  const child = spawn(process.execPath, [path.join(repoRoot, 'bin', 'seedplay.js'), 'mcp', '--project', toyDir], { stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = [];
  let buf = '';
  child.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
  const send = m => child.stdin.write((typeof m === 'string' ? m : JSON.stringify(m)) + '\n');
  send({ jsonrpc: '2.0', id: 101, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'r1', version: '1' } } });
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  send({ jsonrpc: '2.0', id: 102, method: 'tools/call', params: { name: 'missing_tool', arguments: {} } });
  send({ jsonrpc: '2.0', id: 103, method: 'tools/call', params: { name: 'get_report', arguments: {} } });
  send({});
  send(1);
  send('{"broken json');
  send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 102 } });
  send({ jsonrpc: '2.0', id: 104, method: 'ping' });
  const t0 = Date.now();
  while (!lines.some(l => l.id === 104) && Date.now() - t0 < 15000) await new Promise(r => setTimeout(r, 25));
  child.stdin.end();
  await new Promise(r => child.on('exit', r));
  assert.deepEqual(lines.map(l => [l.id, l.error?.code ?? 'ok']), [[101, 'ok'], [102, -32602], [103, -32602], [null, -32600], [null, -32600], [null, -32700], [104, 'ok']]);
});

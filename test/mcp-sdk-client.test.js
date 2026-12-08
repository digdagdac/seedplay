// R1: independent conformance check. The official MCP TypeScript SDK client (devDependency only;
// SeedPlay itself has no runtime dependencies) connects to `seedplay mcp` over real stdio. The SDK
// validates every response against the MCP schema (zod), so a malformed initialize result, tool list
// or call result fails here even if our own tests agree with our own server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { McpError, ErrorCode, LATEST_PROTOCOL_VERSION, SUPPORTED_PROTOCOL_VERSIONS, ListResourcesResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { toyDir, repoRoot } from './helpers.js';

async function connect() {
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(repoRoot, 'bin', 'seedplay.js'), 'mcp', '--project', toyDir], stderr: 'pipe' });
  // Record raw incoming messages (the SDK parses them; we also want the negotiated version).
  const seen = [];
  let handler;
  Object.defineProperty(transport, 'onmessage', { configurable: true, get: () => handler, set: h => { handler = h && (m => { seen.push(m); h(m); }); } });
  const client = new Client({ name: 'seedplay-conformance', version: '1.0.0' });
  await client.connect(transport);
  client.seen = seen;
  return client;
}

test('R1: official MCP SDK client: initialize, tools/list, tools/call, ping and error codes over stdio', async () => {
  const client = await connect();
  try {
    assert.deepEqual(client.getServerVersion(), { name: 'seedplay', version: '0.1.0-dev' });
    assert.deepEqual(client.getServerCapabilities(), { tools: { listChanged: false } });
    assert.match(client.getInstructions(), /describe_game/);
    assert.deepEqual(await client.ping(), {});

    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(t => t.name).sort(), ['compare_results', 'describe_game', 'get_report', 'play_end', 'play_start', 'play_step', 'run_batch', 'sweep']);
    for (const t of tools) assert.equal(t.inputSchema.type, 'object');

    const desc = await client.callTool({ name: 'describe_game', arguments: {} });
    assert.equal(desc.isError, undefined);
    assert.equal(JSON.parse(desc.content[0].text).game.id, 'lantern-market');

    const run = await client.callTool({ name: 'run_batch', arguments: { policies: ['random'], seeds: 5 } });
    const { resultId } = JSON.parse(run.content[0].text);
    const rep = await client.callTool({ name: 'get_report', arguments: { resultId, section: 'summary' } });
    assert.equal(rep.isError, undefined, rep.content[0].text);

    const start = await client.callTool({ name: 'play_start', arguments: { seed: 'sdk' } });
    const { session, view } = JSON.parse(start.content[0].text);
    const step = await client.callTool({ name: 'play_step', arguments: { session, actionId: view.defaultActionId ?? view.actions[0].id } });
    assert.equal(step.isError, undefined, step.content[0].text);
    await client.callTool({ name: 'play_end', arguments: { session } });

    // Protocol errors reach the SDK as McpError with the JSON-RPC code.
    const rejectsWith = (p, code, re) => assert.rejects(p, e => e instanceof McpError && e.code === code && re.test(e.message));
    await rejectsWith(client.callTool({ name: 'missing_tool', arguments: {} }), ErrorCode.InvalidParams, /unknown tool/);
    await rejectsWith(client.callTool({ name: 'get_report', arguments: {} }), ErrorCode.InvalidParams, /resultId/);
    await rejectsWith(client.callTool({ name: 'run_batch', arguments: { adapter: '../evil.js' } }), ErrorCode.InvalidParams, /adapter/);
    await rejectsWith(client.request({ method: 'resources/list' }, ListResourcesResultSchema), ErrorCode.MethodNotFound, /method not found/);
    // Tool execution errors are results with isError.
    const exec = await client.callTool({ name: 'play_step', arguments: { session: 'nope', page: 0 } });
    assert.equal(exec.isError, true);
    assert.match(exec.content[0].text, /unknown or expired session/);
  } finally { await client.close(); }
});

test('R1: official SDK (asks for its latest version) accepts the version SeedPlay negotiates', async () => {
  const client = await connect();
  try {
    const init = client.seen.find(m => m.result?.protocolVersion);
    assert.equal(LATEST_PROTOCOL_VERSION, '2025-11-25', 'SDK asks for a version SeedPlay does not declare');
    assert.equal(init.result.protocolVersion, '2025-06-18', 'server answers with its latest supported version');
    assert.ok(SUPPORTED_PROTOCOL_VERSIONS.includes(init.result.protocolVersion));
    assert.deepEqual(await client.ping(), {});
  } finally { await client.close(); }
});
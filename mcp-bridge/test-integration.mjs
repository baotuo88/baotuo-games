import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'baotu-mcp-bridge-'));
const fake = path.join(temp, 'fake-mcp.cjs');
const token = 'bridge-test-secret';
const port = 32000 + Math.floor(Math.random() * 20000);
await fs.writeFile(fake, `
const readline = require('node:readline');
readline.createInterface({ input: process.stdin }).on('line', line => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  const result = message.method === 'tools/list'
    ? { tools: [{ name: 'openmotion_game_create', inputSchema: { type: 'object' } }] }
    : { protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: 'fake-opengame', version: '1' } };
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }) + String.fromCharCode(10));
});
`);
const bridge = spawn(process.execPath, ['--experimental-strip-types', path.join(root, 'src/index.ts')], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: {
    ...process.env,
    HOST: '127.0.0.1', PORT: String(port), MCP_COMMAND: process.execPath,
    OPENGAME_ENTRY: temp, MCP_ARGS: fake, MCP_AUTH_TOKEN: token, MCP_TIMEOUT_MS: '1500', MCP_MAX_BODY_BYTES: '256', MCP_MAX_RESPONSE_BYTES: '256', MOTION_PORT: '4173',
  },
});
let logs = '';
bridge.stdout.on('data', chunk => { logs += chunk.toString(); });
bridge.stderr.on('data', chunk => { logs += chunk.toString(); });
const base = `http://127.0.0.1:${port}`;
async function call(body, authorization = `Bearer ${token}`) {
  return fetch(`${base}/rpc`, {
    method: 'POST',
    headers: { authorization, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}
async function untilReady() {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (bridge.exitCode !== null) throw new Error(`bridge exited early: ${logs}`);
    try {
      const response = await fetch(`${base}/health`);
      if (response.ok && (await response.json()).running) return;
    } catch { /* listener is starting */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`bridge didn't become healthy: ${logs}`);
}
try {
  await untilReady();
  const unauthorizedRestart = await fetch(`${base}/restart`, { method: 'POST' });
  assert.equal(unauthorizedRestart.status, 401);
  const restarted = await fetch(`${base}/restart`, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
  if (restarted.status !== 200) throw new Error(`restart failed ${restarted.status}: ${await restarted.text()} ${logs}`);
  const initializedAfterRestart = await call({ jsonrpc: '2.0', id: 10, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
  assert.equal((await initializedAfterRestart.json()).result.serverInfo.name, 'fake-opengame');
  const notification = await call({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(notification.status, 202);

  const list = await call({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  assert.equal((await list.json()).result.tools[0].name, 'openmotion_game_create');

  assert.equal((await call({ jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} }, 'Bearer wrong')).status, 401);
  assert.equal((await call({ jsonrpc: '1.0', id: 4, method: 'tools/list', params: {} })).status, 400);
  assert.equal((await call({ jsonrpc: '2.0', id: -1, method: 'tools/list', params: {} })).status, 400);
  const oversized = await fetch(`${base}/rpc`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: ' '.repeat(512) }).catch(() => null);
  assert.ok(oversized === null || oversized.status === 413);
  const restartedHealth = await fetch(`${base}/health`);
  assert.equal(restartedHealth.status, 200);
  assert.equal((await restartedHealth.json()).running, true);
  console.log('bridge integration passed: health startup, session restart, initialize, notification, tools/list, bearer auth, JSON-RPC validation, body limit');
} finally {
  if (bridge.exitCode === null) {
    const exited = once(bridge, 'exit');
    bridge.kill('SIGTERM');
    await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 1500))]);
    if (bridge.exitCode === null) bridge.kill('SIGKILL');
  }
  await fs.rm(temp, { recursive: true, force: true });
}

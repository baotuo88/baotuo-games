import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';

type McpConfig = {
  enabled: boolean;
  transport: 'stdio' | 'http';
  url: string;
  authToken: string;
  command: string;
  args: string[];
  dataDir: string;
  timeoutMs: number;
};

let server: http.Server;
let apiUrl = '';
let config: typeof import('../src/config').config;
let mcpService: typeof import('../src/services/mcpService').mcpService;
let original: McpConfig;
let requests: Array<{ path: string; authorization?: string; body: any }>;
let mock: http.Server;

type Game = { name: string; inputSchema?: unknown; description?: string };
let tools: Game[];
let mockAuth = '';
let mismatchNextResponse = false;

before(async () => {
  process.env.DATA_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'baotu-mcp-http-'));
  process.env.SKILLS_DIR = process.env.DATA_DIR;
  process.env.ADMIN_TOKEN = 'mcp-admin';
  process.env.USER_TOKEN = '';
  process.env.MCP_ENABLED = 'true';
  process.env.MCP_TRANSPORT = 'http';
  process.env.MCP_AUTH_TOKEN = 'bridge-secret';
  process.env.NODE_ENV = 'test';
  process.env.RATE_LIMIT_PER_MINUTE = '0';
  const configModule = await import('../src/config');
  ({ config } = configModule);
  ({ mcpService } = await import('../src/services/mcpService'));
  original = { ...config.mcp };
  config.mcp.enabled = true;
  config.mcp.transport = 'http';
  config.mcp.authToken = 'bridge-secret';
  config.mcp.timeoutMs = 5000;
  requests = [];
  tools = [{ name: 'openmotion_game_create', description: 'create', inputSchema: { type: 'object' } }];
  mockAuth = 'bridge-secret';
  mismatchNextResponse = false;
  mock = http.createServer(async (req, res) => {
    if (req.url === '/restart' && req.method === 'POST') {
      requests.length = 0;
      assert.equal(req.headers.authorization, 'Bearer bridge-secret');
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.url === '/health' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, running: true }));
      return;
    }
    let text = '';
    for await (const chunk of req) text += chunk.toString();
    const body = JSON.parse(text);
    requests.push({ path: req.url || '', authorization: req.headers.authorization, body });
    if (body.method !== 'initialize' && req.headers.authorization !== `Bearer ${mockAuth}`) {
      res.writeHead(401);
      res.end(JSON.stringify({ error: { message: 'unauthorized' } }));
      return;
    }
    if (body.method === 'notifications/initialized') {
      res.writeHead(202);
      res.end();
      return;
    }
    res.setHeader('content-type', 'application/json');
    const result = body.method === 'tools/list' ? { tools } : body.method === 'tools/call'
      ? { content: [{ type: 'text', text: 'tool result' }] }
      : { protocolVersion: body.params.protocolVersion, capabilities: {}, serverInfo: { name: 'test-bridge', version: '1' } };
    const responseId = mismatchNextResponse ? `${body.id}-wrong` : body.id;
    mismatchNextResponse = false;
    res.writeHead(200);
    res.end(JSON.stringify({ jsonrpc: '2.0', id: responseId, result }));
  });
  mockAuth = 'bridge-secret';
  mock.listen(0, '127.0.0.1');
  await once(mock, 'listening');
  config.mcp.url = `http://127.0.0.1:${(mock.address() as import('node:net').AddressInfo).port}`;
  config.mcp.authToken = 'bridge-secret';
  requests.length = 0;

  process.env.MCP_URL = config.mcp.url;
  const { createApp } = await import('../src/app');
  server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  apiUrl = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
});

after(async () => {
  await mcpService.shutdown().catch(() => undefined);
  await new Promise<void>(resolve => server?.close(() => resolve()));
  await new Promise<void>(resolve => mock?.close(() => resolve()));
  const pendingTimers = setTimeout(() => {}, 0);
  clearTimeout(pendingTimers);
  const dir = process.env.DATA_DIR;
  if (dir) await fs.rm(dir, { recursive: true, force: true });
  Object.assign(config.mcp, original);
});

test('HTTP transport initializes, lists tools, calls tools, and authenticates every RPC', async () => {
  const health = await mcpService.status();
  assert.deepEqual(health, { enabled: true, running: true });
  const listed = await mcpService.listTools(true);
  assert.equal(listed[0]?.name, 'openmotion_game_create');
  const called = await mcpService.callTool('openmotion_game_create', { title: 'test' });
  assert.equal((called as { content: Array<{ text: string }> }).content[0]?.text, 'tool result');
  assert.equal(requests.length, 4);
  assert.ok(requests.every(request => request.authorization === 'Bearer bridge-secret'));
  assert.deepEqual(requests.map(request => request.body.method), ['initialize', 'notifications/initialized', 'tools/list', 'tools/call']);
});

test('HTTP RPC validates bridge JSON-RPC envelopes before forwarding', async () => {
  await mcpService.shutdown();
  requests.length = 0;
  const validSession = await mcpService.status();
  assert.equal(validSession.running, true);
  assert.deepEqual(requests.map(request => request.body.method), ['initialize', 'notifications/initialized']);
  for (const payload of [
    { method: 'tools/list' },
    { jsonrpc: '1.0', id: 1, method: 'tools/list' },
    { jsonrpc: '2.0', id: -1, method: 'tools/list' },
  ]) {
    const response = await fetch(config.mcp.url + '/rpc', {
      method: 'POST', headers: { authorization: 'Bearer bridge-secret', 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    assert.ok(response.status === 200 || response.status === 400);
    if (response.status === 200) {
      const envelope = await response.json() as { error?: unknown; result?: unknown };
      assert.ok(envelope.error || envelope.result);
    }
  }
  mismatchNextResponse = true;
  await assert.rejects(mcpService.listTools(true), /响应 ID 无效/);
  assert.ok(requests.some(request => request.body.method === 'tools/list'));
});

test('HTTP MCP initializes and lists tools through the protected API', async () => {
  const headers = { authorization: 'Bearer mcp-admin' };
  const statusResponse = await fetch(`${apiUrl}/api/mcp/status`, { headers });
  assert.equal(statusResponse.status, 200);
  assert.equal((await statusResponse.json() as { running: boolean }).running, true);
  const response = await fetch(`${apiUrl}/api/mcp/tools`, { headers });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json() as { tools: Array<{ name: string }> }).tools.map(tool => tool.name), ['openmotion_game_create']);
  assert.equal((await fetch(`${apiUrl}/api/mcp/tools`)).status, 401);
});


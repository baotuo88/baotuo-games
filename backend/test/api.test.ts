import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import AdmZip from 'adm-zip';

let base = '';
let tmpDir = '';
let server: import('node:http').Server;
let createApp: () => import('express').Express;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buf) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function evilZip(): Buffer {
  const name = Buffer.from('../../evil.txt');
  const data = Buffer.from('pwned');
  const crc = crc32(data);

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length + name.length, 12);
  eocd.writeUInt32LE(local.length + name.length + data.length, 16);

  return Buffer.concat([local, name, data, central, name, eocd]);
}

function goodZip(): Buffer {
  const zip = new AdmZip();
  zip.addFile('SKILL.md', Buffer.from('# Demo Skill\n\nhello baotu\n'));
  return zip.toBuffer();
}

before(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baotu-api-test-'));
  process.env.DATA_DIR = path.join(tmpDir, 'data');
  process.env.SKILLS_DIR = path.join(tmpDir, 'skills');
  process.env.ADMIN_TOKEN = 'test-admin-token';
  process.env.USER_TOKEN = 'workspace-test';
  process.env.MCP_ENABLED = 'false';
  process.env.RATE_LIMIT_PER_MINUTE = '0';

  const mod = await import('../src/app');
  createApp = mod.createApp;
  const app = createApp();
  server = app.listen(0);
  await once(server, 'listening');
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server?.close();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function getJson(url: string, init?: RequestInit): Promise<{ status: number; body: any }> {
  const headers = new Headers(init?.headers);
  if (!headers.has('authorization')) headers.set('authorization', 'Bearer test-admin-token');
  const response = await fetch(`${base}${url}`, { ...init, headers });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : {} };
}

test('health 返回 ok', async () => {
  const { status, body } = await getJson('/api/health');
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.service, 'baotu-game');
});

test('创建 Agent 时密钥脱敏', async () => {
  const created = await getJson('/api/agents', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: '测试 Agent',
      kind: 'openai-compatible',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-super-secret',
      model: 'demo-model',
    }),
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.agent.apiKeySet, true);
  assert.equal(created.body.agent.apiKey, undefined);

  const list = await getJson('/api/agents');
  assert.equal(list.body.agents.length, 1);
  assert.equal(JSON.stringify(list.body).includes('sk-super-secret'), false);
});

test('保存平台设置', async () => {
  const result = await getJson('/api/settings', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ skillsSourceRepo: 'nexu-io/opengame', skillsSourceRef: 'skills' }),
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.settings.skillsSourceRepo, 'nexu-io/opengame');
});

test('ZIP 上传拒绝路径穿越', async () => {
  const form = new FormData();
  form.append('name', 'evil-skill');
  form.append('file', new Blob([evilZip()]), 'evil.zip');
  const result = await getJson('/api/skills/upload', { method: 'POST', body: form });
  assert.equal(result.status, 400);
  assert.deepEqual(result.body, { error: '请求无效或无法处理' });
});

test('ZIP 上传并预览文件', async () => {
  const form = new FormData();
  form.append('name', 'demo-skill');
  form.append('file', new Blob([goodZip()]), 'demo.zip');
  const upload = await getJson('/api/skills/upload', { method: 'POST', body: form });
  assert.equal(upload.status, 201);
  assert.equal(upload.body.skill.name, 'demo-skill');

  const files = await getJson('/api/skills/demo-skill/files');
  assert.deepEqual(files.body.files, ['SKILL.md']);

  const file = await getJson('/api/skills/demo-skill/file?path=SKILL.md');
  assert.equal(file.status, 200);
  assert.match(file.body.content, /hello baotu/);
});

test('未知 MCP 工具调用被拒绝', async () => {
  const created = await getJson('/api/games', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: '白名单测试', prompt: 'test' }),
  });
  const result = await getJson(`/api/games/${created.body.game.id}/call`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tool: 'dangerous_tool' }),
  });
  assert.equal(result.status, 400);
  assert.doesNotMatch(JSON.stringify(result.body), /dangerous_tool/);
});

test('创建游戏草稿（不调用 MCP）', async () => {
  const result = await getJson('/api/games', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: '测试游戏', prompt: '做一个像素跑酷', useMcp: false }),
  });
  assert.equal(result.status, 201);
  assert.equal(result.body.game.status, 'draft');
});

test('MCP 发布失败保留草稿，成功重试后才标记 ready', async (t) => {
  const { config } = await import('../src/config');
  const { mcpService } = await import('../src/services/mcpService');
  const enabled = config.mcp.enabled;
  t.after(() => { config.mcp.enabled = enabled; });
  config.mcp.enabled = true;
  t.mock.method(mcpService.client, 'ensureStarted', async () => {});
  let toolFailed = true;
  t.mock.method(mcpService.client, 'request', async (method: string, params: { name: string }) => {
    assert.equal(method, 'tools/call');
    assert.equal(params.name, 'openmotion_game_publish');
    return { isError: toolFailed, content: [] };
  });
  const created = await getJson('/api/games', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: '发布测试', prompt: 'demo' }),
  });
  assert.equal(created.status, 201);
  const path = `/api/games/${created.body.game.id}`;
  const failed = await getJson(`${path}/publish`, { method: 'POST' });
  assert.equal(failed.status, 502);
  const saved = await getJson(path);
  assert.equal(saved.body.game.status, 'draft');
  assert.deepEqual(saved.body.game.log, created.body.game.log);
  toolFailed = false;
  const retry = await getJson(`${path}/publish`, { method: 'POST' });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.game.status, 'ready');
});

test('诊断接口返回目录可写与计数', async () => {
  const { status, body } = await getJson('/api/diagnostics');
  assert.equal(status, 200);
  assert.equal(body.dirs.dataWritable, true);
  assert.equal(body.dirs.skillsWritable, true);
  assert.equal(body.counts.skills, 1);
  assert.ok(body.node.startsWith('v'));
});

test('普通用户只访问共享工作区，系统与 Skills 配置仅对管理员开放', async () => {
  const headers = { authorization: 'Bearer workspace-test' };
  assert.deepEqual((await getJson('/api/session', { headers })).body, { role: 'user' });
  assert.deepEqual((await getJson('/api/session')).body, { role: 'admin' });
  for (const path of ['settings', 'skills', 'agents', 'overview', 'diagnostics', 'mcp/status', 'builds']) {
    assert.equal((await getJson(`/api/${path}`, { headers })).status, 403, path);
  }
  assert.equal((await getJson('/api/settings', { headers, method: 'PUT' })).status, 403);
  assert.equal((await getJson('/api/skills/upload', { headers, method: 'POST' })).status, 403);
  assert.equal((await getJson('/api/skills')).status, 200);
  const result = await getJson('/api/games', {
    method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ title: '共享草稿', prompt: '种花', agentId: 'custom' }),
  });
  assert.equal(result.status, 201);
  const url = `/api/games/${result.body.game.id}`;
  assert.deepEqual(Object.keys(result.body.game).sort(), ['createdAt','id','prompt','status','title','updatedAt']);
  assert.deepEqual((await getJson(url, { headers })).body.game, result.body.game);
  assert.notEqual((await getJson(url)).body.game.agentId, 'custom');
  for (const action of ['publish', 'call', 'status', 'validate']) {
    assert.equal((await getJson(`${url}/${action}`, { headers, method: 'POST' })).status, 403);
  }
});

test('ADMIN_TOKEN 启用后拦截未授权请求', async () => {
  const { config } = await import('../src/config');
  config.adminToken = 'secret-token';
  try {
    const denied = await fetch(`${base}/api/overview`);
    assert.equal(denied.status, 401);

    const allowed = await getJson('/api/overview', {
      headers: { authorization: 'Bearer secret-token' },
    });
    assert.equal(allowed.status, 200);

    const health = await getJson('/api/health');
    assert.equal(health.status, 200);
    const noToken = await fetch(`${base}/api/overview`);
    assert.equal(noToken.status, 401);
    config.adminToken = '';
    const failClosed = await fetch(`${base}/api/overview`, {
      headers: { authorization: 'Bearer test-admin-token' },
    });
    assert.equal(failClosed.status, 401);
    config.adminToken = 'secret-token';
  } finally {
    config.adminToken = '';
  }
});

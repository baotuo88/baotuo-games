import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';

const PORT = Number(process.env.PORT || 3100);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.MOTION_DATA_DIR || '/app/opengame-data';
const MAX_BODY = Number(process.env.MCP_MAX_BODY_BYTES || 8 * 1_048_576);
const MAX_RESPONSE = Number(process.env.MCP_MAX_RESPONSE_BYTES || 32 * 1_048_576);
const TIMEOUT = Number(process.env.MCP_TIMEOUT_MS || 120_000);
const command = (process.env.MCP_COMMAND || 'node').trim();
const opengameEntry = process.env.OPENGAME_ENTRY || '/app/opengame';
const args = (process.env.MCP_ARGS || '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const authToken = process.env.MCP_AUTH_TOKEN || '';
if (!authToken) throw new Error('MCP_AUTH_TOKEN is required');

if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) throw new Error('PORT must be an integer from 0 to 65535');
if (!Number.isSafeInteger(MAX_BODY) || MAX_BODY < 1) throw new Error('MCP_MAX_BODY_BYTES must be a positive integer');
if (!Number.isSafeInteger(MAX_RESPONSE) || MAX_RESPONSE < 1) throw new Error('MCP_MAX_RESPONSE_BYTES must be a positive integer');
if (!Number.isSafeInteger(TIMEOUT) || TIMEOUT < 1) throw new Error('MCP_TIMEOUT_MS must be a positive integer');
if (!command) throw new Error('MCP_COMMAND is required');

type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
  method: string;
};

class Bridge {
  private child?: ChildProcessWithoutNullStreams;
  private pending = new Map<number, Pending>();
  private nextId = 1;
  private starting?: Promise<void>;
  private stderrBuffer = '';
  private stdoutBuffer = '';

  isRunning(): boolean {
    return Boolean(this.child && this.child.exitCode === null && !this.child.killed);
  }

  async ensureStarted(): Promise<void> {
    if (!this.isRunning()) {
      if (!this.starting) this.starting = this.spawnChild().finally(() => { this.starting = undefined; });
      await this.starting;
    }
  }

  private async spawnChild(): Promise<void> {
    const childEnv = { ...process.env };
    // Never forward the HTTP bridge credential to the stdio MCP child.
    delete childEnv.MCP_AUTH_TOKEN;
    delete childEnv.MCP_MAX_BODY_BYTES;
    childEnv.MOTION_DATA_DIR = DATA_DIR;
    childEnv.HOME = process.env.HOME || `${DATA_DIR}/home`;
    childEnv.TMPDIR = process.env.TMPDIR || `${DATA_DIR}/tmp`;

    const child = spawn(command, args, { cwd: opengameEntry, stdio: ['pipe', 'pipe', 'pipe'], env: childEnv });
    this.child = child;
    this.stderrBuffer = '';
    this.stdoutBuffer = '';
    child.stdout.on('data', chunk => this.handleStdout(chunk.toString()));
    child.stderr.on('data', chunk => { this.stderrBuffer = `${this.stderrBuffer}${chunk}`.slice(-4000); });

    const exited = (reason: Error) => {
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(reason);
      }
      this.pending.clear();
      if (this.child === child) this.child = undefined;
    };
    child.once('exit', (code, signal) => exited(new Error(`MCP process exited (${signal || code})`)));
    child.once('error', error => exited(error instanceof Error ? error : new Error('MCP process failed to start')));
  }

  private handleStdout(chunk: string): void {
    this.stdoutBuffer += chunk;
    if (Buffer.byteLength(this.stdoutBuffer, 'utf8') > MAX_RESPONSE) {
      const child = this.child;
      this.stdoutBuffer = '';
      const error = new Error('MCP stdout response exceeded size limit');
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(error);
      }
      this.pending.clear();
      child?.kill('SIGKILL');
      return;
    }

    let newline = this.stdoutBuffer.indexOf('\n');
    while (newline >= 0) {
      const line = this.stdoutBuffer.slice(0, newline).trim();
      this.stdoutBuffer = this.stdoutBuffer.slice(newline + 1);
      if (line) {
        try { this.handleMessage(JSON.parse(line)); } catch { /* Ignore non-JSON child stdout. */ }
      }
      newline = this.stdoutBuffer.indexOf('\n');
    }
  }

  private handleMessage(message: any): void {
    if (message?.id === undefined || message.id === null) return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    clearTimeout(pending.timer);
    if (message.error) pending.reject(Object.assign(new Error(message.error.message || 'MCP upstream error'), { jsonrpcCode: message.error.code }));
    else pending.resolve(message.result);
  }

  private send(payload: unknown): void {
    if (!this.child?.stdin.writable || !this.isRunning()) throw new Error('MCP connection unavailable');
    this.child.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  request(method: string, params: unknown): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(Object.assign(new Error(`MCP request timeout: ${method}`), { jsonrpcCode: -32001, retryable: true }));
      }, TIMEOUT);
      this.pending.set(id, { resolve, reject, timer, method });
      try { this.send({ jsonrpc: '2.0', id, method, params }); }
      catch (error) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error('MCP connection unavailable'));
      }
    });
  }

  notify(payload: unknown): void { this.send(payload); }

  async stop(): Promise<void> {
    const child = this.child;
    if (!child) return;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('MCP bridge restarting'));
    }
    this.pending.clear();
    const exited = child.exitCode !== null || child.signalCode !== null
      ? Promise.resolve()
      : once(child, 'exit').then(() => undefined);
    child.kill('SIGTERM');
    await Promise.race([exited, new Promise<void>(resolve => setTimeout(resolve, 500))]);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await Promise.race([exited, new Promise<void>(resolve => setTimeout(resolve, 500))]);
    }
    if (this.child === child) this.child = undefined;
  }
}

const bridge = new Bridge();
let queue: Promise<void> = Promise.resolve();

function authorized(request: IncomingMessage): boolean {
  return !authToken || request.headers.authorization === `Bearer ${authToken}`;
}

function sendJson(response: ServerResponse, status: number, data: unknown): void {
  if (response.destroyed || response.writableEnded) return;
  const json = JSON.stringify(data);
  response.statusCode = status;
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.setHeader('cache-control', 'no-store');
  response.setHeader('content-length', Buffer.byteLength(json));
  response.end(json);
}

function sendRpcError(response: ServerResponse, id: string | number, code: number, message: string): void {
  sendJson(response, 200, { jsonrpc: '2.0', id, error: { code, message } });
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let text = '';
    let oversized = false;
    let settled = false;
    request.on('data', chunk => {
      if (oversized) return;
      size += chunk.length;
      if (size > MAX_BODY) {
        oversized = true;
        settled = true;
        reject(Object.assign(new Error('request body too large'), { status: 413 }));
        request.destroy();
        return;
      }
      text += chunk.toString('utf8');
    });
    request.on('end', () => { if (!settled) { settled = true; resolve(text); } });
    request.on('error', error => { if (!settled) { settled = true; reject(error); } });
  });
}

async function enqueue<T>(operation: () => Promise<T>): Promise<T> {
  const result = queue.catch(() => undefined).then(operation);
  queue = result.then(() => undefined, () => undefined);
  return result;
}

const server = createServer(async (request, response) => {
  const pathname = new URL(request.url || '/', 'http://localhost').pathname;
  if (pathname === '/health' && request.method === 'GET') {
    try {
      await enqueue(() => bridge.ensureStarted());
      return sendJson(response, 200, { ok: true, running: bridge.isRunning() });
    } catch {
      return sendJson(response, 503, { ok: false, running: false });
    }
  }
  if (pathname === '/restart' && request.method === 'POST') {
    if (!authorized(request)) return sendJson(response, 401, { error: 'unauthorized' });
    try {
      await enqueue(async () => {
        await bridge.stop();
        await bridge.ensureStarted();
      });
      return sendJson(response, 200, { ok: true });
    } catch (error) {
      console.error('[mcp-bridge] restart failed:', error instanceof Error ? error.message : String(error));
      return sendJson(response, 502, { error: 'MCP restart failed' });
    }
  }
  if (pathname !== '/rpc' || request.method !== 'POST') return sendJson(response, 404, { error: 'not found' });
  if (!authorized(request)) return sendJson(response, 401, { error: 'unauthorized' });
  if (request.headers['content-type'] && !request.headers['content-type'].toLowerCase().includes('application/json')) {
    return sendJson(response, 415, { error: 'application/json required' });
  }

  let payload: any;
  try { payload = JSON.parse(await readBody(request)); }
  catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 413) {
      response.statusCode = 413;
      return response.end();
    }
    return sendJson(response, 400, { error: 'invalid JSON' });
  }
  if (!payload || payload.jsonrpc !== '2.0' || typeof payload.method !== 'string' || payload.method.length > 128) {
    return sendJson(response, 400, { error: 'invalid JSON-RPC request' });
  }
  const hasId = Object.prototype.hasOwnProperty.call(payload, 'id');
  if (hasId && !(typeof payload.id === 'string' || (typeof payload.id === 'number' && Number.isSafeInteger(payload.id) && payload.id >= 0))) {
    return sendJson(response, 400, { error: 'invalid JSON-RPC id' });
  }
  if (!hasId && payload.method !== 'notifications/initialized') {
    return sendJson(response, 400, { error: 'only notifications/initialized is supported without an id' });
  }
  if (hasId && payload.method.startsWith('notifications/')) {
    return sendJson(response, 400, { error: 'notifications must not include an id' });
  }
  if (payload.params !== undefined && (typeof payload.params !== 'object' || payload.params === null || Array.isArray(payload.params))) {
    return hasId ? sendRpcError(response, payload.id, -32602, 'params must be a JSON object') : sendJson(response, 400, { error: 'invalid notification params' });
  }

  try {
    const result = await enqueue(async () => {
      await bridge.ensureStarted();
      if (!hasId) {
        bridge.notify(payload);
        return undefined;
      }
      return bridge.request(payload.method, payload.params ?? {});
    });
    if (!hasId) {
      response.statusCode = 202;
      response.setHeader('cache-control', 'no-store');
      return response.end();
    }
    return sendJson(response, 200, { jsonrpc: '2.0', id: payload.id, result });
  } catch (error) {
    if (hasId) {
      const failure = error as { jsonrpcCode?: number; retryable?: boolean };
      const code = failure.jsonrpcCode ?? -32000;
      const extra = failure.retryable ? { data: { retryable: true } } : {};
      return sendJson(response, 200, { jsonrpc: '2.0', id: payload.id, error: { code, message: 'MCP upstream request failed', ...extra } });
    }
    return sendJson(response, 502, { error: 'MCP upstream request failed' });
  }
});

server.listen(PORT, HOST, () => console.log(`mcp-bridge listening on ${HOST}:${PORT}`));
const shutdown = async () => {
  server.close();
  await bridge.stop();
  process.exit(0);
};
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);

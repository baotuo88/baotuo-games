import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import readline from 'node:readline';
import { config } from '../config';
import type { McpTool } from '../types';

interface PendingRequest { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
type HttpResult = { status: number; body: any };

export class McpClient {
  private child?: ChildProcessWithoutNullStreams;
  private rl?: readline.Interface;
  private httpStarted = false;
  private pending = new Map<number, PendingRequest>();
  private nextId = 1;
  private initializing?: Promise<void>;
  private stderrBuffer = '';
  private toolsCache?: McpTool[];
  get stderr(): string { return this.stderrBuffer; }

  isRunning(): boolean {
    return config.mcp.transport === 'http' ? this.httpStarted : Boolean(this.child && this.child.exitCode === null && !this.child.killed);
  }

  async ensureStarted(): Promise<void> {
    if (config.mcp.transport === 'http' && this.httpStarted) {
      try {
        const health = await this.httpJson('/health', { method: 'GET' });
        if (health.status >= 200 && health.status < 300 && health.body?.ok && health.body?.running) return;
      } catch { /* Reinitialize below when the remote bridge has restarted. */ }
      this.httpStarted = false;
      this.toolsCache = undefined;
    }
    if (this.isRunning()) return;
    if (this.initializing) return this.initializing;
    this.initializing = this.start().finally(() => { this.initializing = undefined; });
    return this.initializing;
  }

  private async start(): Promise<void> {
    if (config.mcp.transport === 'http') return this.startHttp();
    if (!config.mcp.command) throw new Error('未配置 MCP_COMMAND');
    const env = { ...process.env };
    if (config.mcp.dataDir) env.MOTION_DATA_DIR = config.mcp.dataDir;
    const child = spawn(config.mcp.command, config.mcp.args, { stdio: ['pipe', 'pipe', 'pipe'], env });
    this.child = child;
    this.stderrBuffer = '';
    this.rl = readline.createInterface({ input: child.stdout });
    this.rl.on('line', line => this.handleLine(line));
    child.stderr.on('data', chunk => { this.stderrBuffer = `${this.stderrBuffer}${chunk.toString()}`.slice(-4000); });
    child.on('exit', () => { this.rejectAll(new Error('MCP 进程已退出')); this.child = undefined; this.toolsCache = undefined; });
    child.on('error', error => this.rejectAll(error instanceof Error ? error : new Error(String(error))));
    await this.request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'baotu-game-platform', version: '1.0.0' } });
    this.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  }

  private async startHttp(): Promise<void> {
    try {
      const restarted = await this.httpJson('/restart', { method: 'POST' });
      if (restarted.status < 200 || restarted.status >= 300) {
        const status = restarted.status === 401 ? 502 : restarted.status >= 500 ? 502 : restarted.status;
        throw Object.assign(new Error(status === 502 ? 'MCP HTTP bridge 重启失败' : `MCP HTTP bridge 重启失败 (${status})`), { status });
      }
      const health = await this.httpJson('/health', { method: 'GET' });
      if (health.status < 200 || health.status >= 300 || !health.body?.ok || !health.body?.running) throw new Error('MCP HTTP bridge 未就绪');
      await this.request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'baotu-game-platform', version: '1.0.0' } });
      const initialized = await this.httpJson('/rpc', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) });
      if (initialized.status < 200 || initialized.status >= 300) throw new Error('MCP HTTP initialized 通知失败');
      this.httpStarted = true;
    } catch (error) {
      this.httpStarted = false;
      this.toolsCache = undefined;
      if ((error as { status?: number })?.status === 401) throw Object.assign(new Error('MCP HTTP 认证失败，请检查 MCP_AUTH_TOKEN'), { status: 502 });
      throw error;
    }
  }

  private async httpJson(pathname: string, init: RequestInit): Promise<HttpResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.mcp.timeoutMs);
    try {
      const headers = new Headers(init.headers);
      headers.set('accept', 'application/json');
      if (config.mcp.authToken) headers.set('authorization', `Bearer ${config.mcp.authToken}`);
      const response = await fetch(`${config.mcp.url}${pathname}`, { ...init, headers, signal: controller.signal });
      if (response.status === 202 || response.status === 204) return { status: response.status, body: null };
      const text = await response.text();
      let body: any = null;
      if (text) { try { body = JSON.parse(text); } catch { throw new Error('MCP HTTP 响应格式无效'); } }
      return { status: response.status, body };
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw Object.assign(new Error('MCP HTTP 请求超时'), { status: 504, retryable: true });
      if (error instanceof Error && /MCP HTTP/.test(error.message)) {
        if (error.message.includes('超时')) Object.assign(error, { status: 504, retryable: true });
        throw error;
      }
      throw new Error('MCP HTTP 连接失败');
    } finally { clearTimeout(timer); }
  }

  private async requestHttp(method: string, params: unknown): Promise<any> {
    const id = this.nextId++;
    const response = await this.httpJson('/rpc', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) });
    if (response.status < 200 || response.status >= 300) {
      const status = response.status === 401 ? 502 : response.status >= 500 ? 502 : response.status;
      throw Object.assign(new Error(status === 502 ? 'MCP HTTP 上游请求失败' : `MCP HTTP 请求失败 (${status})`), { status });
    }
    const message = response.body;
    if (message?.jsonrpc !== '2.0' || message.id !== id) throw new Error('MCP HTTP 响应 ID 无效');
    if (message.error) {
      throw Object.assign(new Error('MCP 远程调用失败'), {
        status: message.error.code === -32602 ? 400 : 502,
        jsonrpcCode: message.error.code,
        retryable: message.error.data?.retryable === true,
      });
    }
    if (!Object.prototype.hasOwnProperty.call(message, 'result')) throw new Error('MCP HTTP 响应缺少 result');
    return message.result;
  }

  private handleLine(line: string): void {
    const trimmed = line.trim();
    if (!trimmed) return;
    let message: any;
    try { message = JSON.parse(trimmed); } catch { return; }
    if (message.id === undefined || message.id === null) return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    clearTimeout(pending.timer);
    if (message.error) pending.reject(new Error(message.error.message || 'MCP 调用失败'));
    else pending.resolve(message.result);
  }

  private send(payload: unknown): void {
    if (!this.child?.stdin.writable || this.child.exitCode !== null || this.child.killed) throw new Error('MCP 连接未就绪');
    this.child.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  request(method: string, params: unknown): Promise<any> {
    if (config.mcp.transport === 'http') return this.requestHttp(method, params);
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`MCP 请求超时: ${method}`)); }, config.mcp.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try { this.send({ jsonrpc: '2.0', id, method, params }); }
      catch (error) { this.pending.delete(id); clearTimeout(timer); reject(error instanceof Error ? error : new Error(String(error))); }
    });
  }

  private rejectAll(error: Error): void {
    for (const [id, pending] of this.pending) { clearTimeout(pending.timer); pending.reject(error); this.pending.delete(id); }
  }

  async listTools(force = false): Promise<McpTool[]> {
    if (this.toolsCache && !force) return this.toolsCache;
    await this.ensureStarted();
    const result = await this.request('tools/list', {});
    const tools: McpTool[] = Array.isArray(result?.tools) ? result.tools.map((tool: any) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema })) : [];
    this.toolsCache = tools;
    return tools;
  }

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    await this.ensureStarted();
    const result = await this.request('tools/call', { name, arguments: args });
    if (result?.isError === true) throw Object.assign(new Error('MCP 工具执行失败'), { status: 502 });
    return result;
  }

  async stop(): Promise<void> {
    this.rejectAll(new Error('MCP 连接已关闭'));
    this.rl?.close();
    const child = this.child;
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = new Promise<void>(resolve => child.once('exit', () => resolve()));
      child.kill('SIGTERM');
      await Promise.race([exited, new Promise<void>(resolve => setTimeout(resolve, 300))]);
      if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await Promise.race([exited, new Promise<void>(resolve => setTimeout(resolve, 300))]); }
    }
    this.child = undefined;
    this.httpStarted = false;
    this.toolsCache = undefined;
  }

  async reload(): Promise<void> { await this.stop(); if (config.mcp.transport === 'http') await this.ensureStarted(); }
}

export const mcpService = {
  enabled: () => config.mcp.enabled,
  client: new McpClient(),
  async status(): Promise<{ enabled: boolean; running: boolean; error?: string; stderr?: string }> {
    if (!config.mcp.enabled) return { enabled: false, running: false };
    try { await this.client.ensureStarted(); return { enabled: true, running: this.client.isRunning() }; }
    catch (error) { return { enabled: true, running: false, error: error instanceof Error ? error.message : String(error), stderr: this.client.stderr.slice(-1500) }; }
  },
  async listTools(force = false): Promise<McpTool[]> {
    if (!config.mcp.enabled) throw new Error('MCP 未启用，请设置 MCP_ENABLED=true');
    return this.client.listTools(force);
  },
  async callTool(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    if (!config.mcp.enabled) throw new Error('MCP 未启用，请设置 MCP_ENABLED=true');
    return this.client.callTool(name, args);
  },
  async reload(): Promise<void> { if (config.mcp.enabled) await this.client.reload(); },
  async shutdown(): Promise<void> { await this.client.stop(); },
};

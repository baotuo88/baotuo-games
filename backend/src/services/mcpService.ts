import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import readline from 'node:readline';
import { config } from '../config';
import type { McpTool } from '../types';

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export class McpClient {
  private child?: ChildProcessWithoutNullStreams;
  private rl?: readline.Interface;
  private pending = new Map<number, PendingRequest>();
  private nextId = 1;
  private initializing?: Promise<void>;
  private stderrBuffer = '';
  private toolsCache?: McpTool[];

  get stderr(): string {
    return this.stderrBuffer;
  }

  isRunning(): boolean {
    return Boolean(this.child && !this.child.killed);
  }

  async ensureStarted(): Promise<void> {
    if (this.isRunning()) return;
    if (this.initializing) return this.initializing;
    this.initializing = this.start().finally(() => {
      this.initializing = undefined;
    });
    return this.initializing;
  }

  private async start(): Promise<void> {
    if (!config.mcp.command) throw new Error('未配置 MCP_COMMAND');
    const env = { ...process.env };
    if (config.mcp.dataDir) env.MOTION_DATA_DIR = config.mcp.dataDir;

    const child = spawn(config.mcp.command, config.mcp.args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env,
    });
    this.child = child;
    this.stderrBuffer = '';

    this.rl = readline.createInterface({ input: child.stdout });
    this.rl.on('line', (line) => this.handleLine(line));
    child.stderr.on('data', (chunk) => {
      this.stderrBuffer = `${this.stderrBuffer}${chunk.toString()}`.slice(-4000);
    });
    child.on('exit', () => {
      this.rejectAll(new Error('MCP 进程已退出'));
      this.child = undefined;
      this.toolsCache = undefined;
    });
    child.on('error', (error) => {
      this.rejectAll(error instanceof Error ? error : new Error(String(error)));
    });

    await this.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'baotu-game-platform', version: '1.0.0' },
    });
    this.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  }

  private handleLine(line: string): void {
    const trimmed = line.trim();
    if (!trimmed) return;
    let message: any;
    try {
      message = JSON.parse(trimmed);
    } catch {
      return;
    }
    if (message.id === undefined || message.id === null) return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    clearTimeout(pending.timer);
    if (message.error) {
      pending.reject(new Error(message.error.message || 'MCP 调用失败'));
    } else {
      pending.resolve(message.result);
    }
  }

  private send(payload: unknown): void {
    if (!this.child?.stdin.writable) throw new Error('MCP 连接未就绪');
    this.child.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  request(method: string, params: unknown): Promise<any> {
    return new Promise<any>((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP 请求超时: ${method}`));
      }, config.mcp.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.send({ jsonrpc: '2.0', id, method, params });
      } catch (error) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private rejectAll(error: Error): void {
    for (const [id, pending] of this.pending.entries()) {
      clearTimeout(pending.timer);
      pending.reject(error);
      this.pending.delete(id);
    }
  }

  async listTools(force = false): Promise<McpTool[]> {
    if (this.toolsCache && !force) return this.toolsCache;
    await this.ensureStarted();
    const result = await this.request('tools/list', {});
    const tools: McpTool[] = Array.isArray(result?.tools)
      ? result.tools.map((tool: any) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        }))
      : [];
    this.toolsCache = tools;
    return tools;
  }

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    await this.ensureStarted();
    const result = await this.request('tools/call', { name, arguments: args });
    if (result?.isError === true) {
      throw Object.assign(new Error('MCP 工具执行失败'), { status: 502 });
    }
    return result;
  }

  async stop(): Promise<void> {
    this.rejectAll(new Error('MCP 连接已关闭'));
    this.rl?.close();
    if (this.child && !this.child.killed) {
      this.child.kill('SIGTERM');
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (this.child && !this.child.killed) this.child.kill('SIGKILL');
    }
    this.child = undefined;
    this.toolsCache = undefined;
  }

  async reload(): Promise<void> {
    await this.stop();
    await this.ensureStarted();
  }
}

export const mcpService = {
  enabled: () => config.mcp.enabled,
  client: new McpClient(),

  async status(): Promise<{ enabled: boolean; running: boolean; error?: string; stderr?: string }> {
    if (!config.mcp.enabled) return { enabled: false, running: false };
    try {
      await this.client.ensureStarted();
      return { enabled: true, running: this.client.isRunning() };
    } catch (error) {
      return {
        enabled: true,
        running: false,
        error: error instanceof Error ? error.message : String(error),
        stderr: this.client.stderr.slice(-1500),
      };
    }
  },

  async listTools(force = false): Promise<McpTool[]> {
    if (!config.mcp.enabled) throw new Error('MCP 未启用，请设置 MCP_ENABLED=true');
    return this.client.listTools(force);
  },

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    if (!config.mcp.enabled) throw new Error('MCP 未启用，请设置 MCP_ENABLED=true');
    return this.client.callTool(name, args);
  },

  async reload(): Promise<void> {
    if (!config.mcp.enabled) return;
    await this.client.reload();
  },

  async shutdown(): Promise<void> {
    await this.client.stop();
  },
};

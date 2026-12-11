import { spawn } from 'node:child_process';
import { agentStore } from '../store';
import { newId } from '../util/fs';
import type { AgentConfig, AgentInput } from '../types';

export interface MaskedAgent extends Omit<AgentConfig, 'apiKey'> {
  apiKeySet: boolean;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatResult {
  content: string;
  agentId: string;
  agentName: string;
  usage?: unknown;
}

const DEFAULT_TIMEOUT = 120_000;

export function maskAgent(agent: AgentConfig): MaskedAgent {
  const { apiKey, ...rest } = agent;
  return { ...rest, apiKeySet: Boolean(apiKey) };
}

function resolveApiKey(agent: AgentConfig): string {
  const raw = (agent.apiKey || '').trim();
  if (raw.startsWith('env:')) {
    return process.env[raw.slice(4)] || '';
  }
  return raw;
}

function normalizeBase(baseUrl: string | undefined, fallback: string): string {
  const value = (baseUrl || fallback).trim().replace(/\/+$/, '');
  return value;
}

async function requestJson(url: string, init: RequestInit, timeoutMs = DEFAULT_TIMEOUT): Promise<any> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`上游返回 ${response.status}: ${text.slice(0, 800)}`);
  }
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`上游返回了非 JSON 内容: ${text.slice(0, 200)}`);
  }
}

async function chatOpenAiCompatible(agent: AgentConfig, messages: ChatMessage[]): Promise<ChatResult> {
  const apiKey = resolveApiKey(agent);
  if (!apiKey) throw new Error('缺少 API Key');
  const base = normalizeBase(agent.baseUrl, 'https://api.openai.com/v1');
  const payload = {
    model: agent.model || 'gpt-4o-mini',
    messages: [
      ...(agent.systemPrompt ? [{ role: 'system', content: agent.systemPrompt }] : []),
      ...messages,
    ],
    temperature: agent.temperature ?? 0.7,
  };
  const data = await requestJson(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
  });
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') {
    throw new Error('未从上游响应中解析到内容');
  }
  return { content, agentId: agent.id, agentName: agent.name, usage: data.usage };
}

async function chatAnthropic(agent: AgentConfig, messages: ChatMessage[]): Promise<ChatResult> {
  const apiKey = resolveApiKey(agent);
  if (!apiKey) throw new Error('缺少 API Key');
  const base = normalizeBase(agent.baseUrl, 'https://api.anthropic.com/v1');
  const system = [
    agent.systemPrompt,
    ...messages.filter((m) => m.role === 'system').map((m) => m.content),
  ]
    .filter(Boolean)
    .join('\n\n');
  const payload = {
    model: agent.model || 'claude-3-5-sonnet-latest',
    max_tokens: 4096,
    temperature: agent.temperature ?? 0.7,
    system: system || undefined,
    messages: messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content })),
  };
  const data = await requestJson(`${base}/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(payload),
  });
  const content = Array.isArray(data?.content)
    ? data.content.map((block: any) => (block?.type === 'text' ? block.text : '')).join('')
    : '';
  if (!content) throw new Error('未从上游响应中解析到内容');
  return { content, agentId: agent.id, agentName: agent.name, usage: data.usage };
}

function chatCli(agent: AgentConfig, messages: ChatMessage[]): Promise<ChatResult> {
  if (!agent.command) throw new Error('CLI Agent 缺少 command 配置');
  const prompt = messages.map((m) => `[${m.role}] ${m.content}`).join('\n\n');
  return new Promise<ChatResult>((resolve, reject) => {
    const child = spawn(agent.command as string, agent.args || [], {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('CLI Agent 执行超时'));
    }, DEFAULT_TIMEOUT);
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`CLI Agent 退出码 ${code}: ${stderr.slice(0, 800)}`));
        return;
      }
      resolve({ content: stdout.trim(), agentId: agent.id, agentName: agent.name });
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

export async function runAgent(agent: AgentConfig, messages: ChatMessage[]): Promise<ChatResult> {
  switch (agent.kind) {
    case 'openai-compatible':
      return chatOpenAiCompatible(agent, messages);
    case 'anthropic':
      return chatAnthropic(agent, messages);
    case 'cli':
      return chatCli(agent, messages);
    default:
      throw new Error(`不支持的 Agent 类型: ${agent.kind}`);
  }
}

export const agentService = {
  async list(): Promise<MaskedAgent[]> {
    const agents = await agentStore.get();
    return agents.map(maskAgent);
  },

  async get(id: string): Promise<AgentConfig | undefined> {
    const agents = await agentStore.get();
    return agents.find((agent) => agent.id === id);
  },

  async getMasked(id: string): Promise<MaskedAgent | undefined> {
    const agent = await this.get(id);
    return agent ? maskAgent(agent) : undefined;
  },

  async create(input: AgentInput): Promise<MaskedAgent> {
    if (!input.name?.trim()) throw new Error('Agent 名称不能为空');
    const now = new Date().toISOString();
    const agent: AgentConfig = {
      id: newId('agent'),
      name: input.name.trim(),
      kind: input.kind,
      baseUrl: input.baseUrl?.trim(),
      apiKey: input.apiKey?.trim(),
      model: input.model?.trim(),
      command: input.command?.trim(),
      args: input.args,
      systemPrompt: input.systemPrompt,
      temperature: input.temperature,
      createdAt: now,
      updatedAt: now,
    };
    await agentStore.update((current) => [...current, agent]);
    return maskAgent(agent);
  },

  async update(id: string, input: Partial<AgentInput>): Promise<MaskedAgent> {
    const agents = await agentStore.get();
    const existing = agents.find((agent) => agent.id === id);
    if (!existing) throw new Error('Agent 不存在');
    const updated: AgentConfig = {
      ...existing,
      ...input,
      apiKey: input.apiKey === undefined ? existing.apiKey : input.apiKey.trim(),
      name: input.name?.trim() || existing.name,
      updatedAt: new Date().toISOString(),
    };
    await agentStore.set(agents.map((agent) => (agent.id === id ? updated : agent)));
    return maskAgent(updated);
  },

  async remove(id: string): Promise<void> {
    const agents = await agentStore.get();
    if (!agents.some((agent) => agent.id === id)) throw new Error('Agent 不存在');
    await agentStore.set(agents.filter((agent) => agent.id !== id));
  },

  async test(id: string): Promise<ChatResult> {
    const agent = await this.get(id);
    if (!agent) throw new Error('Agent 不存在');
    return runAgent(agent, [
      { role: 'user', content: '请用一句话回复：连接测试成功。' },
    ]);
  },

  async chat(id: string, messages: ChatMessage[]): Promise<ChatResult> {
    const agent = await this.get(id);
    if (!agent) throw new Error('Agent 不存在');
    if (!Array.isArray(messages) || messages.length === 0) {
      throw new Error('messages 不能为空');
    }
    return runAgent(agent, messages);
  },
};

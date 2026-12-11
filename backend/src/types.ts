export type AgentKind = 'openai-compatible' | 'anthropic' | 'cli';

export interface AgentConfig {
  id: string;
  name: string;
  kind: AgentKind;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  command?: string;
  args?: string[];
  systemPrompt?: string;
  temperature?: number;
  createdAt: string;
  updatedAt: string;
}

export interface AgentInput {
  name: string;
  kind: AgentKind;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  command?: string;
  args?: string[];
  systemPrompt?: string;
  temperature?: number;
}

export interface SkillManifest {
  name: string;
  source: 'github' | 'upload' | 'manual';
  repo?: string;
  ref?: string;
  path?: string;
  version?: string;
  commit?: string;
  description?: string;
  files: number;
  installedAt: string;
  updatedAt: string;
}

export interface SkillInstallInput {
  name: string;
  repo: string;
  ref?: string;
  path?: string;
}

export interface GameRecord {
  id: string;
  title: string;
  prompt: string;
  agentId?: string;
  status: 'draft' | 'building' | 'ready' | 'failed';
  mcpGameId?: string;
  brief?: string;
  log: string[];
  createdAt: string;
  updatedAt: string;
}

export interface BuildRecord {
  id: string;
  title: string;
  status: 'queued' | 'running' | 'success' | 'failure' | 'unknown';
  runId?: number;
  runUrl?: string;
  ref: string;
  images: string[];
  message?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformSettings {
  defaultAgentId?: string;
  defaultGameRepo?: string;
  skillsSourceRepo: string;
  skillsSourceRef: string;
  updatedAt: string;
}

export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

export interface AgentConfig {
  id: string;
  name: string;
  kind: 'openai-compatible' | 'anthropic' | 'cli';
  baseUrl?: string;
  model?: string;
  command?: string;
  args?: string[];
  systemPrompt?: string;
  temperature?: number;
  apiKeySet: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SkillManifest {
  name: string;
  source: 'github' | 'upload' | 'manual';
  repo?: string;
  ref?: string;
  path?: string;
  version?: string;
  commit?: string;
  files: number;
  installedAt: string;
  updatedAt: string;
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
  createdAt: string;
  updatedAt: string;
}

export interface McpStatus {
  enabled: boolean;
  running: boolean;
  error?: string;
  stderr?: string;
}

export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

export interface BuildConfig {
  owner: string;
  repo: string;
  workflow: string;
  ref: string;
  configured: boolean;
  imagePrefix: string;
}

export interface PlatformSettings {
  defaultAgentId?: string;
  defaultGameRepo?: string;
  skillsSourceRepo: string;
  skillsSourceRef: string;
  updatedAt: string;
}

export interface Overview {
  counts: { agents: number; skills: number; games: number; builds: number };
  mcp: McpStatus;
  build: BuildConfig;
  recentGames: GameRecord[];
}

const TOKEN_KEY = 'baotu_admin_token';

export function getToken(): string {
  return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token: string, remember = false): void {
  sessionStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(TOKEN_KEY);
  if (token) (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const REQUEST_TIMEOUT_MS = 15000;

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  const controller = init.signal ? null : new AbortController();
  const timeout = controller ? window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : undefined;
  const signal = init.signal || controller?.signal;
  const token = getToken();
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData)) {
    headers.set('content-type', 'application/json');
  }
  let response: Response;
  try {
    response = await fetch(`/api${path}`, { ...init, headers, signal });
  } finally {
    if (timeout !== undefined) window.clearTimeout(timeout);
  }
  const text = await response.text();
  let data: any = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!response.ok) {
    if (response.status === 401 && path !== '/session' && token === getToken()) {
      window.dispatchEvent(new Event('session-expired'));
    }
    throw new ApiError(data?.error || `请求失败 (${response.status})`, response.status);
  }
  return data as T;
}

function json(body: unknown): RequestInit {
  return { method: 'POST', body: JSON.stringify(body) };
}

export const api = {
  session: () => request<{ role: 'admin' | 'user' }>('/session'),
  health: () => request<{ ok: boolean }>('/health'),
  overview: () => request<any>('/overview'),
  diagnostics: () => request<any>('/diagnostics'),

  listAgents: () => request<{ agents: any[] }>('/agents'),
  createAgent: (body: unknown) => request<any>('/agents', json(body)),
  updateAgent: (id: string, body: unknown) =>
    request<any>(`/agents/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteAgent: (id: string) => request<any>(`/agents/${id}`, { method: 'DELETE' }),
  testAgent: (id: string) => request<any>(`/agents/${id}/test`, { method: 'POST' }),
  chatAgent: (id: string, messages: unknown[]) =>
    request<any>(`/agents/${id}/chat`, json({ messages })),

  listSkills: () => request<{ skills: any[] }>('/skills'),
  checkSkillUpdates: () => request<{ updates: any[] }>('/skills/updates/check'),
  installSkill: (body: unknown) => request<any>('/skills/install', json(body)),
  updateSkill: (name: string) => request<any>(`/skills/${name}/update`, { method: 'POST' }),
  skillFiles: (name: string) => request<{ files: string[] }>(`/skills/${name}/files`),
  skillFile: (name: string, filePath: string) =>
    request<{ path: string; content: string; size: number }>(
      `/skills/${name}/file?path=${encodeURIComponent(filePath)}`,
    ),
  uploadSkill: (form: FormData) =>
    request<any>('/skills/upload', { method: 'POST', body: form }),

  mcpStatus: () => request<any>('/mcp/status'),
  mcpTools: (refresh = false) => request<{ tools: any[] }>(`/mcp/tools${refresh ? '?refresh=1' : ''}`),
  mcpReload: () => request<any>('/mcp/reload', { method: 'POST' }),
  mcpCall: (name: string, args: unknown) => request<any>('/mcp/call', json({ name, args })),

  listGames: () => request<{ games: any[] }>('/games'),
  createGame: (body: unknown) => request<any>('/games', json(body)),
  getGame: (id: string) => request<any>(`/games/${id}`),
  callGameTool: (id: string, tool: string, args: unknown) =>
    request<any>(`/games/${id}/call`, json({ tool, args })),
  validateGame: (id: string) => request<any>(`/games/${id}/validate`, { method: 'POST' }),
  publishGame: (id: string) => request<any>(`/games/${id}/publish`, { method: 'POST' }),
  setGameStatus: (id: string, status: string) =>
    request<any>(`/games/${id}/status`, json({ status })),

  buildConfig: () => request<any>('/builds/config'),
  listBuilds: () => request<{ builds: any[] }>('/builds'),
  listRuns: () => request<{ runs: any[] }>('/builds/runs'),
  dispatchBuild: (body: { title?: string; ref?: string }) =>
    request<any>('/builds/dispatch', json(body)),
  syncBuilds: () => request<any>('/builds/sync', { method: 'POST' }),

  getSettings: () => request<any>('/settings'),
  updateSettings: (body: unknown) =>
    request<any>('/settings', { method: 'PUT', body: JSON.stringify(body) }),
};

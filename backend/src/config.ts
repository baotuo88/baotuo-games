import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

function loadEnv(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../.env'),
    path.resolve(__dirname, '../../.env'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      dotenv.config({ path: candidate });
      return;
    }
  }
  dotenv.config();
}

loadEnv();

function resolveDir(value: string | undefined, fallback: string): string {
  return path.resolve(process.cwd(), value && value.trim() ? value : fallback);
}

function readBool(value: string | undefined, fallback = false): boolean {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

export const config = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  adminToken: process.env.ADMIN_TOKEN || '',
  userToken: process.env.USER_TOKEN || '',
  dataDir: resolveDir(process.env.DATA_DIR, './data'),
  skillsDir: resolveDir(process.env.SKILLS_DIR, './skills'),
  corsOrigins: (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
  mcp: {
    enabled: readBool(process.env.MCP_ENABLED, false),
    transport: process.env.MCP_TRANSPORT === 'http' ? 'http' : 'stdio',
    url: (process.env.MCP_URL || 'http://opengame-mcp:3100').replace(/\/+$/, ''),
    authToken: process.env.MCP_AUTH_TOKEN || '',
    command: process.env.MCP_COMMAND || 'node',
    args: (process.env.MCP_ARGS || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
    dataDir: process.env.MOTION_DATA_DIR || '',
    timeoutMs: Number(process.env.MCP_TIMEOUT_MS || 120000),
  },
  github: {
    token: process.env.GITHUB_TOKEN || '',
    owner: process.env.GITHUB_OWNER || '',
    repo: process.env.GITHUB_REPO || '',
    workflow: process.env.GITHUB_WORKFLOW || 'docker.yml',
    ref: process.env.GITHUB_REF || 'main',
  },
  imagePrefix: process.env.IMAGE_PREFIX || 'ghcr.io/your-name/baotu-game',
};

export function ensureRuntimeDirs(): void {
  for (const dir of [config.dataDir, config.skillsDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

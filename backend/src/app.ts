import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import cors from 'cors';
import { config, ensureRuntimeDirs } from './config';
import { authMiddleware, requireAdmin } from './middleware/auth';
import { errorHandler, notFound } from './middleware/error';
import { rateLimit, requestLogger, securityHeaders } from './middleware/security';
import { agentStore, buildStore, gameStore, skillStore } from './store';
import { mcpService } from './services/mcpService';
import { buildService } from './services/buildService';
import agentsRouter from './routes/agents';
import skillsRouter from './routes/skills';
import mcpRouter from './routes/mcp';
import gamesRouter, { workspaceRouter } from './routes/games';
import buildsRouter from './routes/builds';
import settingsRouter from './routes/settings';

function isWritable(dir: string): boolean {
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function findFrontendDist(): string {
  const candidates = [
    path.resolve(process.cwd(), 'frontend/dist'),
    path.resolve(__dirname, '../../frontend/dist'),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) || '';
}

export function createApp(): Express {
  if (config.nodeEnv === 'production' && !config.adminToken) {
    throw new Error('生产环境必须配置 ADMIN_TOKEN');
  }
  if (config.mcp.enabled && config.mcp.transport === 'http' && !config.mcp.authToken) {
    throw new Error('HTTP MCP 模式必须设置 MCP_AUTH_TOKEN');
  }
  if (config.userToken && config.userToken === config.adminToken) {
    throw new Error('USER_TOKEN 必须与 ADMIN_TOKEN 不同');
  }
  ensureRuntimeDirs();
  const app = express();

  app.disable('x-powered-by');
  // Only trust explicitly configured proxy hops; arbitrary forwarded headers are client-controlled.
  app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 0));
  app.use(securityHeaders);
  app.use(
    cors({
      origin: config.corsOrigins.length ? config.corsOrigins : true,
      credentials: true,
    }),
  );
  app.use(requestLogger);

  const api = express.Router();
  api.use(rateLimit);

  api.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'baotu-game', time: new Date().toISOString() });
  });

  api.use(authMiddleware);
  api.use(express.json({ limit: '8mb' }));
  api.get('/session', (_req, res) => res.json({ role: res.locals.role }));
  api.use('/games', workspaceRouter);

  // Workspace access is opt-in. All remaining API handlers require an administrator.
  api.use(requireAdmin);
  api.get('/diagnostics', async (_req, res, next) => {
    try {
      const [agents, skills, games, builds] = await Promise.all([
        agentStore.get(),
        skillStore.get(),
        gameStore.get(),
        buildStore.get(),
      ]);
      const memory = process.memoryUsage();
      res.json({
        service: 'baotu-game',
        version: '1.0.0',
        node: process.version,
        uptimeSec: Math.round(process.uptime()),
        memoryMB: Math.round(memory.rss / 1024 / 1024),
        dirs: {
          data: config.dataDir,
          skills: config.skillsDir,
          dataWritable: isWritable(config.dataDir),
          skillsWritable: isWritable(config.skillsDir),
        },
        counts: {
          agents: agents.length,
          skills: skills.length,
          games: games.length,
          builds: builds.length,
        },
        mcp: await mcpService.status(),
        build: buildService.config(),
      });
    } catch (error) {
      next(error);
    }
  });

  api.get('/overview', async (_req, res, next) => {
    try {
      const [agents, skills, games, builds] = await Promise.all([
        agentStore.get(),
        skillStore.get(),
        gameStore.get(),
        buildStore.get(),
      ]);
      res.json({
        counts: {
          agents: agents.length,
          skills: skills.length,
          games: games.length,
          builds: builds.length,
        },
        mcp: await mcpService.status(),
        build: buildService.config(),
        recentGames: [...games]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 5),
      });
    } catch (error) {
      next(error);
    }
  });

  api.use('/agents', agentsRouter);
  api.use('/skills', skillsRouter);
  api.use('/mcp', mcpRouter);
  api.use('/games', gamesRouter);
  api.use('/builds', buildsRouter);
  api.use('/settings', settingsRouter);

  app.use('/api', api);

  const staticDir = findFrontendDist();
  if (staticDir) {
    app.use(express.static(staticDir, { maxAge: '7d', index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(path.join(staticDir, 'index.html'));
    });
  }

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

import { Router } from 'express';
import { asyncHandler } from '../util/async';
import { settingsStore } from '../store';
import { config } from '../config';
import type { PlatformSettings } from '../types';

const router = Router();

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({
      settings: await settingsStore.get(),
      runtime: {
        nodeEnv: config.nodeEnv,
        dataDir: config.dataDir,
        skillsDir: config.skillsDir,
        adminTokenEnabled: Boolean(config.adminToken),
        mcpEnabled: config.mcp.enabled,
        githubConfigured: Boolean(config.github.owner && config.github.repo && config.github.token),
        imagePrefix: config.imagePrefix,
      },
    });
  }),
);

router.put(
  '/',
  asyncHandler(async (req, res) => {
    const input = req.body as Partial<PlatformSettings>;
    const current = await settingsStore.get();
    const next: PlatformSettings = {
      ...current,
      ...input,
      updatedAt: new Date().toISOString(),
    };
    res.json({ settings: await settingsStore.set(next) });
  }),
);

export default router;

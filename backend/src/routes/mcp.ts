import { Router } from 'express';
import { asyncHandler } from '../util/async';
import { mcpService } from '../services/mcpService';

const router = Router();

router.get(
  '/status',
  asyncHandler(async (_req, res) => {
    res.json(await mcpService.status());
  }),
);

router.get(
  '/tools',
  asyncHandler(async (req, res) => {
    res.json({ tools: await mcpService.listTools(req.query.refresh === '1') });
  }),
);

router.post(
  '/reload',
  asyncHandler(async (_req, res) => {
    await mcpService.reload();
    res.json({ ok: true, status: await mcpService.status() });
  }),
);

router.post(
  '/call',
  asyncHandler(async (req, res) => {
    const { name, args } = req.body as { name: string; args?: Record<string, unknown> };
    if (!name) {
      res.status(400).json({ error: '缺少工具名称 name' });
      return;
    }
    res.json({ result: await mcpService.callTool(name, args || {}) });
  }),
);

export default router;

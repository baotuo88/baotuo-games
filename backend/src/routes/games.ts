import { Router } from 'express';
import { asyncHandler } from '../util/async';
import { gameService, type CreateGameInput } from '../services/gameService';

const router = Router();
const STATUSES = ['draft', 'building', 'ready', 'failed'];

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ games: await gameService.list() });
  }),
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const body = req.body as CreateGameInput & { useMcp?: boolean };
    if (body.useMcp) {
      try {
        const game = await gameService.createWithMcp(body);
        res.status(201).json({ game });
      } catch (error) {
        const game = (error as { game?: unknown }).game;
        res.status(502).json({
          error: error instanceof Error ? error.message : String(error),
          game,
        });
      }
      return;
    }
    res.status(201).json({ game: await gameService.create(body) });
  }),
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const game = await gameService.get(req.params.id);
    if (!game) {
      res.status(404).json({ error: '游戏不存在' });
      return;
    }
    res.json({ game });
  }),
);

router.post(
  '/:id/call',
  asyncHandler(async (req, res) => {
    const { tool, args } = req.body as { tool: string; args?: Record<string, unknown> };
    res.json({ result: await gameService.callTool(req.params.id, tool, args || {}) });
  }),
);

router.post(
  '/:id/validate',
  asyncHandler(async (req, res) => {
    res.json({ result: await gameService.validate(req.params.id) });
  }),
);

router.post(
  '/:id/publish',
  asyncHandler(async (req, res) => {
    res.json({ game: await gameService.publish(req.params.id) });
  }),
);

router.post(
  '/:id/status',
  asyncHandler(async (req, res) => {
    const { status } = req.body as { status: string };
    if (!STATUSES.includes(status)) {
      res.status(400).json({ error: `status 必须是 ${STATUSES.join(' / ')}` });
      return;
    }
    res.json({ game: await gameService.setStatus(req.params.id, status as never) });
  }),
);

export default router;

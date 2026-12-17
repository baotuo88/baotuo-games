import { Router } from 'express';
import { asyncHandler } from '../util/async';
import { gameService, type CreateGameInput } from '../services/gameService';
import type { GameRecord } from '../types';

function gameSummary({ id, title, prompt, status, createdAt, updatedAt }: GameRecord) {
  return { id, title, prompt, status, createdAt, updatedAt };
}

export const workspaceRouter = Router();
const router = Router();
const STATUSES = ['draft', 'building', 'ready', 'failed'];

workspaceRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const games = await gameService.list();
    res.json({ games: res.locals.role === 'admin' ? games : games.map(gameSummary) });
  }),
);

workspaceRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const body = req.body as CreateGameInput & { useMcp?: boolean };
    const admin = res.locals.role === 'admin';
    const input = admin ? body : {
      title: body.title,
      prompt: body.prompt,
      style: typeof body.style === 'string' ? body.style : undefined,
      playableAd: body.playableAd === true,
    };
    let game: GameRecord;
    if (admin ? body.useMcp : body.useMcp === true) {
      try {
        game = await gameService.createWithMcp(input);
      } catch (error) {
        const failed = (error as { game?: GameRecord } | null)?.game;
        const retryable = (error as { retryable?: boolean } | null)?.retryable === true;
        res.status(retryable ? 504 : 502).json({
          error: admin ? (error instanceof Error ? error.message : String(error)) : retryable ? '游戏生成超时，可查看项目状态后重试' : '游戏创建失败',
          ...(failed ? { game: admin ? failed : gameSummary(failed) } : {}),
          ...(retryable ? { retryable: true } : {}),
        });
        return;
      }
    } else {
      game = await gameService.create(input);
    }
    res.status(201).json({ game: admin ? game : gameSummary(game) });
  }),
);

workspaceRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const game = await gameService.get(req.params.id);
    if (!game) {
      res.status(404).json({ error: '游戏不存在' });
      return;
    }
    res.json({ game: res.locals.role === 'admin' ? game : gameSummary(game) });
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

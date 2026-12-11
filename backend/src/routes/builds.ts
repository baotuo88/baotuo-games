import { Router } from 'express';
import { asyncHandler } from '../util/async';
import { buildService } from '../services/buildService';

const router = Router();

router.get(
  '/config',
  asyncHandler(async (_req, res) => {
    res.json(buildService.config());
  }),
);

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ builds: await buildService.history() });
  }),
);

router.get(
  '/runs',
  asyncHandler(async (_req, res) => {
    res.json({ runs: await buildService.listRuns() });
  }),
);

router.get(
  '/runs/:runId',
  asyncHandler(async (req, res) => {
    res.json({ run: await buildService.getRun(Number(req.params.runId)) });
  }),
);

router.post(
  '/dispatch',
  asyncHandler(async (req, res) => {
    const { title, ref } = req.body as { title?: string; ref?: string };
    res.status(201).json({ build: await buildService.dispatch(title || '手动构建', ref) });
  }),
);

router.post(
  '/sync',
  asyncHandler(async (_req, res) => {
    res.json({ builds: await buildService.sync() });
  }),
);

export default router;

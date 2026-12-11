import { Router } from 'express';
import { asyncHandler } from '../util/async';
import { agentService } from '../services/agentService';
import type { AgentInput } from '../types';

const router = Router();
const KINDS = ['openai-compatible', 'anthropic', 'cli'];

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ agents: await agentService.list() });
  }),
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = req.body as AgentInput;
    if (!KINDS.includes(input.kind)) {
      res.status(400).json({ error: `kind 必须是 ${KINDS.join(' / ')}` });
      return;
    }
    res.status(201).json({ agent: await agentService.create(input) });
  }),
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const agent = await agentService.getMasked(req.params.id);
    if (!agent) {
      res.status(404).json({ error: 'Agent 不存在' });
      return;
    }
    res.json({ agent });
  }),
);

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const input = req.body as Partial<AgentInput>;
    if (input.kind && !KINDS.includes(input.kind)) {
      res.status(400).json({ error: `kind 必须是 ${KINDS.join(' / ')}` });
      return;
    }
    res.json({ agent: await agentService.update(req.params.id, input) });
  }),
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    await agentService.remove(req.params.id);
    res.json({ ok: true });
  }),
);

router.post(
  '/:id/test',
  asyncHandler(async (req, res) => {
    const result = await agentService.test(req.params.id);
    res.json(result);
  }),
);

router.post(
  '/:id/chat',
  asyncHandler(async (req, res) => {
    const { messages } = req.body as { messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> };
    res.json(await agentService.chat(req.params.id, messages || []));
  }),
);

export default router;

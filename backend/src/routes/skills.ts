import { Router } from 'express';
import multer from 'multer';
import { asyncHandler } from '../util/async';
import { skillsService } from '../services/skillsService';
import { mcpService } from '../services/mcpService';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const isZip =
      file.mimetype.includes('zip') ||
      file.originalname.toLowerCase().endsWith('.zip');
    callback(null, isZip);
  },
});

const router = Router();

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ skills: await skillsService.list() });
  }),
);

router.get(
  '/updates/check',
  asyncHandler(async (_req, res) => {
    res.json({ updates: await skillsService.checkUpdates() });
  }),
);

router.post(
  '/install',
  asyncHandler(async (req, res) => {
    const skill = await skillsService.installFromGitHub(req.body);
    await mcpService.reload().catch(() => undefined);
    res.status(201).json({ skill, mcpReloaded: mcpService.enabled() });
  }),
);

router.post(
  '/upload',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: '请上传 ZIP 文件（字段名 file）' });
      return;
    }
    const name = String(req.body.name || file.originalname.replace(/\.zip$/i, ''));
    const skill = await skillsService.uploadZip(name, file.buffer);
    await mcpService.reload().catch(() => undefined);
    res.status(201).json({ skill, mcpReloaded: mcpService.enabled() });
  }),
);

router.get(
  '/:name/files',
  asyncHandler(async (req, res) => {
    res.json({ files: await skillsService.listFiles(req.params.name) });
  }),
);

router.get(
  '/:name/file',
  asyncHandler(async (req, res) => {
    const relative = String(req.query.path || 'SKILL.md');
    res.json(await skillsService.readFile(req.params.name, relative));
  }),
);

router.post(
  '/:name/update',
  asyncHandler(async (req, res) => {
    const skill = await skillsService.update(req.params.name);
    await mcpService.reload().catch(() => undefined);
    res.json({ skill, mcpReloaded: mcpService.enabled() });
  }),
);

export default router;

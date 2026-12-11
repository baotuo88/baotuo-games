import type { NextFunction, Request, Response } from 'express';
import { config } from '../config';

export function authMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.path === '/health') {
    next();
    return;
  }
  const header = req.headers.authorization || '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const token = bearer || String(req.headers['x-admin-token'] || '');
  if (token && token === config.adminToken) {
    next();
    return;
  }
  res.status(401).json({ error: '未授权，请提供有效的 ADMIN_TOKEN' });
}

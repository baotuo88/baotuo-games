import type { NextFunction, Request, Response } from 'express';
import { config } from '../config';

export function authMiddleware(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const token = bearer || String(req.headers['x-admin-token'] || '');
  if (token && token === config.adminToken) {
    res.locals.role = 'admin';
  } else if (token && token === config.userToken) {
    res.locals.role = 'user';
  } else {
    res.status(401).json({ error: '未授权，请提供有效令牌' });
    return;
  }
  next();
}

export function requireAdmin(_req: Request, res: Response, next: NextFunction): void {
  if (res.locals.role !== 'admin') {
    res.status(403).json({ error: '需要管理员权限' });
    return;
  }
  next();
}

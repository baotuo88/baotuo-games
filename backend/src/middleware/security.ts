import type { NextFunction, Request, Response } from 'express';

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "media-src 'self' blob:",
      "connect-src 'self'",
      "font-src 'self' data:",
      "frame-ancestors 'none'",
    ].join('; '),
  );
  next();
}

interface Bucket {
  count: number;
  resetAt: number;
}

const WINDOW_MS = 60_000;
const configuredLimit = Number(process.env.RATE_LIMIT_PER_MINUTE ?? 300);
const MAX_REQUESTS = Number.isFinite(configuredLimit) && configuredLimit > 0 ? configuredLimit : 300;
const buckets = new Map<string, Bucket>();

const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets.entries()) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}, 60_000);
cleanup.unref?.();

export function rateLimit(req: Request, res: Response, next: NextFunction): void {
  if (MAX_REQUESTS <= 0 || req.path === '/health') {
    next();
    return;
  }
  // req.ip follows Express trust-proxy settings, which default to no trusted hops.
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    next();
    return;
  }
  bucket.count += 1;
  if (bucket.count > MAX_REQUESTS) {
    const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
    res.setHeader('Retry-After', String(retryAfter));
    res.status(429).json({ error: '请求过于频繁，请稍后再试' });
    return;
  }
  next();
}

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const startedAt = Date.now();
  res.on('finish', () => {
    if (!req.path.startsWith('/api')) return;
    const duration = Date.now() - startedAt;
    console.log(`[api] ${req.method} ${req.originalUrl} ${res.statusCode} ${duration}ms`);
  });
  next();
}

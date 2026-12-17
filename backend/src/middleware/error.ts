import type { NextFunction, Request, Response } from 'express';

export function notFound(_req: Request, res: Response): void {
  res.status(404).json({ error: '接口不存在' });
}

export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const candidate = error as { status?: number; statusCode?: number; type?: string; retryable?: boolean } | null;
  const code = Number(candidate?.statusCode ?? candidate?.status);
  if (candidate?.retryable === true || candidate?.type === 'request.aborted' || (error instanceof Error && /timeout|timed out|ETIMEDOUT/i.test(error.message))) {
    res.status(504).json({ error: '上游 MCP 请求超时，可查看项目状态后重试', retryable: true });
    return;
  }
  if (code === 502) {
    res.status(502).json({ error: '上游服务执行失败' });
    return;
  }
  const status = code >= 400 && code < 500 ? code : candidate?.type === 'entity.too.large' ? 413 : error instanceof Error ? 400 : 500;
  if (status >= 500) console.error('[api] internal error', error);
  res.status(status).json({ error: status === 500 ? '服务器内部错误' : '请求无效或无法处理' });
}

import { config } from './config';
import { createApp } from './app';
import { mcpService } from './services/mcpService';

const app = createApp();

const server = app.listen(config.port, () => {
  console.log(`[baotu-game] API 已启动: http://0.0.0.0:${config.port}`);
  if (!config.adminToken) {
    console.warn('[baotu-game] 警告：未设置 ADMIN_TOKEN，后台接口无鉴权保护');
  }
});

async function shutdown(signal: string): Promise<void> {
  console.log(`[baotu-game] 收到 ${signal}，正在关闭...`);
  server.close();
  await mcpService.shutdown().catch(() => undefined);
  setTimeout(() => process.exit(0), 500);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

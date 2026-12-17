import { gameStore, settingsStore } from '../store';
import { newId } from '../util/fs';
import { agentService } from './agentService';
import { mcpService } from './mcpService';
import type { GameRecord } from '../types';

export interface CreateGameInput {
  title: string;
  prompt: string;
  agentId?: string;
  style?: string;
  playableAd?: boolean;
  extraArgs?: Record<string, unknown>;
}

function appendLog(game: GameRecord, line: string): GameRecord {
  const entry = `[${new Date().toISOString()}] ${line}`;
  return { ...game, log: [...game.log, entry].slice(-200), updatedAt: new Date().toISOString() };
}

async function patchGame(id: string, patch: (game: GameRecord) => GameRecord): Promise<GameRecord> {
  let result: GameRecord | undefined;
  await gameStore.update((current) =>
    current.map((game) => {
      if (game.id !== id) return game;
      result = patch(game);
      return result;
    }),
  );
  if (!result) throw new Error('游戏不存在');
  return result;
}

function extractBrief(result: unknown): string {
  if (typeof result === 'string') return result;
  try {
    return JSON.stringify(result, null, 2);
  } catch {
    return String(result);
  }
}

function extractGameId(result: any): string | undefined {
  return result?.gameId || result?.id || result?.game?.id;
}

export const gameService = {
  async list(): Promise<GameRecord[]> {
    const games = await gameStore.get();
    return [...games].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async get(id: string): Promise<GameRecord | undefined> {
    const games = await gameStore.get();
    return games.find((game) => game.id === id);
  },

  async create(input: CreateGameInput): Promise<GameRecord> {
    if (!input.title?.trim()) throw new Error('游戏标题不能为空');
    if (!input.prompt?.trim()) throw new Error('创作提示词不能为空');
    const settings = await settingsStore.get();
    let game: GameRecord = {
      id: newId('game'),
      title: input.title.trim(),
      prompt: input.prompt.trim(),
      agentId: input.agentId || settings.defaultAgentId,
      status: 'draft',
      log: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    game = appendLog(game, '已创建游戏草稿');
    await gameStore.update((current) => [game, ...current]);
    return game;
  },

  async createWithMcp(input: CreateGameInput): Promise<GameRecord> {
    let game = await this.create(input);
    game = await patchGame(game.id, (current) => appendLog(current, '开始调用 OpenGame MCP 创建游戏'));
    try {
      const args: Record<string, unknown> = {
        title: game.title,
        prompt: game.prompt,
        ...(input.style ? { style: input.style } : {}),
        ...(input.playableAd ? { playableAd: true } : {}),
      };
      const result = await mcpService.callTool('openmotion_game_create', args);
      const mcpGameId = extractGameId(result);
      game = await patchGame(game.id, (current) =>
        appendLog(
          {
            ...current,
            status: 'building',
            mcpGameId,
            brief: extractBrief(result),
          },
          `MCP 创建成功${mcpGameId ? `，游戏 ID: ${mcpGameId}` : ''}`,
        ),
      );
    } catch (error) {
      game = await patchGame(game.id, (current) =>
        appendLog(
          { ...current, status: 'failed', brief: current.brief },
          `MCP 创建失败: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
      throw Object.assign(new Error(error instanceof Error ? error.message : String(error)), {
        game,
        status: (error as { retryable?: boolean } | null)?.retryable === true ? 504 : 502,
        retryable: (error as { retryable?: boolean } | null)?.retryable === true,
      });
    }

    if (game.agentId) {
      try {
        const agent = await agentService.get(game.agentId);
        if (agent) {
          const result = await agentService.chat(game.agentId, [
            {
              role: 'user',
              content: [
                '你是宝拓游戏平台的游戏策划助手。请基于以下游戏简报，输出一份可执行的开发计划（玩法循环、关卡、美术风格、验收标准）。',
                '',
                `标题：${game.title}`,
                `需求：${game.prompt}`,
                '',
                '游戏简报：',
                game.brief || '(暂无)',
              ].join('\n'),
            },
          ]);
          game = await patchGame(game.id, (current) =>
            appendLog({ ...current, brief: result.content }, 'AI Agent 已生成开发计划'),
          );
        }
      } catch (error) {
        game = await patchGame(game.id, (current) =>
          appendLog(current, `Agent 生成计划失败: ${error instanceof Error ? error.message : String(error)}`),
        );
      }
    }

    return game;
  },

  async callTool(id: string, tool: string, args: Record<string, unknown> = {}): Promise<unknown> {
    const game = await this.get(id);
    if (!game) throw new Error('游戏不存在');
    if (!tool) throw new Error('缺少 tool 名称');
    const allowedTools = new Set([
      'openmotion_game_read_file',
      'openmotion_game_validate',
      'openmotion_game_publish',
      'openmotion_game_list_files',
    ]);
    if (!allowedTools.has(tool)) throw new Error('不允许调用该 MCP 工具');
    const payload: Record<string, unknown> = { ...args };
    if (game.mcpGameId) payload.gameId = game.mcpGameId;
    const result = await mcpService.callTool(tool, payload);
    await patchGame(id, (current) => appendLog(current, `调用 MCP 工具 ${tool}`));
    return result;
  },

  async readFile(id: string, filePath: string): Promise<unknown> {
    return this.callTool(id, 'openmotion_game_read_file', { path: filePath });
  },

  async validate(id: string): Promise<unknown> {
    return this.callTool(id, 'openmotion_game_validate', {});
  },

  async publish(id: string): Promise<GameRecord> {
    await this.callTool(id, 'openmotion_game_publish', {});
    return patchGame(id, (current) =>
      appendLog({ ...current, status: 'ready' }, '已发布到本地游戏目录'),
    );
  },

  async setStatus(id: string, status: GameRecord['status']): Promise<GameRecord> {
    return patchGame(id, (current) => appendLog({ ...current, status }, `状态更新为 ${status}`));
  },
};

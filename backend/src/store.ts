import path from 'node:path';
import { config } from './config';
import { readJson, writeJson } from './util/fs';
import type {
  AgentConfig,
  BuildRecord,
  GameRecord,
  PlatformSettings,
  SkillManifest,
} from './types';

class JsonStore<T> {
  private cache: T | undefined;
  private readonly file: string;
  private readonly fallback: () => T;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(fileName: string, fallback: () => T) {
    this.file = path.join(config.dataDir, fileName);
    this.fallback = fallback;
  }

  async get(): Promise<T> {
    if (this.cache !== undefined) return this.cache;
    this.cache = await readJson<T>(this.file, this.fallback());
    return this.cache;
  }

  async set(value: T): Promise<T> {
    return this.enqueue(async () => {
      await writeJson(this.file, value);
      this.cache = value;
      return value;
    });
  }

  async update(mutator: (current: T) => T | Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      // Read only after entering the queue so concurrent read-modify-write calls
      // each observe the result committed by the preceding operation.
      const current = await this.get();
      const next = await mutator(current);
      await writeJson(this.file, next);
      this.cache = next;
      return next;
    });
  }

  private enqueue<R>(operation: () => Promise<R>): Promise<R> {
    const result = this.queue.then(operation);
    // Keep the queue usable after a failed operation, while propagating that
    // failure to its caller through result.
    this.queue = result.catch(() => undefined);
    return result;
  }
}

export const agentStore = new JsonStore<AgentConfig[]>('agents.json', () => []);
export const skillStore = new JsonStore<SkillManifest[]>('skills.json', () => []);
export const gameStore = new JsonStore<GameRecord[]>('games.json', () => []);
export const buildStore = new JsonStore<BuildRecord[]>('builds.json', () => []);
export const settingsStore = new JsonStore<PlatformSettings>('settings.json', () => ({
  skillsSourceRepo: 'nexu-io/opengame',
  skillsSourceRef: 'skills',
  updatedAt: new Date().toISOString(),
}));

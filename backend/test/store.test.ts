import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

async function freshStore<T>(initial: T): Promise<{ store: { get(): Promise<T>; update(fn: (current: T) => T | Promise<T>): Promise<T> }; file: string; cleanup: () => Promise<void> }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'baotu-store-test-'));
  const { config } = await import('../src/config');
  // Point the store at an isolated directory before importing its singleton.
  config.dataDir = dir;
  const storeModule = await import('../src/store');
  const file = path.join(dir, 'agents.json');
  await fs.writeFile(file, JSON.stringify(initial), 'utf8');
  // Use a dedicated instance via the public exported store; module instance
  // cache starts empty because this test runs in its own process/module context.
  const store = storeModule.agentStore;
  return { store, file, cleanup: () => fs.rm(dir, { recursive: true, force: true }) };
}

test('JSON store 并发更新串行提交且不丢数据', async () => {
  const { store, file, cleanup } = await freshStore<number[]>([]);
  try {
    await Promise.all(Array.from({ length: 80 }, (_, value) => store.update((current) => [...current, value])));
    const expected = Array.from({ length: 80 }, (_, value) => value).sort((a, b) => a - b);
    const saved = JSON.parse(await fs.readFile(file, 'utf8')) as number[];
    assert.deepEqual([...saved].sort((a, b) => a - b), expected);
    assert.deepEqual([...(await store.get())].sort((a, b) => a - b), expected);
  } finally {
    await cleanup();
  }
});

import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import AdmZip from 'adm-zip';
import { config } from '../config';
import { skillStore } from '../store';
import { assertSafeRelativePath, isInside, newId } from '../util/fs';
import type { SkillInstallInput, SkillManifest } from '../types';

const SKILL_NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

function assertSkillName(name: string): string {
  const value = (name || '').trim();
  if (!SKILL_NAME_PATTERN.test(value)) {
    throw new Error('Skill 名称只能包含字母、数字、点、下划线和短横线');
  }
  return value;
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    accept: 'application/vnd.github+json',
    'user-agent': 'baotu-game-platform',
  };
  if (config.github.token) headers.authorization = `Bearer ${config.github.token}`;
  return headers;
}

async function resolveCommit(repo: string, ref: string): Promise<string | undefined> {
  try {
    const response = await fetch(`https://api.github.com/repos/${repo}/commits/${encodeURIComponent(ref)}`, {
      headers: githubHeaders(),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) return undefined;
    const data = (await response.json()) as { sha?: string };
    return data.sha;
  } catch {
    return undefined;
  }
}

async function downloadTarball(repo: string, ref: string, target: string): Promise<void> {
  const response = await fetch(`https://codeload.github.com/${repo}/tar.gz/${encodeURIComponent(ref)}`, {
    headers: githubHeaders(),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) {
    throw new Error(`下载仓库失败 (${response.status})，请确认仓库与 ref 是否正确`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  await fs.writeFile(target, buffer);
}

function extractTarball(file: string, targetDir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('tar', ['-xzf', file, '-C', targetDir], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`解压失败: ${stderr.slice(0, 500)}`));
    });
  });
}

async function replaceDirectory(source: string, destination: string): Promise<void> {
  const parent = path.dirname(destination);
  await fs.mkdir(parent, { recursive: true });
  const staging = path.join(parent, `.staging-${path.basename(destination)}-${Date.now()}`);
  await fs.cp(source, staging, { recursive: true });
  let previous: string | undefined;
  try {
    await fs.access(destination);
    previous = path.join(parent, `.backup-${path.basename(destination)}-${Date.now()}`);
    await fs.rename(destination, previous);
  } catch {
    previous = undefined;
  }
  await fs.rename(staging, destination);
  if (previous) {
    try {
      await fs.rm(previous, { recursive: true, force: true });
    } catch {
      // 备份清理失败不影响安装结果
    }
  }
}

async function countFiles(dir: string): Promise<number> {
  let count = 0;
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) count += await countFiles(path.join(dir, entry.name));
    else count += 1;
  }
  return count;
}

async function upsertManifest(manifest: SkillManifest): Promise<SkillManifest> {
  const skills = await skillStore.get();
  const existing = skills.find((item) => item.name === manifest.name);
  const next = existing
    ? skills.map((item) =>
        item.name === manifest.name
          ? { ...manifest, installedAt: item.installedAt, updatedAt: new Date().toISOString() }
          : item,
      )
    : [
        ...skills,
        { ...manifest, installedAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      ];
  await skillStore.set(next);
  return next.find((item) => item.name === manifest.name) as SkillManifest;
}

function resolveSkillDir(name: string): string {
  const dir = path.join(config.skillsDir, assertSkillName(name));
  if (!isInside(config.skillsDir, dir)) throw new Error('Skill 目录越界');
  return dir;
}

async function walkFiles(
  dir: string,
  base: string,
  output: string[],
  limit: number,
): Promise<void> {
  if (output.length >= limit) return;
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (output.length >= limit) return;
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkFiles(full, base, output, limit);
    } else if (entry.isFile()) {
      output.push(path.relative(base, full).split(path.sep).join('/'));
    }
  }
}

const MAX_PREVIEW_BYTES = 256 * 1024;

export const skillsService = {
  async list(): Promise<SkillManifest[]> {
    const skills = await skillStore.get();
    const entries = await fs.readdir(config.skillsDir, { withFileTypes: true }).catch(() => []);
    const known = new Map(skills.map((item) => [item.name, item]));
    const result: SkillManifest[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const existing = known.get(entry.name);
      if (existing) {
        result.push(existing);
      } else {
        result.push({
          name: entry.name,
          source: 'manual',
          files: await countFiles(path.join(config.skillsDir, entry.name)),
          installedAt: new Date(0).toISOString(),
          updatedAt: new Date(0).toISOString(),
        });
      }
    }
    return result.sort((a, b) => a.name.localeCompare(b.name));
  },

  async installFromGitHub(input: SkillInstallInput): Promise<SkillManifest> {
    const name = assertSkillName(input.name);
    const repo = input.repo?.trim();
    if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) {
      throw new Error('repo 需为 owner/repo 格式');
    }
    const ref = (input.ref || 'main').trim();
    const subPath = input.path ? assertSafeRelativePath(input.path) : '';

    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'baotu-skill-'));
    try {
      const tarball = path.join(tempRoot, 'repo.tar.gz');
      const extracted = path.join(tempRoot, 'extract');
      await fs.mkdir(extracted, { recursive: true });
      await downloadTarball(repo, ref, tarball);
      await extractTarball(tarball, extracted);

      const topLevel = (await fs.readdir(extracted, { withFileTypes: true })).filter((item) =>
        item.isDirectory(),
      );
      if (topLevel.length !== 1) {
        throw new Error('仓库压缩包结构异常，无法定位根目录');
      }
      const repoRoot = path.join(extracted, topLevel[0].name);
      const source = subPath ? path.join(repoRoot, subPath) : repoRoot;
      if (!isInside(repoRoot, source)) {
        throw new Error('目标路径越界');
      }
      const stat = await fs.stat(source).catch(() => undefined);
      if (!stat?.isDirectory()) {
        throw new Error(`仓库中不存在目录: ${subPath || '(根目录)'}`);
      }

      const destination = path.join(config.skillsDir, name);
      if (!isInside(config.skillsDir, destination)) {
        throw new Error('Skill 目录越界');
      }
      await replaceDirectory(source, destination);
      const commit = await resolveCommit(repo, ref);

      return await upsertManifest({
        name,
        source: 'github',
        repo,
        ref,
        path: subPath,
        commit,
        version: commit ? commit.slice(0, 7) : ref,
        files: await countFiles(destination),
        installedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
    }
  },

  async uploadZip(nameInput: string, buffer: Buffer): Promise<SkillManifest> {
    const name = assertSkillName(nameInput);
    if (!buffer?.length) throw new Error('上传文件为空');
    const zip = new AdmZip(buffer);
    const entries = zip.getEntries();
    if (!entries.length) throw new Error('ZIP 包为空');
    const MAX_ZIP_ENTRIES = 2000;
    const MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
    const MAX_ENTRY_BYTES = 20 * 1024 * 1024;
    if (entries.length > MAX_ZIP_ENTRIES) throw new Error('ZIP 文件数量超过限制');
    let declaredTotal = 0;
    for (const entry of entries) {
      const size = Number(entry.header.size);
      if (!Number.isFinite(size) || size < 0 || size > MAX_ENTRY_BYTES) throw new Error('ZIP 单文件大小超过限制');
      declaredTotal += size;
      if (declaredTotal > MAX_UNCOMPRESSED_BYTES) throw new Error('ZIP 解压后大小超过限制');
    }

    const destination = path.join(config.skillsDir, name);
    if (!isInside(config.skillsDir, destination)) throw new Error('Skill 目录越界');

    const topLevels = new Set<string>();
    for (const entry of entries) {
      const entryName = entry.entryName.replace(/\\/g, '/');
      if (!entryName || entryName === '/') continue;
      assertSafeRelativePath(entryName.replace(/\/$/, ''));
      const first = entryName.split('/')[0];
      if (first) topLevels.add(first);
    }
    const stripPrefix = topLevels.size === 1 ? `${[...topLevels][0]}/` : '';

    const staging = path.join(config.skillsDir, `.upload-${newId('tmp')}`);
    await fs.mkdir(staging, { recursive: true });
    try {
      for (const entry of entries) {
        const entryName = entry.entryName.replace(/\\/g, '/');
        if (entry.isDirectory) continue;
        const relative = stripPrefix && entryName.startsWith(stripPrefix)
          ? entryName.slice(stripPrefix.length)
          : entryName;
        if (!relative) continue;
        const safe = assertSafeRelativePath(relative);
        const targetFile = path.join(staging, safe);
        if (!isInside(staging, targetFile)) throw new Error('ZIP 包含越界路径');
        await fs.mkdir(path.dirname(targetFile), { recursive: true });
        const data = entry.getData();
        if (data.length > MAX_ENTRY_BYTES || data.length > Number(entry.header.size)) throw new Error('ZIP 解压数据异常或超过限制');
        await fs.writeFile(targetFile, data);
      }
      await replaceDirectory(staging, destination);
    } finally {
      await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    }

    return upsertManifest({
      name,
      source: 'upload',
      version: 'uploaded',
      files: await countFiles(destination),
      installedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  },

  async update(nameInput: string): Promise<SkillManifest> {
    const name = assertSkillName(nameInput);
    const skills = await skillStore.get();
    const manifest = skills.find((item) => item.name === name);
    if (!manifest) throw new Error('Skill 不存在');
    if (manifest.source !== 'github' || !manifest.repo) {
      throw new Error('仅支持更新来自 GitHub 的 Skill，请重新上传 ZIP');
    }
    return this.installFromGitHub({
      name,
      repo: manifest.repo,
      ref: manifest.ref || 'main',
      path: manifest.path,
    });
  },

  async checkUpdates(): Promise<Array<{ name: string; current?: string; latest?: string; hasUpdate: boolean }>> {
    const skills = await skillStore.get();
    const results: Array<{ name: string; current?: string; latest?: string; hasUpdate: boolean }> = [];
    for (const skill of skills) {
      if (skill.source !== 'github' || !skill.repo) {
        results.push({ name: skill.name, current: skill.version, hasUpdate: false });
        continue;
      }
      const latest = await resolveCommit(skill.repo, skill.ref || 'main');
      results.push({
        name: skill.name,
        current: skill.commit,
        latest,
        hasUpdate: Boolean(latest && latest !== skill.commit),
      });
    }
    return results;
  },

  async listFiles(name: string): Promise<string[]> {
    const dir = resolveSkillDir(name);
    const stat = await fs.stat(dir).catch(() => undefined);
    if (!stat?.isDirectory()) throw new Error('Skill 不存在');
    const files: string[] = [];
    await walkFiles(dir, dir, files, 1000);
    return files.sort();
  },

  async readFile(name: string, relativePath: string): Promise<{ path: string; content: string; size: number }> {
    const dir = resolveSkillDir(name);
    const safeRelative = assertSafeRelativePath(relativePath || 'SKILL.md');
    const target = path.join(dir, safeRelative);
    if (!isInside(dir, target)) throw new Error('文件路径越界');
    const stat = await fs.stat(target).catch(() => undefined);
    if (!stat?.isFile()) throw new Error('文件不存在');
    if (stat.size > MAX_PREVIEW_BYTES) throw new Error('文件过大，无法预览');
    const buffer = await fs.readFile(target);
    if (buffer.includes(0)) throw new Error('二进制文件不支持预览');
    return { path: safeRelative, content: buffer.toString('utf8'), size: stat.size };
  },
};

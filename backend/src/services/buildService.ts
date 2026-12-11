import { config } from '../config';
import { buildStore } from '../store';
import { newId } from '../util/fs';
import type { BuildRecord } from '../types';

interface GitHubRun {
  id: number;
  status: string;
  conclusion: string | null;
  html_url: string;
  head_branch: string;
  created_at: string;
}

function requireGithub(): { owner: string; repo: string; token: string } {
  const { owner, repo, token } = config.github;
  if (!owner || !repo) throw new Error('请配置 GITHUB_OWNER 与 GITHUB_REPO');
  if (!token) throw new Error('请配置 GITHUB_TOKEN 以触发自动构建');
  return { owner, repo, token };
}

async function githubApi(pathname: string, init: RequestInit = {}): Promise<any> {
  const { token } = requireGithub();
  const response = await fetch(`https://api.github.com${pathname}`, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'x-github-api-version': '2022-11-28',
      'content-type': 'application/json',
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`GitHub API ${response.status}: ${text.slice(0, 500)}`);
  }
  return text ? JSON.parse(text) : {};
}

function mapStatus(run: GitHubRun): BuildRecord['status'] {
  if (run.status === 'completed') {
    if (run.conclusion === 'success') return 'success';
    if (run.conclusion === 'failure' || run.conclusion === 'cancelled') return 'failure';
    return 'unknown';
  }
  if (run.status === 'in_progress') return 'running';
  if (run.status === 'queued' || run.status === 'waiting' || run.status === 'requested') {
    return 'queued';
  }
  return 'unknown';
}

export const buildService = {
  config() {
    return {
      owner: config.github.owner,
      repo: config.github.repo,
      workflow: config.github.workflow,
      ref: config.github.ref,
      configured: Boolean(config.github.owner && config.github.repo && config.github.token),
      imagePrefix: config.imagePrefix,
    };
  },

  async dispatch(title: string, ref?: string): Promise<BuildRecord> {
    const { owner, repo } = requireGithub();
    const branch = (ref || config.github.ref || 'main').trim();
    await githubApi(
      `/repos/${owner}/${repo}/actions/workflows/${encodeURIComponent(config.github.workflow)}/dispatches`,
      {
        method: 'POST',
        body: JSON.stringify({
          ref: branch,
          inputs: { title: title || 'manual build' },
        }),
      },
    );

    const record: BuildRecord = {
      id: newId('build'),
      title: title || '手动构建',
      status: 'queued',
      ref: branch,
      images: [`${config.imagePrefix}-backend:${branch}`, `${config.imagePrefix}-frontend:${branch}`],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    try {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      const runs = await this.listRuns();
      if (runs[0]) {
        record.runId = runs[0].id;
        record.runUrl = runs[0].url;
        record.status = runs[0].status;
      }
    } catch {
      // 触发成功但暂时无法读取运行记录，后续可通过同步刷新
    }
    await buildStore.update((current) => [record, ...current].slice(0, 100));
    return record;
  },

  async listRuns(): Promise<any[]> {
    const { owner, repo } = requireGithub();
    const data = await githubApi(
      `/repos/${owner}/${repo}/actions/workflows/${encodeURIComponent(config.github.workflow)}/runs?per_page=20`,
    );
    return (data.workflow_runs || []).map((run: GitHubRun) => ({
      id: run.id,
      status: mapStatus(run),
      conclusion: run.conclusion,
      branch: run.head_branch,
      url: run.html_url,
      createdAt: run.created_at,
    }));
  },

  async getRun(runId: number): Promise<any> {
    const { owner, repo } = requireGithub();
    const run = (await githubApi(`/repos/${owner}/${repo}/actions/runs/${runId}`)) as GitHubRun;
    return {
      id: run.id,
      status: mapStatus(run),
      conclusion: run.conclusion,
      branch: run.head_branch,
      url: run.html_url,
      createdAt: run.created_at,
    };
  },

  async sync(): Promise<BuildRecord[]> {
    const builds = await buildStore.get();
    if (!config.github.owner || !config.github.repo || !config.github.token) return builds;
    let runs: any[] = [];
    try {
      runs = await this.listRuns();
    } catch {
      return builds;
    }
    const byRunId = new Map<number, any>(runs.map((run) => [run.id, run]));
    const updated = builds.map((build) => {
      if (build.runId && byRunId.has(build.runId)) {
        const run = byRunId.get(build.runId);
        return {
          ...build,
          status: run.status,
          runUrl: run.url,
          updatedAt: new Date().toISOString(),
        };
      }
      return build;
    });
    return buildStore.set(updated);
  },

  async history(): Promise<BuildRecord[]> {
    return buildStore.get();
  },
};

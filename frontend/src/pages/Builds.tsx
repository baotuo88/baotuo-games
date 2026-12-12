import { Hammer, History, Rocket, RefreshCw } from 'lucide-react';
import { LibraryAction, LibraryPanel } from '../components/LibraryAction';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Empty, Field, StatusBadge, fmtTime, type Notify } from '../components/ui';
import type { BuildConfig, BuildRecord } from '../types';

export default function Builds({ notify, refreshOverview }: { notify: Notify; refreshOverview: () => void }) {
  const [config, setConfig] = useState<BuildConfig | null>(null);
  const [builds, setBuilds] = useState<BuildRecord[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [ref, setRef] = useState('main');
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    try {
      const [configData, buildData] = await Promise.all([api.buildConfig(), api.listBuilds()]);
      setConfig(configData as BuildConfig);
      setBuilds(buildData.builds as BuildRecord[]);
      if ((configData as BuildConfig).configured) {
        try {
          const runData = await api.listRuns();
          setRuns(runData.runs);
        } catch {
          setRuns([]);
        }
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : '加载失败', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!config?.configured) return;
    const timer = window.setInterval(() => {
      void load();
    }, 20000);
    return () => window.clearInterval(timer);
  }, [config?.configured]);

  const dispatch = async () => {
    setBusy('dispatch');
    try {
      await api.dispatchBuild({ title: title.trim() || '宝拓游戏手动构建', ref: ref.trim() || 'main' });
      notify('已触发 GitHub Actions 构建', 'success');
      setTitle('');
      await load();
      refreshOverview();
    } catch (error) {
      notify(error instanceof Error ? error.message : '触发失败', 'error');
    } finally {
      setBusy(null);
    }
  };

  const sync = async () => {
    setBusy('sync');
    try {
      const data = await api.syncBuilds();
      setBuilds(data.builds as BuildRecord[]);
      notify('构建状态已同步', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : '同步失败', 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">自动构建</div>
          <div className="page-desc">
            通过 GitHub Actions 构建并推送前后端 Docker 镜像到镜像仓库。配置 GITHUB_TOKEN / OWNER / REPO 后即可在此触发。
          </div>
        </div>
        <div className="row">
          <LibraryAction label="同步构建状态" tone="secondary" onClick={() => void sync()}><RefreshCw />同步状态</LibraryAction>
        </div>
      </div>

      <LibraryPanel id="build-settings" title="构建配置" icon={Hammer}>
        {config ? (
          <>
            <div className="kv">
              <span>仓库</span>
              <span>{config.owner && config.repo ? `${config.owner}/${config.repo}` : '未配置'}</span>
            </div>
            <div className="kv">
              <span>Workflow</span>
              <span className="mono">{config.workflow}</span>
            </div>
            <div className="kv">
              <span>默认分支</span>
              <span className="mono">{config.ref}</span>
            </div>
            <div className="kv">
              <span>镜像前缀</span>
              <span className="mono">{config.imagePrefix}-backend / -frontend</span>
            </div>
            {!config.configured && (
              <div className="alert warn" style={{ marginTop: 12 }}>
                未配置 GitHub Token 或仓库信息，无法触发自动构建。请在 .env 中设置 GITHUB_TOKEN、GITHUB_OWNER、GITHUB_REPO。
              </div>
            )}
          </>
        ) : (
          <Empty text="加载中..." />
        )}
      </LibraryPanel>

      <LibraryPanel id="build-trigger" title="触发构建" icon={Rocket}>
        <div className="grid cols-2">
          <Field label="构建说明">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：发布 v1.2.0" />
          </Field>
          <Field label="分支 / Ref">
            <input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="main" />
          </Field>
        </div>
        <button className="btn primary" disabled={busy === 'dispatch' || !config?.configured} onClick={() => void dispatch()}>
          {busy === 'dispatch' ? '触发中...' : '触发 GitHub Actions'}
        </button>
      </LibraryPanel>

      <LibraryPanel id="build-history" title="构建记录" icon={History} count={builds.length}>
        {loading ? (
          <Empty text="加载中..." />
        ) : builds.length === 0 ? (
          <Empty text="暂无构建记录。" />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>说明</th>
                <th>状态</th>
                <th>分支</th>
                <th>Run</th>
                <th>时间</th>
              </tr>
            </thead>
            <tbody>
              {builds.map((build) => (
                <tr key={build.id}>
                  <td>{build.title}</td>
                  <td>
                    <StatusBadge status={build.status} />
                  </td>
                  <td className="mono">{build.ref}</td>
                  <td>
                    {build.runUrl ? (
                      <a href={build.runUrl} target="_blank" rel="noreferrer">
                        #{build.runId}
                      </a>
                    ) : (
                      <span className="muted">-</span>
                    )}
                  </td>
                  <td className="muted small">{fmtTime(build.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </LibraryPanel>

      {runs.length > 0 && (
        <LibraryPanel id="recent-workflows" title="最近 Workflow 运行" icon={History} count={runs.length}>
          <table className="table">
            <thead>
              <tr>
                <th>Run</th>
                <th>状态</th>
                <th>分支</th>
                <th>时间</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <tr key={run.id}>
                  <td>
                    <a href={run.url} target="_blank" rel="noreferrer">
                      #{run.id}
                    </a>
                  </td>
                  <td>
                    <StatusBadge status={run.status} />
                  </td>
                  <td className="mono">{run.branch}</td>
                  <td className="muted small">{fmtTime(run.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </LibraryPanel>
      )}
    </>
  );
}

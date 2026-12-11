import { useEffect, useState } from 'react';
import { api, getToken, setToken } from '../api';
import { Field, fmtTime, type Notify } from '../components/ui';
import type { AgentConfig, PlatformSettings } from '../types';

export default function Settings({
  notify,
  refreshOverview,
  overview,
}: {
  notify: Notify;
  refreshOverview: () => void;
  overview: any;
}) {
  const [agents, setAgents] = useState<AgentConfig[]>([]);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [runtime, setRuntime] = useState<any>(null);
  const [diagnostics, setDiagnostics] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [token, setTokenValue] = useState(getToken());

  const load = async () => {
    try {
      const [agentData, settingsData, diagnosticsData] = await Promise.all([
        api.listAgents(),
        api.getSettings(),
        api.diagnostics().catch(() => null),
      ]);
      setAgents(agentData.agents as AgentConfig[]);
      setSettings(settingsData.settings as PlatformSettings);
      setRuntime(settingsData.runtime);
      setDiagnostics(diagnosticsData);
    } catch (error) {
      notify(error instanceof Error ? error.message : '加载失败', 'error');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      const data = await api.updateSettings(settings);
      setSettings(data.settings as PlatformSettings);
      notify('系统设置已保存', 'success');
      refreshOverview();
    } catch (error) {
      notify(error instanceof Error ? error.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const saveToken = () => {
    setToken(token.trim());
    notify(token.trim() ? '令牌已保存到本地浏览器' : '已清除本地令牌，请刷新页面', 'success');
    if (!token.trim()) window.location.reload();
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">系统设置</div>
          <div className="page-desc">配置默认 Agent、Skills 来源与运行环境信息。敏感变量请通过 .env 管理。</div>
        </div>
        <button className="btn primary" disabled={saving || !settings} onClick={() => void save()}>
          {saving ? '保存中...' : '保存设置'}
        </button>
      </div>

      <div className="grid cols-2">
        <div className="card">
          <h3 style={{ marginBottom: 14 }}>平台默认项</h3>
          {settings && (
            <>
              <Field label="默认 Agent" hint="创建游戏时未选择 Agent 将使用此项">
                <select
                  value={settings.defaultAgentId || ''}
                  onChange={(e) => setSettings({ ...settings, defaultAgentId: e.target.value || undefined })}
                >
                  <option value="">未设置</option>
                  {agents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Skills 默认来源仓库" hint="owner/repo 格式">
                <input
                  value={settings.skillsSourceRepo}
                  onChange={(e) => setSettings({ ...settings, skillsSourceRepo: e.target.value })}
                  placeholder="nexu-io/opengame"
                />
              </Field>
              <Field label="Skills 默认 Ref">
                <input
                  value={settings.skillsSourceRef}
                  onChange={(e) => setSettings({ ...settings, skillsSourceRef: e.target.value })}
                  placeholder="skills"
                />
              </Field>
              <Field label="游戏工程仓库" hint="用于记录生成游戏的目标仓库，可选">
                <input
                  value={settings.defaultGameRepo || ''}
                  onChange={(e) => setSettings({ ...settings, defaultGameRepo: e.target.value })}
                  placeholder="your-name/baotu-games"
                />
              </Field>
              <div className="muted small">最后更新：{fmtTime(settings.updatedAt)}</div>
            </>
          )}
        </div>

        <div className="card">
          <h3 style={{ marginBottom: 14 }}>运行环境</h3>
          {runtime ? (
            <>
              <div className="kv">
                <span>NODE_ENV</span>
                <span className="mono">{runtime.nodeEnv}</span>
              </div>
              <div className="kv">
                <span>数据目录</span>
                <span className="mono">{runtime.dataDir}</span>
              </div>
              <div className="kv">
                <span>Skills 目录</span>
                <span className="mono">{runtime.skillsDir}</span>
              </div>
              <div className="kv">
                <span>后台鉴权</span>
                <span className={runtime.adminTokenEnabled ? 'badge success' : 'badge warn'}>
                  {runtime.adminTokenEnabled ? '已启用' : '未启用'}
                </span>
              </div>
              <div className="kv">
                <span>MCP</span>
                <span className={runtime.mcpEnabled ? 'badge success' : 'badge'}>
                  {runtime.mcpEnabled ? '已启用' : '未启用'}
                </span>
              </div>
              <div className="kv">
                <span>GitHub 构建</span>
                <span className={runtime.githubConfigured ? 'badge success' : 'badge warn'}>
                  {runtime.githubConfigured ? '已配置' : '未配置'}
                </span>
              </div>
              <div className="kv">
                <span>镜像前缀</span>
                <span className="mono">{runtime.imagePrefix}</span>
              </div>
            </>
          ) : (
            <div className="empty">加载中...</div>
          )}

          <h3 style={{ marginTop: 18, marginBottom: 10 }}>系统诊断</h3>
          {diagnostics ? (
            <>
              <div className="kv">
                <span>Node 版本</span>
                <span className="mono">{diagnostics.node}</span>
              </div>
              <div className="kv">
                <span>运行时长</span>
                <span>{Math.floor(diagnostics.uptimeSeconds)} 秒</span>
              </div>
              <div className="kv">
                <span>数据目录可写</span>
                <span className={diagnostics.dirs.dataWritable ? 'badge success' : 'badge warn'}>
                  {diagnostics.dirs.dataWritable ? '正常' : '不可写'}
                </span>
              </div>
              <div className="kv">
                <span>Skills 目录可写</span>
                <span className={diagnostics.dirs.skillsWritable ? 'badge success' : 'badge warn'}>
                  {diagnostics.dirs.skillsWritable ? '正常' : '不可写'}
                </span>
              </div>
              <div className="kv">
                <span>资源计数</span>
                <span className="mono">
                  skills {diagnostics.counts.skills} · agents {diagnostics.counts.agents} · builds {diagnostics.counts.builds}
                </span>
              </div>
            </>
          ) : (
            <div className="empty">加载中...</div>
          )}

          <h3 style={{ marginTop: 18, marginBottom: 10 }}>本地访问令牌</h3>
          <p className="muted small" style={{ marginBottom: 10 }}>
            当服务端启用 ADMIN_TOKEN 时，浏览器需保存相同令牌。令牌仅存储在本机 localStorage。
          </p>
          <div className="row">
            <input
              type="password"
              value={token}
              onChange={(e) => setTokenValue(e.target.value)}
              placeholder="ADMIN_TOKEN"
            />
            <button className="btn" onClick={saveToken}>
              保存
            </button>
          </div>
          {overview?.mcp?.enabled && (
            <div className={`alert ${overview.mcp.running ? '' : 'warn'}`} style={{ marginTop: 14 }}>
              MCP 状态：{overview.mcp.running ? '已连接' : '未连接'}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

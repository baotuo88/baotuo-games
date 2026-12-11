import type { Notify } from '../components/ui';
import { StatusBadge, fmtTime } from '../components/ui';

export default function Dashboard({
  overview,
  onOpenGame,
}: {
  overview: any;
  notify: Notify;
  onOpenGame: () => void;
}) {
  const counts = overview?.counts || { agents: 0, skills: 0, games: 0, builds: 0 };
  const mcp = overview?.mcp || {};
  const build = overview?.build || {};
  const recent = overview?.recentGames || [];

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">宝拓游戏控制台</div>
          <div className="page-desc">
            AI Agent 驱动的游戏创作、验证与发布平台。在这里配置 Agent、管理 Skills、生成游戏并触发 Docker 镜像自动构建。
          </div>
        </div>
        <button className="btn primary" onClick={onOpenGame}>
          创建游戏
        </button>
      </div>

      <div className="grid cols-4">
        <div className="card">
          <div className="stat-label">AI Agent</div>
          <div className="stat-value">{counts.agents}</div>
          <div className="stat-hint">已配置的模型 / CLI Agent</div>
        </div>
        <div className="card">
          <div className="stat-label">Skills</div>
          <div className="stat-value">{counts.skills}</div>
          <div className="stat-hint">可热更新的技能包</div>
        </div>
        <div className="card">
          <div className="stat-label">游戏项目</div>
          <div className="stat-value">{counts.games}</div>
          <div className="stat-hint">含草稿与已发布游戏</div>
        </div>
        <div className="card">
          <div className="stat-label">构建记录</div>
          <div className="stat-value">{counts.builds}</div>
          <div className="stat-hint">GitHub Actions 触发的镜像构建</div>
        </div>
      </div>

      <div className="grid cols-2" style={{ marginTop: 18 }}>
        <div className="card">
          <div className="row" style={{ marginBottom: 14 }}>
            <h3>运行状态</h3>
            <div className="spacer" />
            <span className={`badge ${mcp.running ? 'success' : mcp.enabled ? 'danger' : ''}`}>
              <span className={`dot ${mcp.running ? 'ok' : mcp.enabled ? 'bad' : ''}`} />
              MCP {mcp.enabled ? (mcp.running ? '在线' : '离线') : '未启用'}
            </span>
          </div>
          <div className="kv">
            <span>OpenGame MCP</span>
            <span>{mcp.enabled ? (mcp.running ? '已连接' : '未连接') : '需设置 MCP_ENABLED=true'}</span>
          </div>
          <div className="kv">
            <span>GitHub 自动构建</span>
            <span>{build.configured ? `${build.owner}/${build.repo}` : '未配置 Token / 仓库'}</span>
          </div>
          <div className="kv">
            <span>镜像前缀</span>
            <span className="mono">{build.imagePrefix || '-'}</span>
          </div>
          {mcp.error && <div className="alert error" style={{ marginTop: 12 }}>{mcp.error}</div>}
        </div>

        <div className="card">
          <h3 style={{ marginBottom: 14 }}>快速开始</h3>
          <div className="kv">
            <span>1. 配置 Agent</span>
            <a href="#/admin/agents">前往配置 →</a>
          </div>
          <div className="kv">
            <span>2. 安装 / 更新 Skills</span>
            <a href="#/admin/skills">前往管理 →</a>
          </div>
          <div className="kv">
            <span>3. 创建游戏项目</span>
            <a href="#/admin/games">前往生成 →</a>
          </div>
          <div className="kv">
            <span>4. 触发 Docker 镜像构建</span>
            <a href="#/admin/builds">前往构建 →</a>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 18 }}>
        <div className="row" style={{ marginBottom: 14 }}>
          <h3>最近游戏</h3>
          <div className="spacer" />
          <a href="#/admin/games" className="small">
            查看全部 →
          </a>
        </div>
        {recent.length === 0 ? (
          <div className="empty">还没有游戏项目，点击右上角「创建游戏」开始。</div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>标题</th>
                <th>状态</th>
                <th>MCP 游戏 ID</th>
                <th>更新时间</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((game: any) => (
                <tr key={game.id}>
                  <td>{game.title}</td>
                  <td>
                    <StatusBadge status={game.status} />
                  </td>
                  <td className="mono">{game.mcpGameId || '-'}</td>
                  <td className="muted small">{fmtTime(game.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

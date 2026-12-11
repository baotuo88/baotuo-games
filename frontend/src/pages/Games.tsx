import { useEffect, useState } from 'react';
import { api } from '../api';
import { Empty, Field, Modal, ResultModal, StatusBadge, fmtTime, type Notify } from '../components/ui';
import type { AgentConfig, GameRecord } from '../types';

const STYLES = ['3d', '2d', 'pixel', 'anime', 'voxel', 'minimal'];

export default function Games({ isAdmin, notify, refreshOverview }: { isAdmin: boolean; notify: Notify; refreshOverview: () => void }) {
  const [games, setGames] = useState<GameRecord[]>([]);
  const [agents, setAgents] = useState<AgentConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [detail, setDetail] = useState<GameRecord | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ title: string; content: string } | null>(null);
  const [toolName, setToolName] = useState('openmotion_game_validate');
  const [toolArgs, setToolArgs] = useState('{}');
  const [form, setForm] = useState({
    title: '',
    prompt: '',
    agentId: '',
    style: '3d',
    playableAd: false,
    useMcp: true,
  });

  const load = async () => {
    try {
      const [gameData, agentData] = await Promise.all([
        api.listGames(),
        isAdmin ? api.listAgents() : null,
      ]);
      setGames(gameData.games as GameRecord[]);
      setAgents(agentData?.agents ?? []);
    } catch (error) {
      notify(error instanceof Error ? error.message : '加载失败', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [isAdmin]);

  const create = async () => {
    if (!form.title.trim() || !form.prompt.trim()) {
      notify('请填写标题与创作提示词', 'error');
      return;
    }
    setCreating(true);
    try {
      const result = await api.createGame({
        title: form.title.trim(),
        prompt: form.prompt.trim(),
        ...(isAdmin && form.agentId ? { agentId: form.agentId } : {}),
        style: form.style,
        playableAd: form.playableAd,
        useMcp: form.useMcp,
      });
      if (result.game?.status === 'failed') {
        notify(isAdmin ? '游戏已创建，但 MCP 调用失败，请查看日志' : '项目已创建，但游戏生成失败', 'error');
      } else {
        notify('游戏已创建', 'success');
      }
      setShowCreate(false);
      setForm({ title: '', prompt: '', agentId: '', style: '3d', playableAd: false, useMcp: true });
      await load();
      if (isAdmin) refreshOverview();
    } catch (error) {
      notify(isAdmin && error instanceof Error ? error.message : '创建失败', 'error');
      await load();
      if (isAdmin) refreshOverview();
    } finally {
      setCreating(false);
    }
  };

  const openDetail = async (game: GameRecord) => {
    setDetail(game);
    try {
      const data = await api.getGame(game.id);
      setDetail(data.game);
    } catch {
      // 使用列表中的数据即可
    }
  };

  const action = async (game: GameRecord, kind: 'validate' | 'publish') => {
    setBusy(`${game.id}:${kind}`);
    try {
      if (kind === 'validate') {
        const result = await api.validateGame(game.id);
        notify('校验完成，结果已输出', 'success');
        setResult({ title: `校验结果 · ${game.title}`, content: JSON.stringify(result.result, null, 2).slice(0, 8000) });
      } else {
        await api.publishGame(game.id);
        notify('游戏已发布到本地目录', 'success');
      }
      const data = await api.getGame(game.id);
      setDetail(data.game);
      await load();
      refreshOverview();
    } catch (error) {
      notify(error instanceof Error ? error.message : '操作失败', 'error');
    } finally {
      setBusy(null);
    }
  };

  const callTool = async (game: GameRecord) => {
    let parsed: unknown;
    try {
      parsed = toolArgs.trim() ? JSON.parse(toolArgs) : {};
    } catch {
      notify('参数不是合法 JSON', 'error');
      return;
    }
    setBusy(`${game.id}:tool`);
    try {
      const result = await api.callGameTool(game.id, toolName.trim(), parsed);
      notify(`工具 ${toolName} 调用完成`, 'success');
      setResult({ title: `工具结果 · ${toolName}`, content: JSON.stringify(result.result, null, 2).slice(0, 8000) });
      const data = await api.getGame(game.id);
      setDetail(data.game);
    } catch (error) {
      notify(error instanceof Error ? error.message : '调用失败', 'error');
    } finally {
      setBusy(null);
    }
  };

  const setStatus = async (game: GameRecord, status: string) => {
    try {
      const data = await api.setGameStatus(game.id, status);
      setDetail(data.game);
      await load();
    } catch (error) {
      notify(error instanceof Error ? error.message : '更新状态失败', 'error');
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">游戏项目</div>
          <div className="page-desc">
            {isAdmin
              ? '输入创作提示词，由配置的 Agent 与 OpenGame MCP 生成游戏；随后可校验、发布并产出封面与预告片。'
              : '输入创作提示词生成游戏，查看项目详情与进度。'}
          </div>
        </div>
        <button className="btn primary" onClick={() => setShowCreate(true)}>
          创建游戏
        </button>
      </div>

      <div className="card">
        {loading ? (
          <Empty text="加载中..." />
        ) : games.length === 0 ? (
          <Empty text="还没有游戏项目，点击「创建游戏」开始。" />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>标题</th>
                <th>状态</th>
                {isAdmin ? (
                  <>
                    <th>Agent</th>
                    <th>MCP 游戏 ID</th>
                  </>
                ) : <th>创作提示词</th>}
                <th>创建时间</th>
                {!isAdmin && <th>更新时间</th>}
                <th style={{ textAlign: 'right' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {games.map((game) => (
                <tr key={game.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{game.title}</div>
                    <div className="mono">{game.id}</div>
                  </td>
                  <td>
                    <StatusBadge status={game.status} />
                  </td>
                  {isAdmin ? (
                    <>
                      <td className="muted small">
                        {agents.find((agent) => agent.id === game.agentId)?.name || game.agentId || '-'}
                      </td>
                      <td className="mono">{game.mcpGameId || '-'}</td>
                    </>
                  ) : <td className="muted small">{game.prompt}</td>}
                  <td className="muted small">{fmtTime(game.createdAt)}</td>
                  {!isAdmin && <td className="muted small">{fmtTime(game.updatedAt)}</td>}
                  <td>
                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      <button className="btn sm" onClick={() => void openDetail(game)}>
                        详情
                      </button>
                      {isAdmin && (
                        <>
                          <button className="btn sm" disabled={busy === `${game.id}:validate`} onClick={() => void action(game, 'validate')}>
                            校验
                          </button>
                          <button className="btn sm primary" disabled={busy === `${game.id}:publish`} onClick={() => void action(game, 'publish')}>
                            发布
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showCreate && (
        <Modal
          title="创建游戏"
          onClose={() => setShowCreate(false)}
          footer={
            <>
              <button className="btn" onClick={() => setShowCreate(false)}>
                取消
              </button>
              <button className="btn primary" disabled={creating} onClick={() => void create()}>
                {creating ? '生成中...' : '开始生成'}
              </button>
            </>
          }
        >
          <Field label="游戏标题">
            <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="雾隐竹林·武侠对决" />
          </Field>
          <Field label="创作提示词">
            <textarea
              value={form.prompt}
              onChange={(e) => setForm({ ...form, prompt: e.target.value })}
              placeholder="创建一款 3D 武侠 BOSS 对决游戏，含格挡、闪避无敌帧与两阶段 BOSS..."
            />
          </Field>
          <div className="grid cols-2">
            {isAdmin && (
              <Field label="使用 Agent" hint="留空则使用系统默认 Agent">
                <select value={form.agentId} onChange={(e) => setForm({ ...form, agentId: e.target.value })}>
                  <option value="">系统默认</option>
                  {agents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="美术风格">
              <select value={form.style} onChange={(e) => setForm({ ...form, style: e.target.value })}>
                {STYLES.map((style) => (
                  <option key={style} value={style}>
                    {style}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="row" style={{ gap: 20 }}>
            <label className="row small" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                style={{ width: 16 }}
                checked={form.playableAd}
                onChange={(e) => setForm({ ...form, playableAd: e.target.checked })}
              />
              9:16 可玩广告模式
            </label>
            <label className="row small" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                style={{ width: 16 }}
                checked={form.useMcp}
                onChange={(e) => setForm({ ...form, useMcp: e.target.checked })}
              />
              {isAdmin ? '调用 OpenGame MCP 创建工程' : '生成游戏工程'}
            </label>
          </div>
        </Modal>
      )}

      {detail && (
        <Modal title={detail.title} width={760} onClose={() => setDetail(null)}>
          <div className="row" style={{ marginBottom: 14 }}>
            <StatusBadge status={detail.status} />
            <span className="mono">{detail.id}</span>
            {isAdmin && (
              <>
                <div className="spacer" />
                <select
                  value={detail.status}
                  style={{ width: 130 }}
                  onChange={(e) => void setStatus(detail, e.target.value)}
                >
                  <option value="draft">draft</option>
                  <option value="building">building</option>
                  <option value="ready">ready</option>
                  <option value="failed">failed</option>
                </select>
              </>
            )}
          </div>
          {isAdmin && (
            <div className="kv">
              <span>MCP 游戏 ID</span>
              <span className="mono">{detail.mcpGameId || '-'}</span>
            </div>
          )}
          <div className="kv">
            <span>创建时间</span>
            <span>{fmtTime(detail.createdAt)}</span>
          </div>
          {!isAdmin && (
            <div className="kv">
              <span>更新时间</span>
              <span>{fmtTime(detail.updatedAt)}</span>
            </div>
          )}
          <div className="field" style={{ marginTop: 14 }}>
            <label>需求提示词</label>
            <div className="pre" style={{ maxHeight: 120 }}>{detail.prompt}</div>
          </div>
          {isAdmin && (
            <>
              <div className="field">
                <label>AI 简报 / 开发计划</label>
                <div className="pre">{detail.brief || '暂无，创建游戏时会调用 Agent 生成。'}</div>
              </div>
              <div className="field">
                <label>调用 MCP 工具</label>
                <div className="row">
                  <input value={toolName} onChange={(e) => setToolName(e.target.value)} style={{ flex: 2 }} />
                  <input value={toolArgs} onChange={(e) => setToolArgs(e.target.value)} style={{ flex: 3 }} />
                  <button className="btn" disabled={busy === `${detail.id}:tool`} onClick={() => void callTool(detail)}>
                    调用
                  </button>
                </div>
              </div>
              <div className="field">
                <label>运行日志</label>
                <div className="pre" style={{ maxHeight: 200 }}>
                  {detail.log?.length ? detail.log.join('\n') : '暂无日志'}
                </div>
              </div>
              <div className="modal-foot">
                <button className="btn" disabled={busy === `${detail.id}:validate`} onClick={() => void action(detail, 'validate')}>
                  运行校验
                </button>
                <button className="btn primary" disabled={busy === `${detail.id}:publish`} onClick={() => void action(detail, 'publish')}>
                  发布游戏
                </button>
              </div>
            </>
          )}
        </Modal>
      )}

      {isAdmin && result && <ResultModal title={result.title} content={result.content} onClose={() => setResult(null)} />}
    </>
  );
}

import { Plus, ShieldCheck, MessagesSquare, Pencil, FlaskConical, Trash2 } from 'lucide-react';
import { LibraryAction, LibraryButton, LibraryPanel } from '../components/LibraryAction';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Empty, Field, Modal, ResultModal, fmtTime, type Notify } from '../components/ui';
import type { AgentConfig } from '../types';

interface FormState {
  name: string;
  kind: AgentConfig['kind'];
  baseUrl: string;
  apiKey: string;
  model: string;
  command: string;
  args: string;
  systemPrompt: string;
  temperature: string;
}

const EMPTY_FORM: FormState = {
  name: '',
  kind: 'openai-compatible',
  baseUrl: '',
  apiKey: '',
  model: '',
  command: '',
  args: '',
  systemPrompt: '',
  temperature: '0.7',
};

const KIND_LABEL: Record<string, string> = {
  'openai-compatible': 'OpenAI 兼容 (DeepSeek / OpenAI / Qwen...)',
  anthropic: 'Anthropic Claude',
  cli: '本地 CLI (claude / codex / deepseek...)',
};

export default function Agents({ notify, refreshOverview }: { notify: Notify; refreshOverview: () => void }) {
  const [agents, setAgents] = useState<AgentConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<AgentConfig | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<AgentConfig | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [result, setResult] = useState<{ title: string; content: string } | null>(null);
  const [chatAgent, setChatAgent] = useState<AgentConfig | null>(null);
  const [chatMessages, setChatMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);

  const load = async () => {
    try {
      const data = await api.listAgents();
      setAgents(data.agents as AgentConfig[]);
    } catch (error) {
      notify(error instanceof Error ? error.message : '加载失败', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
  };

  const openEdit = (agent: AgentConfig) => {
    setEditing(agent);
    setForm({
      name: agent.name,
      kind: agent.kind,
      baseUrl: agent.baseUrl || '',
      apiKey: '',
      model: agent.model || '',
      command: agent.command || '',
      args: (agent.args || []).join(' '),
      systemPrompt: agent.systemPrompt || '',
      temperature: String(agent.temperature ?? 0.7),
    });
    setShowForm(true);
  };

  const payload = () => ({
    name: form.name.trim(),
    kind: form.kind,
    baseUrl: form.baseUrl.trim() || undefined,
    apiKey: form.apiKey.trim() || undefined,
    model: form.model.trim() || undefined,
    command: form.command.trim() || undefined,
    args: form.args.trim() ? form.args.trim().split(/\s+/) : undefined,
    systemPrompt: form.systemPrompt.trim() || undefined,
    temperature: form.temperature ? Number(form.temperature) : undefined,
  });

  const save = async () => {
    if (!form.name.trim()) {
      notify('请填写 Agent 名称', 'error');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await api.updateAgent(editing.id, payload());
        notify('Agent 已更新', 'success');
      } else {
        await api.createAgent(payload());
        notify('Agent 已创建', 'success');
      }
      setShowForm(false);
      await load();
      refreshOverview();
    } catch (error) {
      notify(error instanceof Error ? error.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (agent: AgentConfig) => {
    setPendingDelete(null);
    try {
      await api.deleteAgent(agent.id);
      notify('已删除', 'success');
      await load();
      refreshOverview();
    } catch (error) {
      notify(error instanceof Error ? error.message : '删除失败', 'error');
    }
  };

  const test = async (agent: AgentConfig) => {
    setTesting(agent.id);
    try {
      const result = await api.testAgent(agent.id);
      notify(`连接成功：${result.agentName}`, 'success');
      setResult({ title: `连接测试 · ${result.agentName}`, content: result.content });
    } catch (error) {
      notify(error instanceof Error ? error.message : '连接失败', 'error');
    } finally {
      setTesting(null);
    }
  };

  const openChat = (agent: AgentConfig) => {
    setChatAgent(agent);
    setChatMessages([]);
    setChatInput('');
  };

  const sendChat = async () => {
    if (!chatAgent || !chatInput.trim() || chatBusy) return;
    const next = [...chatMessages, { role: 'user' as const, content: chatInput.trim() }];
    setChatMessages(next);
    setChatInput('');
    setChatBusy(true);
    try {
      const response = await api.chatAgent(chatAgent.id, next);
      setChatMessages([...next, { role: 'assistant', content: response.content }]);
    } catch (error) {
      notify(error instanceof Error ? error.message : '对话失败', 'error');
    } finally {
      setChatBusy(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">AI Agent</div>
          <div className="page-desc">
            配置驱动游戏生成的模型或本地 CLI。API Key 仅保存在服务端数据目录，接口返回时自动脱敏。
          </div>
        </div>
        <LibraryButton title="新增 Agent" tone="primary" onClick={openCreate}><Plus />新增 Agent</LibraryButton>
      </div>

      <LibraryPanel id="agents-list" title="已配置的 Agent" icon={ShieldCheck} count={agents.length} action={{label:"新增 Agent",run:openCreate}}>
        {loading ? (
          <Empty text="加载中..." />
        ) : agents.length === 0 ? (
          <Empty text="尚未配置 Agent，点击「新增 Agent」开始。" />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>名称</th>
                <th>类型</th>
                <th>模型 / 命令</th>
                <th>密钥</th>
                <th>更新时间</th>
                <th style={{ textAlign: 'right' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {agents.map((agent) => (
                <tr key={agent.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{agent.name}</div>
                    <div className="mono">{agent.id}</div>
                  </td>
                  <td className="muted small">{KIND_LABEL[agent.kind] || agent.kind}</td>
                  <td className="mono">{agent.model || agent.command || '-'}</td>
                  <td>
                    <span className={`badge ${agent.apiKeySet ? 'success' : ''}`}>
                      {agent.apiKeySet ? '已配置' : '未配置'}
                    </span>
                  </td>
                  <td className="muted small">{fmtTime(agent.updatedAt)}</td>
                  <td>
                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      <LibraryAction label={`测试 ${agent.name}`} onClick={() => void test(agent)} tone="secondary">
                        <FlaskConical size={14}/>{testing === agent.id ? '测试中…' : '测试'}
                      </LibraryAction>
                      <LibraryButton title={`与 ${agent.name} 对话`} tone="secondary" onClick={() => openChat(agent)}><MessagesSquare />对话</LibraryButton>
                      <LibraryButton title={`编辑 ${agent.name}`} tone="secondary" onClick={() => openEdit(agent)}><Pencil />编辑</LibraryButton>
                      <LibraryButton title={`删除 Agent ${agent.name}`} tone="secondary" onClick={() => setPendingDelete(agent)}>删除</LibraryButton>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </LibraryPanel>

      {pendingDelete && <Modal title="删除 Agent" onClose={() => setPendingDelete(null)} footer={<><button className="btn" onClick={() => setPendingDelete(null)}>取消</button><button className="btn danger" onClick={() => void remove(pendingDelete)}><Trash2 size={15}/>确认删除</button></>}><p>确定删除 Agent「{pendingDelete.name}」？此操作不可撤销。</p></Modal>}

      {showForm && (
        <Modal
          title={editing ? '编辑 Agent' : '新增 Agent'}
          onClose={() => setShowForm(false)}
          footer={
            <>
              <button className="btn" onClick={() => setShowForm(false)}>
                取消
              </button>
              <button className="btn primary" disabled={saving} onClick={() => void save()}>
                {saving ? '保存中...' : '保存'}
              </button>
            </>
          }
        >
          <div className="grid cols-2">
            <Field label="名称">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="例如 DeepSeek V4" />
            </Field>
            <Field label="类型">
              <select
                value={form.kind}
                onChange={(e) => setForm({ ...form, kind: e.target.value as AgentConfig['kind'] })}
              >
                <option value="openai-compatible">OpenAI 兼容</option>
                <option value="anthropic">Anthropic</option>
                <option value="cli">本地 CLI</option>
              </select>
            </Field>
          </div>

          {form.kind === 'cli' ? (
            <div className="grid cols-2">
              <Field label="命令" hint="例如 claude / codex / deepseek">
                <input value={form.command} onChange={(e) => setForm({ ...form, command: e.target.value })} />
              </Field>
              <Field label="参数" hint="空格分隔，例如 --print">
                <input value={form.args} onChange={(e) => setForm({ ...form, args: e.target.value })} />
              </Field>
            </div>
          ) : (
            <>
              <Field label="Base URL" hint={form.kind === 'anthropic' ? '默认 https://api.anthropic.com/v1' : '默认 https://api.openai.com/v1'}>
                <input value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} placeholder="https://api.deepseek.com/v1" />
              </Field>
              <div className="grid cols-2">
                <Field label="API Key" hint={editing ? '留空表示保持不变，可填 env:VAR_NAME' : '可填 env:VAR_NAME 从环境变量读取'}>
                  <input type="password" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} placeholder="sk-..." />
                </Field>
                <Field label="模型">
                  <input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="deepseek-chat" />
                </Field>
              </div>
            </>
          )}

          <div className="grid cols-2">
            <Field label="温度">
              <input value={form.temperature} onChange={(e) => setForm({ ...form, temperature: e.target.value })} placeholder="0.7" />
            </Field>
            <Field label="系统提示词">
              <input value={form.systemPrompt} onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })} placeholder="可选" />
            </Field>
          </div>
        </Modal>
      )}

      {result && (
        <ResultModal title={result.title} content={result.content} onClose={() => setResult(null)} />
      )}

      {chatAgent && (
        <Modal
          title={`对话 · ${chatAgent.name}`}
          width={720}
          onClose={() => setChatAgent(null)}
          footer={
            <>
              <input
                value={chatInput}
                placeholder="输入消息，Enter 发送"
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void sendChat();
                }}
              />
              <button className="btn primary" disabled={chatBusy} onClick={() => void sendChat()}>
                {chatBusy ? '发送中...' : '发送'}
              </button>
            </>
          }
        >
          <div className="chat-log">
            {chatMessages.length === 0 ? (
              <div className="empty">向该 Agent 发送一条消息开始对话。</div>
            ) : (
              chatMessages.map((message, index) => (
                <div key={index} className={`chat-msg ${message.role}`}>
                  {message.content}
                </div>
              ))
            )}
            {chatBusy && <div className="chat-msg assistant muted">正在思考...</div>}
          </div>
        </Modal>
      )}
    </>
  );
}

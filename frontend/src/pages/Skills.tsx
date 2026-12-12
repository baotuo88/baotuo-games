import { Boxes, Cpu, Github, Upload, RefreshCw, RotateCw, Wrench } from 'lucide-react';
import { LibraryButton, LibraryPanel } from '../components/LibraryAction';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { Empty, Field, Modal, fmtTime, type Notify } from '../components/ui';
import type { McpTool, SkillManifest } from '../types';

export default function Skills({ notify, refreshOverview }: { notify: Notify; refreshOverview: () => void }) {
  const [skills, setSkills] = useState<SkillManifest[]>([]);
  const [loading, setLoading] = useState(true);
  const [showInstall, setShowInstall] = useState(false);
  const [installForm, setInstallForm] = useState({ name: '', repo: 'nexu-io/opengame', ref: 'skills', path: 'skills/openmotion-game' });
  const [busy, setBusy] = useState<string | null>(null);
  const [updates, setUpdates] = useState<Record<string, boolean>>({});
  const [mcp, setMcp] = useState<any>(null);
  const [tools, setTools] = useState<McpTool[]>([]);
  const [showUpload, setShowUpload] = useState(false);
  const [uploadName, setUploadName] = useState('');
  const [detail, setDetail] = useState<{ name: string; files: string[]; selected: string; content: string } | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    try {
      const [skillData, mcpData, settingsData] = await Promise.all([
        api.listSkills(),
        api.mcpStatus(),
        api.getSettings().catch(() => null),
      ]);
      setSkills(skillData.skills as SkillManifest[]);
      setMcp(mcpData);
      if (settingsData?.settings) {
        setInstallForm((current) => ({
          ...current,
          repo: settingsData.settings.skillsSourceRepo || current.repo,
          ref: settingsData.settings.skillsSourceRef || current.ref,
        }));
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

  const install = async () => {
    if (!installForm.name.trim() || !installForm.repo.trim()) {
      notify('请填写 Skill 名称与仓库', 'error');
      return;
    }
    setBusy('install');
    try {
      await api.installSkill({
        name: installForm.name.trim(),
        repo: installForm.repo.trim(),
        ref: installForm.ref.trim() || 'main',
        path: installForm.path.trim() || undefined,
      });
      notify('Skill 安装成功，MCP 已尝试热重载', 'success');
      setShowInstall(false);
      await load();
      refreshOverview();
    } catch (error) {
      notify(error instanceof Error ? error.message : '安装失败', 'error');
    } finally {
      setBusy(null);
    }
  };

  const update = async (skill: SkillManifest) => {
    setBusy(skill.name);
    try {
      await api.updateSkill(skill.name);
      notify(`Skill「${skill.name}」已更新`, 'success');
      await load();
      refreshOverview();
    } catch (error) {
      notify(error instanceof Error ? error.message : '更新失败', 'error');
    } finally {
      setBusy(null);
    }
  };

  const check = async () => {
    setBusy('check');
    try {
      const data = await api.checkSkillUpdates();
      const map: Record<string, boolean> = {};
      (data.updates as any[]).forEach((item) => {
        map[item.name] = item.hasUpdate;
      });
      setUpdates(map);
      const count = Object.values(map).filter(Boolean).length;
      notify(count ? `发现 ${count} 个可更新 Skill` : '所有 Skill 均为最新', count ? 'info' : 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : '检查失败', 'error');
    } finally {
      setBusy(null);
    }
  };

  const reloadMcp = async () => {
    setBusy('mcp');
    try {
      const result = await api.mcpReload();
      setMcp(result.status);
      notify('MCP 已重新加载', 'success');
      setTools([]);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'MCP 重载失败', 'error');
    } finally {
      setBusy(null);
    }
  };

  const loadTools = async () => {
    setBusy('tools');
    try {
      const data = await api.mcpTools(true);
      setTools(data.tools as McpTool[]);
    } catch (error) {
      notify(error instanceof Error ? error.message : '读取工具失败', 'error');
    } finally {
      setBusy(null);
    }
  };

  const loadSkillFile = async (name: string, file: string) => {
    setDetailBusy(true);
    try {
      const data = await api.skillFile(name, file);
      setDetail((current) => (current ? { ...current, selected: file, content: data.content } : current));
    } catch (error) {
      notify(error instanceof Error ? error.message : '读取文件失败', 'error');
    } finally {
      setDetailBusy(false);
    }
  };

  const openDetail = async (skill: SkillManifest) => {
    setDetail({ name: skill.name, files: [], selected: '', content: '' });
    setDetailBusy(true);
    try {
      const data = await api.skillFiles(skill.name);
      const files = data.files;
      setDetail({ name: skill.name, files, selected: '', content: '' });
      const preferred = files.includes('SKILL.md') ? 'SKILL.md' : files[0];
      if (preferred) {
        const file = await api.skillFile(skill.name, preferred);
        setDetail((current) =>
          current ? { ...current, selected: preferred, content: file.content } : current,
        );
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : '读取 Skill 失败', 'error');
    } finally {
      setDetailBusy(false);
    }
  };

  const upload = async () => {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      notify('请选择 ZIP 文件', 'error');
      return;
    }
    const form = new FormData();
    form.append('file', file);
    if (uploadName.trim()) form.append('name', uploadName.trim());
    setBusy('upload');
    try {
      await api.uploadSkill(form);
      notify('Skill 上传成功', 'success');
      setShowUpload(false);
      setUploadName('');
      if (fileRef.current) fileRef.current.value = '';
      await load();
      refreshOverview();
    } catch (error) {
      notify(error instanceof Error ? error.message : '上传失败', 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">Skills 管理</div>
          <div className="page-desc">
            从 GitHub 安装技能包或上传 ZIP。安装 / 更新后会自动热重启 MCP，无需手动重启容器。
          </div>
        </div>
        <div className="row">
          <LibraryButton title="检查 Skills 更新" tone="secondary" onClick={() => void check()}><RefreshCw />{busy === 'check' ? '检查中…' : '检查更新'}</LibraryButton>
          <LibraryButton title="上传 Skill ZIP" tone="secondary" onClick={() => setShowUpload(true)}><Upload />上传 ZIP</LibraryButton>
          <LibraryButton title="从 GitHub 安装 Skill" tone="primary" onClick={() => setShowInstall(true)}><Github />从 GitHub 安装</LibraryButton>
        </div>
      </div>

      <LibraryPanel id="mcp-status" title="MCP 服务" icon={Cpu}>
        <div className="row" style={{ marginBottom: 14 }}>
          <span className={`badge ${mcp?.running ? 'success' : mcp?.enabled ? 'danger' : ''}`}>
            {mcp?.enabled ? (mcp?.running ? '在线' : '离线') : '未启用'}
          </span>
          <div className="spacer" />
          <LibraryButton title="重载 MCP 服务" tone="secondary" onClick={() => void reloadMcp()}><RotateCw />重载 MCP</LibraryButton>
          <LibraryButton title="查看 MCP 工具" tone="secondary" onClick={() => void loadTools()}><Wrench />查看工具</LibraryButton>
        </div>
        {mcp?.error && <div className="alert error">{mcp.error}</div>}
        {!mcp?.enabled && (
          <div className="alert warn">
            当前未启用 MCP。请在 .env 中设置 MCP_ENABLED=true，并配置 MCP_COMMAND / MCP_ARGS 指向 OpenGame 的 mcp.ts。
          </div>
        )}
        {tools.length > 0 && (
          <div className="grid cols-2" style={{ marginTop: 14 }}>
            {tools.map((tool) => (
              <div key={tool.name} className="card" style={{ padding: 14 }}>
                <div className="mono" style={{ color: 'var(--accent)' }}>{tool.name}</div>
                <div className="muted small" style={{ marginTop: 6 }}>{tool.description || '无描述'}</div>
              </div>
            ))}
          </div>
        )}
      </LibraryPanel>

      <LibraryPanel id="skill-library" title="已安装的 Skills" icon={Boxes} count={skills.length} action={{label:"从 GitHub 安装",run:()=>setShowInstall(true)}}>
        {loading ? (
          <Empty text="加载中..." />
        ) : skills.length === 0 ? (
          <Empty text="尚未安装任何 Skill。" />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>名称</th>
                <th>来源</th>
                <th>版本</th>
                <th>文件数</th>
                <th>更新时间</th>
                <th style={{ textAlign: 'right' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {skills.map((skill) => (
                <tr key={skill.name}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{skill.name}</div>
                    <div className="mono">{skill.repo ? `${skill.repo} · ${skill.path || '/'}` : '本地目录'}</div>
                  </td>
                  <td>
                    <span className={`badge ${skill.source === 'github' ? 'info' : ''}`}>{skill.source}</span>
                    {updates[skill.name] && <span className="badge warn" style={{ marginLeft: 6 }}>有更新</span>}
                  </td>
                  <td className="mono">{skill.version || '-'}</td>
                  <td>{skill.files}</td>
                  <td className="muted small">{fmtTime(skill.updatedAt)}</td>
                  <td>
                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      <LibraryButton title={`查看 Skill ${skill.name}`} tone="secondary" onClick={() => void openDetail(skill)}>查看</LibraryButton>
                      {skill.source === 'github' ? (
                        <LibraryButton title={`更新 Skill ${skill.name}`} tone="primary" onClick={() => void update(skill)}>
                          {busy === skill.name ? '更新中…' : '更新'}
                        </LibraryButton>
                      ) : (
                        <span className="muted small">请重新上传</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </LibraryPanel>

      {showInstall && (
        <Modal
          title="从 GitHub 安装 Skill"
          onClose={() => setShowInstall(false)}
          footer={
            <>
              <button className="btn" onClick={() => setShowInstall(false)}>
                取消
              </button>
              <LibraryButton title="开始安装 Skill" tone="primary" onClick={() => void install()}>
                {busy === 'install' ? '安装中…' : '开始安装'}
              </LibraryButton>
            </>
          }
        >
          <Field label="Skill 名称" hint="安装到 skills/<名称>，仅支持字母数字与 ._-">
            <input value={installForm.name} onChange={(e) => setInstallForm({ ...installForm, name: e.target.value })} placeholder="openmotion-game" />
          </Field>
          <Field label="仓库" hint="owner/repo 格式">
            <input value={installForm.repo} onChange={(e) => setInstallForm({ ...installForm, repo: e.target.value })} />
          </Field>
          <div className="grid cols-2">
            <Field label="分支 / Tag">
              <input value={installForm.ref} onChange={(e) => setInstallForm({ ...installForm, ref: e.target.value })} />
            </Field>
            <Field label="仓库内路径" hint="留空表示仓库根目录">
              <input value={installForm.path} onChange={(e) => setInstallForm({ ...installForm, path: e.target.value })} />
            </Field>
          </div>
        </Modal>
      )}

      {showUpload && (
        <Modal
          title="上传 Skill ZIP"
          onClose={() => setShowUpload(false)}
          footer={
            <>
              <button className="btn" onClick={() => setShowUpload(false)}>
                取消
              </button>
              <LibraryButton title="上传 Skill 压缩包" tone="primary" onClick={() => void upload()}>
                {busy === 'upload' ? '上传中…' : '上传'}
              </LibraryButton>
            </>
          }
        >
          <Field label="Skill 名称" hint="留空则使用 ZIP 文件名">
            <input value={uploadName} onChange={(e) => setUploadName(e.target.value)} placeholder="my-skill" />
          </Field>
          <Field label="ZIP 文件" hint="单层目录会自动去除，最多 50MB">
            <input ref={fileRef} type="file" accept=".zip" />
          </Field>
        </Modal>
      )}

      {detail && (
        <Modal title={`Skill 文件 · ${detail.name}`} width={860} onClose={() => setDetail(null)}>
          <div className="file-list">
            <div className="card" style={{ padding: 10, maxHeight: 460, overflow: 'auto' }}>
              {detail.files.length === 0 ? (
                <div className="muted small">无文件</div>
              ) : (
                detail.files.map((file) => (
                  <button type="button"
                    key={file}
                    className={`nav-item ${detail.selected === file ? 'active' : ''}`}
                    style={{ padding: '6px 8px', fontSize: 12 }}
                    onClick={() => void loadSkillFile(detail.name, file)}
                  >
                    {file}
                  </button>
                ))
              )}
            </div>
            <div className="pre" style={{ maxHeight: 460, minHeight: 200 }}>
              {detailBusy ? '加载中...' : detail.content || '选择左侧文件查看内容'}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

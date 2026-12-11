import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api, getToken, setToken } from './api';
import type { Notify } from './components/ui';
import Dashboard from './pages/Dashboard';
import Agents from './pages/Agents';
import Skills from './pages/Skills';
import Games from './pages/Games';
import Builds from './pages/Builds';
import Settings from './pages/Settings';

type View = 'dashboard' | 'agents' | 'skills' | 'games' | 'builds' | 'settings';

const NAV: Array<{ key: View; label: string; icon: string }> = [
  { key: 'dashboard', label: '总览', icon: '◈' },
  { key: 'agents', label: 'AI Agent', icon: '◆' },
  { key: 'skills', label: 'Skills', icon: '❖' },
  { key: 'games', label: '游戏项目', icon: '▶' },
  { key: 'builds', label: '自动构建', icon: '⚙' },
  { key: 'settings', label: '系统设置', icon: '☰' },
];

interface ToastItem {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

function readView(): View {
  const hash = window.location.hash.replace(/^#\/?/, '');
  return (NAV.some((item) => item.key === hash) ? hash : 'dashboard') as View;
}

export default function App() {
  const [view, setView] = useState<View>(readView);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [needAuth, setNeedAuth] = useState(false);
  const [overview, setOverview] = useState<any>(null);
  const [tokenInput, setTokenInput] = useState(getToken());
  const [booting, setBooting] = useState(true);
  const overviewRequest = useRef(0);

  const notify: Notify = useCallback((message, type = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, message, type }]);
    setTimeout(() => {
      setToasts((current) => current.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  const loadOverview = useCallback(async (): Promise<boolean> => {
    const requestId = ++overviewRequest.current;
    try {
      const data = await api.overview();
      if (requestId !== overviewRequest.current) return false;
      setOverview(data);
      setNeedAuth(false);
      return true;
    } catch (error) {
      if (requestId !== overviewRequest.current) return false;
      if (error instanceof ApiError && error.status === 401) setNeedAuth(true);
      else notify('总览数据加载失败，请稍后重试', 'error');
      return false;
    }
  }, [notify]);

  useEffect(() => {
    const onHash = () => setView(readView());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    void loadOverview().finally(() => setBooting(false));
    const timer = setInterval(() => void loadOverview(), 30000);
    return () => clearInterval(timer);
  }, [loadOverview]);

  const go = (target: View) => {
    window.location.hash = `#/${target}`;
    setView(target);
  };

  const handleLogin = async () => {
    setToken(tokenInput.trim());
    setBooting(true);
    const ok = await loadOverview();
    setBooting(false);
    if (ok) notify('登录成功', 'success');
  };

  const page = useMemo(() => {
    const props = { notify, refreshOverview: loadOverview };
    switch (view) {
      case 'agents':
        return <Agents {...props} />;
      case 'skills':
        return <Skills {...props} />;
      case 'games':
        return <Games {...props} />;
      case 'builds':
        return <Builds {...props} />;
      case 'settings':
        return <Settings {...props} overview={overview} />;
      default:
        return <Dashboard overview={overview} notify={notify} onOpenGame={() => go('games')} />;
    }
  }, [view, notify, loadOverview, overview]);

  if (booting) {
    return (
      <div className="login-wrap">
        <div className="muted">正在加载宝拓游戏控制台...</div>
      </div>
    );
  }

  if (needAuth) {
    return (
      <div className="login-wrap">
        <div className="login-card">
          <div className="brand" style={{ padding: '0 0 18px' }}>
            <div className="brand-mark">宝</div>
            <div>
              <div className="brand-name">宝拓游戏</div>
              <div className="brand-sub">BAOTU GAME CONSOLE</div>
            </div>
          </div>
          <p className="muted small" style={{ marginBottom: 16 }}>
            请输入后台管理令牌（ADMIN_TOKEN）以访问控制台。若服务端未配置该变量，将直接进入。
          </p>
          <div className="field">
            <label>管理令牌</label>
            <input
              type="password"
              value={tokenInput}
              placeholder="Bearer Token"
              onChange={(event) => setTokenInput(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && void handleLogin()}
            />
          </div>
          <button className="btn primary" style={{ width: '100%' }} onClick={() => void handleLogin()}>
            进入控制台
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">宝</div>
          <div>
            <div className="brand-name">宝拓游戏</div>
            <div className="brand-sub">BAOTU GAME</div>
          </div>
        </div>
        <nav className="nav">
          {NAV.map((item) => (
            <button
              key={item.key}
              className={`nav-item ${view === item.key ? 'active' : ''}`}
              onClick={() => go(item.key)}
              aria-current={view === item.key ? 'page' : undefined}
              type="button"
            >
              <span className="nav-icon">{item.icon}</span>
              {item.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className={`dot ${overview?.mcp?.running ? 'ok' : overview?.mcp?.enabled ? 'bad' : ''}`} />
          MCP {overview?.mcp?.enabled ? (overview.mcp.running ? '已连接' : '未连接') : '未启用'}
        </div>
      </aside>
      <main className="main">{page}</main>
      <div className="toast-wrap">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast ${toast.type}`}>
            {toast.message}
          </div>
        ))}
      </div>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, getToken, setToken } from './api';
import type { Notify } from './components/ui';
import Dashboard from './pages/Dashboard';
import Agents from './pages/Agents';
import Skills from './pages/Skills';
import Games from './pages/Games';
import Builds from './pages/Builds';
import Settings from './pages/Settings';

type Role = 'admin' | 'user';
const adminPages = [
  { key: 'dashboard', label: '后台总览' },
  { key: 'agents', label: 'AI Agent' },
  { key: 'skills', label: 'Skills 管理' },
  { key: 'games', label: '游戏管理' },
  { key: 'builds', label: '自动构建' },
  { key: 'settings', label: '系统设置' },
] as const;

function readRoute() {
  const path = window.location.hash.replace(/^#\/?/, '');
  if (path === 'admin') return 'admin/dashboard';
  // Keep bookmarks from before the admin area was introduced.
  if (path !== 'games' && adminPages.some(page => page.key === path)) return `admin/${path}`;
  return path || 'games';
}

export default function App() {
  const [route, setRoute] = useState(readRoute);
  const [role, setRole] = useState<Role | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [checking, setChecking] = useState(true);
  const [loginError, setLoginError] = useState('');
  const [overview, setOverview] = useState<any>(null);
  const [toasts, setToasts] = useState<Array<{ id: number; message: string; type: string }>>([]);
  const sessionRequest = useRef(0);
  const overviewRequest = useRef(0);
  const adminArea = role === 'admin' && route.startsWith('admin/');
  const page = adminPages.find(item => route === `admin/${item.key}`)?.key ?? 'dashboard';

  const notify: Notify = useCallback((message, type = 'info') => {
    const id = Date.now() + Math.random();
    setToasts(current => [...current, { id, message, type }]);
    window.setTimeout(() => setToasts(current => current.filter(item => item.id !== id)), 4200);
  }, []);

  const checkSession = useCallback(async () => {
    const id = ++sessionRequest.current;
    setChecking(true);
    setLoginError('');
    try {
      const session = await api.session();
      if (id === sessionRequest.current) {
        setRole(session.role);
        setTokenInput('');
      }
    } catch (error) {
      if (id !== sessionRequest.current) return;
      setRole(null);
      setLoginError(error instanceof ApiError && error.status === 401 ? '访问令牌无效，请重新输入。' : '暂时无法连接服务，请重试。');
    } finally {
      if (id === sessionRequest.current) setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (getToken()) void checkSession();
    else setChecking(false);
    const onHash = () => setRoute(readRoute());
    const onExpired = () => {
      setRole(null);
      setOverview(null);
      setLoginError('访问令牌已失效，请重新登录。');
    };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('session-expired', onExpired);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('session-expired', onExpired);
      sessionRequest.current++;
    };
  }, [checkSession]);

  useEffect(() => {
    if (role === 'user' && route !== 'games') window.location.replace('#/games');
  }, [role, route]);

  const loadOverview = useCallback(async () => {
    if (!adminArea) return;
    const id = ++overviewRequest.current;
    try {
      const data = await api.overview();
      if (id === overviewRequest.current) setOverview(data);
    } catch (error) {
      if (id !== overviewRequest.current) return;
      if (error instanceof ApiError && [401, 403].includes(error.status)) void checkSession();
      else notify('总览数据加载失败，请稍后重试', 'error');
    }
  }, [adminArea, checkSession, notify]);

  useEffect(() => {
    if (!adminArea) return;
    void loadOverview();
    const timer = window.setInterval(loadOverview, 30000);
    return () => { window.clearInterval(timer); overviewRequest.current++; };
  }, [adminArea, loadOverview]);

  function logout() {
    sessionRequest.current++;
    overviewRequest.current++;
    setToken('');
    setRole(null);
    setOverview(null);
    setTokenInput('');
    setLoginError('');
    setToasts([]);
    window.location.hash = '/games';
  }

  if (!role) return (
    <main className="login-wrap">
      <form className="login-card" onSubmit={event => {
        event.preventDefault();
        setToken(tokenInput.trim());
        void checkSession();
      }}>
        <h1 className="page-title">登录宝拓游戏</h1>
        <div className="field" style={{ marginTop: 20 }}>
          <label htmlFor="access-token">访问令牌</label>
          <input id="access-token" type="password" autoComplete="current-password" required value={tokenInput} onChange={event => setTokenInput(event.target.value)} />
        </div>
        {loginError && <p role="alert" className="alert error">{loginError}</p>}
        <button className="btn primary" disabled={checking || !tokenInput.trim()}>{checking ? '验证中…' : '登录'}</button>
      </form>
    </main>
  );

  const props = { notify, refreshOverview: loadOverview };
  function renderPage() {
    if (!adminArea) return <Games key="workspace" {...props} isAdmin={false} />;
    switch (page) {
      case 'agents': return <Agents {...props} />;
      case 'skills': return <Skills {...props} />;
      case 'games': return <Games key="admin-games" {...props} isAdmin />;
      case 'builds': return <Builds {...props} />;
      case 'settings': return <Settings {...props} overview={overview} />;
      case 'dashboard': return <Dashboard overview={overview} notify={notify} onOpenGame={() => { window.location.hash = '/admin/games'; }} />;
    }
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">宝</div><div><div className="brand-name">宝拓游戏</div><div className="brand-sub">{adminArea ? '管理员后台' : '游戏工作区'}</div></div></div>
        <nav className="nav" aria-label={adminArea ? '管理员后台' : '游戏工作区'}>
          <a className={`nav-item ${adminArea ? '' : 'active'}`} href="#/games" aria-current={adminArea ? undefined : 'page'}>游戏工作区</a>
          {role === 'admin' && (adminArea ? adminPages.map(item => (
            <a key={item.key} href={`#/admin/${item.key}`} className={`nav-item ${page === item.key ? 'active' : ''}`} aria-current={page === item.key ? 'page' : undefined}>{item.label}</a>
          )) : <a className="nav-item" href="#/admin">管理员后台</a>)}
          <button type="button" className="btn ghost" onClick={logout}>退出登录</button>
        </nav>
      </aside>
      <main className="main">{renderPage()}</main>
      <div className="toast-wrap" aria-live="polite">{toasts.map(toast => <div key={toast.id} className={`toast ${toast.type}`}>{toast.message}</div>)}</div>
    </div>
  );
}

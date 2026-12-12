import { useState, type FormEvent } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, CircleHelp, Eye, EyeOff, KeyRound, LoaderCircle } from 'lucide-react';
import { Modal } from './ui';
import mark from '../art/mark.svg';
import twilight from '../art/twilight.png';
import grove from '../art/grove.png';
import lunar from '../art/lunar.png';
import dune from '../art/dune.png';

export const scenes = [
  { image: twilight, title: '暮光之境', genre: '像素冒险', style: 'pixel', prompt: '沿着湖畔寻找漂浮的遗迹，收集三枚日光碎片，在夜幕降临前点亮远方的城堡。' },
  { image: grove, title: '萤火森林', genre: '探索解谜', style: '2d', prompt: '在幽深的森林中引导萤火虫，按正确的顺序点亮树上的符文，为迷路的旅人打开回家的门。' },
  { image: lunar, title: '月轨漫游', genre: '平台跳跃', style: 'minimal', prompt: '在低重力的月夜飞跃浮岛，利用二段跳收集星尘，避开不断消失的平台，到达观测塔。' },
  { image: dune, title: '落日飞行', genre: '飞行竞速', style: '3d', prompt: '驾驶滑翔机穿过落日下的峡谷，借助上升气流加速，依次穿越空中的光环并刷新时间纪录。' },
];

export function Brand() {
  return <div className="brand"><img src={mark} width={32} height={32} alt="" /><span>宝拓游戏</span></div>;
}

export function Login({ checking, error, onLogin }: {
  checking: boolean;
  error: string;
  onLogin: (token: string, remember: boolean) => void;
}) {
  const [token, setToken] = useState('');
  const [visible, setVisible] = useState(false);
  const [remember, setRemember] = useState(false);
  const [help, setHelp] = useState(false);
  const [scene, setScene] = useState(0);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!checking && token.trim()) onLogin(token.trim(), remember);
  };
  return <main className="login">
    <section className="gallery" aria-label="游戏灵感画廊">
      <img className="gallery-art" key={scene} src={scenes[scene].image} alt="" />
      <Brand />
      <div className="gallery-caption">
        <div aria-live="polite"><div className="eyebrow">PIXEL WORLDS　/　0{scene + 1}</div><h2>{scenes[scene].title}</h2></div>
        <div className="gallery-controls">
          <button type="button" className="icon-btn" aria-label="上一幅插画" onClick={() => setScene((scene + scenes.length - 1) % scenes.length)}><ChevronLeft /></button>
          <button type="button" className="icon-btn" aria-label="下一幅插画" onClick={() => setScene((scene + 1) % scenes.length)}><ChevronRight /></button>
        </div>
      </div>
    </section>
    <section className="login-panel">
      <form className="login-form" onSubmit={submit}>
        <div className="eyebrow"><span className="pixel-spark" /> GAME STUDIO</div>
        <h1>欢迎回来</h1>
        <p>登录宝拓游戏，继续你的游戏创作。</p>
        <label htmlFor="access-token">访问令牌</label>
        <div className="token-box"><KeyRound size={18} />
          <input id="access-token" type={visible ? 'text' : 'password'} placeholder="请输入访问令牌" autoComplete="current-password" required value={token} onChange={e => setToken(e.target.value)} aria-invalid={!!error} />
          <button className="icon-btn" type="button" aria-label={visible ? '隐藏令牌' : '显示令牌'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff /> : <Eye />}</button>
        </div>
        {error && <p role="alert" className="alert error">{error}</p>}
        <div className="login-options">
          <label className="row"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />记住登录</label>
          <button className="plain-link" type="button" onClick={() => setHelp(true)}><CircleHelp size={15} />如何获取令牌</button>
        </div>
        <button className="btn primary login-submit" disabled={checking || !token.trim()}>{checking ? <><LoaderCircle className="spin" />正在验证</> : <>进入工作区 <ArrowRight /></>}</button>
      </form>
      <small className="login-foot">宝拓游戏<span />AI 游戏创作平台</small>
    </section>
    {help && <Modal title="获取访问令牌" width={440} onClose={() => setHelp(false)}>
      <p>请联系平台管理员获取工作区令牌。管理员可在部署时配置 USER_TOKEN 和独立的 ADMIN_TOKEN。</p>
      <p className="muted" style={{ marginTop: 12 }}>在共用电脑上，请保持「记住登录」未勾选，并在使用后退出登录。</p>
    </Modal>}
  </main>;
}

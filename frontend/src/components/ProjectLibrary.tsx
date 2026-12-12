import { useState } from 'react';
import { ArrowRight, ArrowUpRight, ChevronRight, FolderOpen, Gamepad2, LayoutGrid, List, Plus, Search, Sparkles } from 'lucide-react';
import { scenes } from './Studio';
import { Empty, fmtTime, StatusBadge } from './ui';
import type { GameRecord } from '../types';

export type Idea = Pick<(typeof scenes)[number], 'title' | 'prompt' | 'style'>;

type Props = {
  games: GameRecord[];
  loading: boolean;
  admin: boolean;
  create: (idea?: Idea) => void;
  open: (game: GameRecord) => void;
  actions: (game: GameRecord) => React.ReactNode;
};

export default function ProjectLibrary({ games, loading, admin, create, open, actions }: Props) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [grid, setGrid] = useState(!admin);
  const [prompt, setPrompt] = useState('');
  const visible = games.filter(game => (!status || status === game.status) &&
    `${game.title} ${game.prompt}`.toLowerCase().includes(query.toLowerCase().trim()));
  const begin = () => create({ title: '', prompt: prompt.trim(), style: '3d' });
  return <>
    {!admin && <>
      <section className="composer">
        <img className="composer-art" alt="" src={scenes[0].image} />
        <div className="compose-body">
          <h1>今天，想做什么游戏？</h1>
          <div className="prompt-box">
            <textarea aria-label="描述你的游戏创意" value={prompt} onChange={e => setPrompt(e.target.value)}
              placeholder="试试：在漂浮的岛屿间跳跃，寻找失落的星星…" />
            <div className="row"><button type="button" className="plain-link" onClick={() => {
              const options = scenes.filter(scene => scene.prompt !== prompt);
              setPrompt(options[Math.floor(Math.random() * options.length)].prompt);
            }}><Sparkles size={15} /> 随机灵感</button><div className="spacer" />
              <button type="button" className="btn primary" onClick={begin}>创建游戏 <ArrowRight /></button>
            </div>
          </div>
        </div>
      </section>
      <section className="ideas" aria-label="从示例开始">
        {scenes.slice(1).map(scene => <button key={scene.title} className="idea" type="button" onClick={() => create(scene)}>
          <img src={scene.image} alt="" /><span><strong>{scene.title}</strong><small>{scene.genre}</small></span><ArrowUpRight size={16} />
        </button>)}
      </section>
    </>}
    {admin && <div className="page-head"><div><h1 className="page-title">游戏管理</h1>
      <p className="page-desc">查看项目详情、校验工程并发布游戏。</p></div>
      <button className="btn primary" onClick={() => create()}><Plus />创建游戏</button></div>}
    <div className="library-head">
      <h2>{admin ? '全部项目' : '游戏项目'} <span>{visible.length}</span></h2>
      <div className="library-tools">
        <label className="search"><Search size={16} /><input type="search" aria-label="搜索项目" value={query} onChange={e => setQuery(e.target.value)} placeholder="搜索项目" /></label>
        <select aria-label="按状态筛选" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">全部状态</option><option value="draft">草稿</option><option value="building">构建中</option><option value="ready">已就绪</option><option value="failed">失败</option>
        </select>
        <div className="switch"><button type="button" className="icon-btn" aria-label="网格视图" aria-pressed={grid} onClick={() => setGrid(true)}><LayoutGrid /></button>
          <button type="button" className="icon-btn" aria-label="列表视图" aria-pressed={!grid} onClick={() => setGrid(false)}><List /></button></div>
      </div>
    </div>
    {loading ? <Empty text="正在加载项目…" /> : !visible.length ? <div className="no-games">
      <FolderOpen size={31} /><div><strong>{games.length ? '没有匹配的项目' : '还没有游戏项目'}</strong><p className="muted">{games.length ? '试试其他关键词或状态。' : '从一个想法开始，也可以先保存草稿。'}</p></div>
      {games.length ? <button className="btn" onClick={() => { setQuery(''); setStatus(''); }}>清空筛选</button> : <button className="btn" onClick={begin}><Plus />新建项目</button>}
    </div> : <div className={`projects ${grid ? 'tiles' : 'rows'}`}>
      {visible.map(game => <article key={game.id} className="project">
        <button className="project-view" type="button" onClick={() => open(game)}>
          <span className="project-icon"><Gamepad2 aria-hidden="true" size={21} /></span>
          <span className="project-info"><strong>{game.title}</strong><span>{game.prompt}</span></span>
          <StatusBadge status={game.status} />
          <time dateTime={game.updatedAt}>{fmtTime(game.updatedAt)}</time>
          <ChevronRight className="open-arrow" size={17} />
        </button>
        {admin && actions(game)}
      </article>)}
    </div>}
  </>;
}

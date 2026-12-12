import { useState, type ReactNode, type ElementType } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Modal } from './ui';

export function LibraryButton({ children, title, tone, onClick }: { children: ReactNode; title: string; tone: 'primary'|'secondary'; onClick: () => void }) {
  const [confirm,setConfirm] = useState(false);
  const dangerous = title.startsWith('删除 Agent');
  return <>
    <button className={`btn ${tone === 'primary' ? 'primary' : ''}`} type="button" aria-label={title} onClick={()=>dangerous ? setConfirm(true) : onClick()}>{dangerous && <Trash2 size={14}/>} {children}</button>
    {confirm && <Modal title={title} onClose={()=>setConfirm(false)} footer={<>
      <button className="btn" type="button" onClick={()=>setConfirm(false)}>取消</button>
      <button className="btn danger" type="button" onClick={()=>{setConfirm(false);onClick()}}>确认删除</button>
    </>}><p>删除后该项目及相关记录将不可恢复，确定继续吗？</p></Modal>}
  </>;
}

export function LibraryAction({ children, label, onClick, tone }: { children: ReactNode; label: string; onClick: () => void; tone: 'primary'|'secondary' }) {
  return <button className={`btn sm ${tone === 'primary' ? 'primary' : ''}`} aria-label={label} onClick={onClick}>{children}</button>;
}

export function LibraryPanel({ id, title, icon: Icon, count, action, children }: { id: string; title: string; icon: ElementType; count?: number; action?: {label:string;run:()=>void}; children: ReactNode }) {
  return <section className="library-panel" aria-labelledby={id}>
    <div className="library-panel-head"><div className="library-panel-mark"><Icon size={18}/></div>
      <h2 id={id}>{title}</h2>{count !== undefined && <span className="badge">{count}</span>}
      {action && <button className="btn sm" onClick={action.run}><Plus size={15}/>{action.label}</button>}
    </div>{children}
  </section>;
}

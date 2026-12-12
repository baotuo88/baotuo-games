import { FolderOpen, X } from 'lucide-react';
import { useEffect, useRef, useId } from 'react';
import type { ReactNode } from 'react';

export type Notify = (message: string, type?: 'success' | 'error' | 'info') => void;

export function Modal({
  title,
  children,
  onClose,
  footer,
  width,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  width?: number;
}) {
  const titleId = useId();
  const modalRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = modalRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog className="modal" ref={modalRef} aria-labelledby={titleId} style={{ width }}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose();
      }}>
      <div className="modal-head">
        <h2 className="modal-title" id={titleId}>{title}</h2>
        <button className="icon-btn" aria-label="关闭" onClick={onClose} type="button"><X /></button>
      </div>
      {children}
      {footer && <div className="modal-foot">{footer}</div>}
    </dialog>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

const STATUS_MAP: Record<string, { cls: string; text: string }> = {
  draft: { cls: '', text: '草稿' },
  building: { cls: 'warn', text: '构建中' },
  ready: { cls: 'success', text: '已就绪' },
  failed: { cls: 'danger', text: '失败' },
  queued: { cls: 'warn', text: '排队中' },
  running: { cls: 'info', text: '运行中' },
  success: { cls: 'success', text: '成功' },
  failure: { cls: 'danger', text: '失败' },
  unknown: { cls: '', text: '未知' },
};

export function StatusBadge({ status }: { status: string }) {
  const meta = STATUS_MAP[status] || { cls: '', text: status };
  return <span className={`badge ${meta.cls}`}>{meta.text}</span>;
}

export function Empty({ text }: { text: string }) {
  return <div className="empty"><FolderOpen size={29} />{text}</div>;
}

export function ResultModal({
  title,
  content,
  onClose,
}: {
  title: string;
  content: string;
  onClose: () => void;
}) {
  return (
    <Modal title={title} width={760} onClose={onClose}>
      <pre className="pre" style={{ maxHeight: 480 }}>
        {content}
      </pre>
    </Modal>
  );
}

export function fmtTime(value?: string): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.getTime() === 0) return '-';
  return date.toLocaleString('zh-CN', { hour12: false });
}

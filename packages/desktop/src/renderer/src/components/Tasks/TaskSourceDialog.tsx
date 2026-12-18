import type { TaskSource } from '@chopchop/shared'

export default function TaskSourceDialog({ source, onClose }: { source: TaskSource; onClose(): void; onChat?: (id: string) => Promise<void> }) {
  return (
    <div className="tasks-modal-backdrop" onClick={onClose}>
      <div className="tasks-modal tasks-utility-modal" onClick={e => e.stopPropagation()}>
        <div className="tasks-modal-header">
          <h3>任务来源</h3>
          <button type="button" className="tasks-icon-btn" onClick={onClose}>✕</button>
        </div>
        <div style={{ padding: '12px 0', color: 'var(--text-secondary)', fontSize: 13 }}>
          <div>来源类型：{source.kind}</div>
          <div style={{ marginTop: 6 }}>说明：{source.label}</div>
          {source.date && <div style={{ marginTop: 6 }}>日期：{source.date}</div>}
        </div>
        <div className="tasks-modal-actions">
          <button type="button" className="tasks-btn primary" onClick={onClose}>关闭</button>
        </div>
      </div>
    </div>
  )
}

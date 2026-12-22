import { useEffect, useRef } from 'react'
import { useModalFocusTrap } from '../common/useModalFocusTrap'
import { MOD_KEY_LABEL } from '../../utils/platform'

interface ShortcutsHelpModalProps {
  open: boolean
  onClose(): void
}

interface ShortcutGroup {
  title: string
  items: { keys: string[]; label: string }[]
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: '全局与导航',
    items: [
      { keys: [MOD_KEY_LABEL, 'K'], label: '打开命令面板 / 全局搜索' },
      { keys: ['/'], label: '快速唤起搜索与指令' },
      { keys: ['N'], label: '聚焦快速添加或新建任务' },
      { keys: ['V'], label: '切换列表 / 看板视图' },
      { keys: ['?'], label: '打开 / 关闭快捷键速查' }
    ]
  },
  {
    title: '任务列表效率操作',
    items: [
      { keys: ['J', 'K'], label: '上下移动任务焦点（或 ↑ / ↓）' },
      { keys: ['X'], label: '完成 / 恢复当前聚焦任务（或空格）' },
      { keys: ['E'], label: '编辑当前聚焦任务（或 Enter）' },
      { keys: ['T'], label: '将聚焦任务推迟到明天' },
      { keys: ['1', '2', '3'], label: '设为 高 / 中 / 低 优先级' }
    ]
  },
  {
    title: '多选与撤销',
    items: [
      { keys: [MOD_KEY_LABEL, '点击'], label: '多选或取消选中单条任务' },
      { keys: ['Shift', '点击'], label: '连续区间多选任务' },
      { keys: [MOD_KEY_LABEL, 'Z'], label: '撤销刚完成的任务' },
      { keys: ['Esc'], label: '取消多选或关闭弹窗' }
    ]
  }
]

export default function ShortcutsHelpModal({ open, onClose }: ShortcutsHelpModalProps) {
  const modalRef = useRef<HTMLDivElement>(null)
  useModalFocusTrap(modalRef, open)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === '?') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="tasks-dialog-backdrop"
      role="presentation"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={modalRef}
        className="tasks-dialog tasks-shortcuts-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tasks-shortcuts-title"
        onMouseDown={e => e.stopPropagation()}
      >
        <header className="tasks-dialog-header">
          <h2 id="tasks-shortcuts-title">键盘快捷键速查</h2>
          <button type="button" aria-label="关闭快捷键速查" onClick={onClose}>×</button>
        </header>

        <div className="tasks-shortcuts-grid">
          {SHORTCUT_GROUPS.map(group => (
            <section key={group.title} className="tasks-shortcuts-section">
              <h3>{group.title}</h3>
              <ul role="list" className="tasks-shortcuts-list">
                {group.items.map(item => (
                  <li key={item.label} className="tasks-shortcuts-row">
                    <span className="tasks-shortcuts-label">{item.label}</span>
                    <span className="tasks-shortcuts-keys">
                      {item.keys.map((k, idx) => (
                        <kbd key={`${k}-${idx}`} className="tasks-shortcut-kbd">{k}</kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}

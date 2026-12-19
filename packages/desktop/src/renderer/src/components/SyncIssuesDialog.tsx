import { useEffect, useId, useRef, useState } from 'react'
import { chopchopClient, type FailedMutation } from '../api/client'

interface Props {
  open: boolean
  onClose: () => void
}

/** Lists queued offline edits the server rejected, so nothing is ever dropped without the user knowing. */
export default function SyncIssuesDialog({ open, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [items, setItems] = useState<FailedMutation[]>([])

  useEffect(() => {
    if (!open) return
    const el = dialog.current
    setItems(chopchopClient.getFailedMutations())
    el?.showModal()
    return () => el?.close()
  }, [open])

  if (!open) return null

  const refresh = () => {
    const next = chopchopClient.getFailedMutations()
    setItems(next)
    if (!next.length) onClose()
  }

  return (
    <dialog
      ref={dialog}
      className="app-confirm-dialog cc-sync-issues-dialog"
      aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => event.stopPropagation()}
    >
      <h2 id={titleId}>未能同步的离线修改</h2>
      <p>以下修改被服务器拒绝（例如任务已在其他设备上删除）。可以重试，或确认后忽略。</p>
      {items.length === 0 ? (
        <p className="cc-sync-issues-empty">没有未同步的修改。</p>
      ) : (
        <ul className="cc-sync-issues-list">
          {items.map(item => (
            <li key={item.mutation.id}>
              <div className="cc-sync-issue-main">
                <span className="cc-sync-issue-title">{chopchopClient.describeFailed(item)}</span>
                <span className="cc-sync-issue-reason">{item.reason}</span>
                <span className="cc-sync-issue-time">{new Date(item.failedAt).toLocaleString()}</span>
              </div>
              <div className="cc-sync-issue-actions">
                <button
                  type="button"
                  className="app-button"
                  onClick={() => {
                    chopchopClient.retryFailedMutation(item.mutation.id)
                    refresh()
                  }}
                >
                  重试
                </button>
                <button
                  type="button"
                  className="app-button"
                  onClick={() => {
                    chopchopClient.dismissFailedMutations([item.mutation.id])
                    refresh()
                  }}
                >
                  忽略
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="app-dialog-actions">
        {items.length > 1 && (
          <button
            type="button"
            className="app-button app-button-danger"
            onClick={() => {
              chopchopClient.dismissFailedMutations()
              refresh()
            }}
          >
            全部忽略
          </button>
        )}
        <button type="button" className="app-button app-button-primary" autoFocus onClick={onClose}>
          关闭
        </button>
      </div>
    </dialog>
  )
}

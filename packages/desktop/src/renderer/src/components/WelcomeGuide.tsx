import { useEffect, useId, useRef, useState } from 'react'
import { IS_MAC, formatShortcut } from '../utils/platform'

const WELCOME_SEEN_KEY = 'chopchop:welcome-seen:v1'

export function hasSeenWelcome(): boolean {
  try {
    return localStorage.getItem(WELCOME_SEEN_KEY) === '1'
  } catch {
    return true
  }
}

function markWelcomeSeen() {
  try { localStorage.setItem(WELCOME_SEEN_KEY, '1') } catch { /* ignore */ }
}

interface Step {
  title: string
  body: string
  hint?: string
}

function buildSteps(isDesktop: boolean, newTaskShortcut: string): Step[] {
  return [
    {
      title: '欢迎使用 ChopChop',
      body: '一个接一个，麻溜搞定。这里有三个小技巧，帮你更快上手。'
    },
    {
      title: '一句话添加任务',
      body: '在任务列表上方的快速添加框输入「明天下午3点开周会 高优」，回车后时间和优先级会被自动识别。',
      hint: isDesktop && newTaskShortcut ? `在任何地方按 ${newTaskShortcut} 都能快速新建任务。` : `按 ${IS_MAC ? '⌥N' : 'Alt+N'} 快速新建任务。`
    },
    {
      title: '持续提醒，不怕忘',
      body: '给任务设置提醒后，到点会持续提醒直到你处理（完成、稍后提醒或确认）。',
      hint: isDesktop ? '关闭窗口后 ChopChop 会留在托盘里，提醒照常送达。' : '保持页面打开即可收到提醒。'
    },
    {
      title: '离线也能用，多端自动同步',
      body: '断网时可以继续查看、新建、勾选和编辑任务，联网后会自动同步到你的其他设备。',
      hint: `按 ${formatShortcut('K')} 随时搜索任务和清单。`
    }
  ]
}

interface Props {
  open: boolean
  isDesktop: boolean
  newTaskShortcut: string
  onClose: () => void
}

/** Lightweight first-run guide shown once after the first successful sign-in. */
export default function WelcomeGuide({ open, isDesktop, newTaskShortcut, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [index, setIndex] = useState(0)
  const steps = buildSteps(isDesktop, newTaskShortcut)
  const step = steps[index]
  const last = index === steps.length - 1

  useEffect(() => {
    if (!open) return
    const el = dialog.current
    setIndex(0)
    el?.showModal()
    return () => el?.close()
  }, [open])

  if (!open) return null

  const finish = () => {
    markWelcomeSeen()
    onClose()
  }

  return (
    <dialog
      ref={dialog}
      className="app-confirm-dialog cc-welcome-dialog"
      aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); finish() }}
      onKeyDown={event => event.stopPropagation()}
    >
      <div className="cc-welcome-progress" aria-hidden="true">
        {steps.map((_, i) => <span key={i} className={i === index ? 'is-active' : ''} />)}
      </div>
      <h2 id={titleId}>{step.title}</h2>
      <p>{step.body}</p>
      {step.hint && <p className="cc-welcome-hint">{step.hint}</p>}
      <div className="app-dialog-actions">
        {!last && (
          <button type="button" className="app-button" onClick={finish}>
            跳过
          </button>
        )}
        {index > 0 && (
          <button type="button" className="app-button" onClick={() => setIndex(i => i - 1)}>
            上一步
          </button>
        )}
        <button
          type="button"
          className="app-button app-button-primary"
          autoFocus
          onClick={() => (last ? finish() : setIndex(i => i + 1))}
        >
          {last ? '开始使用' : '下一步'}
        </button>
      </div>
    </dialog>
  )
}

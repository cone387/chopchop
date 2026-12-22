import { Component, type ErrorInfo, type ReactNode } from 'react'
import ChopChopLogo from '../ChopChopLogo'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ChopChop] Uncaught render error:', error, info.componentStack)
  }

  private handleReload = () => {
    window.location.reload()
  }

  private handleResetCache = () => {
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('chopchop:offline-snapshot:')) {
          localStorage.removeItem(key)
        }
      }
    } catch {
      // ignore storage errors
    }
    window.location.reload()
  }

  private handleExportDiagnostics = () => {
    void window.chopchopDesktop?.exportDiagnostics?.({
      renderError: this.state.error?.message || 'Unknown error',
      stack: this.state.error?.stack?.slice(0, 800)
    })
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <div className="cc-error-boundary" role="alert">
        <div className="cc-error-boundary-card">
          <div className="cc-login-logo-wrap">
            <ChopChopLogo size={48} />
          </div>
          <h2>页面遇到了一点意外</h2>
          <p>别担心，你的任务数据是安全的。请尝试重新加载页面。</p>
          <div className="cc-error-boundary-actions">
            <button type="button" className="cc-login-btn primary" onClick={this.handleReload}>
              重新加载
            </button>
            <button type="button" className="cc-login-btn" onClick={this.handleResetCache}>
              清理本地缓存并重试
            </button>
            {window.chopchopDesktop?.exportDiagnostics && (
              <button type="button" className="cc-login-btn" onClick={this.handleExportDiagnostics}>
                导出诊断日志
              </button>
            )}
          </div>
          {this.state.error.message && (
            <details className="cc-error-boundary-details">
              <summary>查看错误详情</summary>
              <pre>{this.state.error.message}</pre>
            </details>
          )}
        </div>
      </div>
    )
  }
}

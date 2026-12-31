import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle } from './icons'

interface Props {
  children: ReactNode
}

interface State {
  hasError: boolean
  message: string
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected interface error occurred.',
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Log structured context without exposing sensitive user records.
    if (import.meta.env.DEV) {
      console.error('ErrorBoundary caught error:', error, info.componentStack)
    }
  }

  private handleReload = () => {
    this.setState({ hasError: false, message: '' })
    window.location.assign('/')
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: '' })
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-page)] px-4 py-12">
        <div
          role="alert"
          className="w-full max-w-[32rem] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--crit-ink)]" />
            <div className="min-w-0 flex-1 space-y-2">
              <h1 className="text-[1.125rem] font-semibold text-[var(--ink-primary)]">
                Something interrupted this view
              </h1>
              <p className="text-[0.875rem] text-[var(--ink-secondary)]">
                Your saved records remain safe. Try rendering this view again or return to the dashboard.
              </p>
              <p className="font-mono-data text-[0.75rem] text-[var(--ink-muted)]">
                {this.state.message}
              </p>
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={this.handleRetry}
                  className="inline-flex h-10 items-center justify-center border border-[var(--border-strong)] bg-[var(--bg-secondary-btn)] px-4 text-[0.875rem] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  Try again
                </button>
                <button
                  type="button"
                  onClick={this.handleReload}
                  className="inline-flex h-10 items-center justify-center bg-[var(--btn-primary-bg)] px-4 text-[0.875rem] font-medium text-[var(--btn-primary-ink)] hover:bg-[var(--btn-primary-hover)] cursor-pointer"
                >
                  Return home
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }
}

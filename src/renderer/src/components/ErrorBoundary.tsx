import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  /** "page" for the whole window (full-screen screen with Reload), "inline" inside a dialog. */
  variant?: 'page' | 'inline'
}

interface State {
  error: Error | null
}

/** Last line of defence: a render error must never leave a blank window. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Manga Shelf user interface error', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    if (this.props.variant === 'page') {
      return (
        <div className="fatal-screen" role="alert" data-testid="error-fallback">
          <p className="eyebrow">Manga Shelf</p>
          <h1 className="section-title">Something went wrong</h1>
          <p className="fatal-text">Your library is safe. Try again, or restart the app to keep reading.</p>
          <div className="fatal-actions">
            <button type="button" className="button" onClick={() => this.setState({ error: null })}>Try again</button>
            <button type="button" className="reader-control" id="reload-app" onClick={() => window.location.reload()}>
              Restart
            </button>
          </div>
        </div>
      )
    }
    return (
      <div className="error-fallback" role="alert" data-testid="error-fallback">
        <p>Something went wrong — try again.</p>
        <div className="error-actions">
          <button type="button" className="button" onClick={() => this.setState({ error: null })}>Try again</button>
        </div>
      </div>
    )
  }
}

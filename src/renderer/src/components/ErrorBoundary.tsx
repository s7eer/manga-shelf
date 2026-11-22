import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  /** "page" for the whole window (adds a reload button), "inline" inside a dialog. */
  variant?: 'page' | 'inline'
}

/** Shows a friendly message instead of a blank window when a component throws. */
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Something went wrong in the interface', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    const page = this.props.variant === 'page'
    return (
      <div className={`error-fallback${page ? ' is-page' : ''}`} role="alert" data-testid="error-fallback">
        <p>Something went wrong — try again.</p>
        <div className="error-actions">
          <button type="button" className="button" onClick={() => this.setState({ error: null })}>Try again</button>
          {page && <button type="button" className="reader-control" onClick={() => window.location.reload()}>Reload</button>}
        </div>
      </div>
    )
  }
}

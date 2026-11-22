import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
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
    if (this.state.error) {
      return (
        <div className="fatal-screen" role="alert">
          <p className="eyebrow">Manga Shelf</p>
          <h1 className="section-title">Something went wrong</h1>
          <p className="fatal-text">Your library is safe. Reload the app to keep reading.</p>
          <div className="fatal-actions">
            <button type="button" className="button" id="reload-app" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

import { useState } from 'react'
import type { TranslatorState } from '../../../shared/translate'

const SIGN_IN = 'claude auth login'

/** How to get translation going: Claude Code from its own site, signed in by the reader themselves. */
export function ClaudeSetup({ state }: { state: TranslatorState }) {
  const [copied, setCopied] = useState(false)
  return (
    <ol className="translate-steps" data-testid="translate-setup" data-state={state}>
      {state === 'not-installed' && (
        <li>Install Claude Code from <a href="https://code.claude.com/docs/en/setup" target="_blank" rel="noreferrer">its official site</a>. It is free to install; translating uses your own Claude plan.</li>
      )}
      <li>
        Open a terminal and sign in with your own account:
        <span className="translate-command">
          <code>{SIGN_IN}</code>
          <button type="button" className="reader-control small" onClick={() => {
            void navigator.clipboard.writeText(SIGN_IN).then(() => setCopied(true)).catch(() => setCopied(false))
          }}>{copied ? 'Copied' : 'Copy'}</button>
        </span>
      </li>
      <li>Come back here and check again. Manga Shelf never sees your account or password.</li>
    </ol>
  )
}

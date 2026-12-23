import { useEffect, useState } from 'react'
import type { TranslatorId, TranslatorState } from '../../../shared/translate'

/** Each AI's own program: where to get it, how to sign in, and what it needs. */
export const PROGRAMS: Record<TranslatorId, { program: string; site: string; signIn: string; needs: string }> = {
  claude: {
    program: 'Claude Code',
    site: 'https://code.claude.com/docs/en/setup',
    signIn: 'claude auth login',
    needs: 'It is free to install; translating uses your own Claude plan.'
  },
  chatgpt: {
    program: 'Codex',
    site: 'https://github.com/openai/codex#quickstart',
    signIn: 'codex login',
    needs: 'It is free to install; translating uses your own ChatGPT plan, which has to be Plus or higher.'
  }
}

/** How to get one translator going: its program from its own site, signed in by the reader themselves. */
export function TranslatorSetup({ translator, state }: { translator: TranslatorId; state: TranslatorState }) {
  const [copied, setCopied] = useState(false)
  const { program, site, signIn, needs } = PROGRAMS[translator]
  useEffect(() => setCopied(false), [translator])
  return (
    <ol className="translate-steps" data-testid="translate-setup" data-translator={translator} data-state={state}>
      {state === 'not-installed' && (
        <li>Install {program} from <a href={site} target="_blank" rel="noreferrer">its official site</a>. {needs}</li>
      )}
      <li>
        Open a terminal and sign in with your own {translator === 'chatgpt' ? 'ChatGPT ' : ''}account:
        <span className="translate-command">
          <code>{signIn}</code>
          <button type="button" className="reader-control small" onClick={() => {
            void navigator.clipboard.writeText(signIn).then(() => setCopied(true)).catch(() => setCopied(false))
          }}>{copied ? 'Copied' : 'Copy'}</button>
        </span>
      </li>
      <li>Come back here and check again. Manga Shelf never sees your account or password.</li>
    </ol>
  )
}

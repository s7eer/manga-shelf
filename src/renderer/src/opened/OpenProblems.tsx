import type { OpenProblem } from '../../../shared/opened'
import { DialogHead, Modal } from '../components/Modal'

/** Nothing of what was given to the program can be opened: which files, and why. The ending of a name stays at its right, as in the Explorer. */
export function OpenProblems({ problems, onAgain, onClose }: { problems: OpenProblem[]; onAgain(): void; onClose(): void }) {
  const [first] = problems
  return (
    <Modal open={problems.length > 0} onClose={onClose} labelledBy="open-problem-title" id="open-problem">
      <DialogHead id="open-problem-title" title={problems.length > 1 ? `${problems.length} files cannot be opened` : 'This cannot be opened'} onClose={onClose} />
      {problems.length === 1
        ? <div className="open-problem"><strong dir="ltr">{first.name}</strong><p>{first.message}</p></div>
        : <ul className="open-problems">{problems.map(({ name, message }) => <li key={name}><strong dir="ltr">{name}</strong><p>{message}</p></li>)}</ul>}
      <div className="settings-row">
        <button type="button" className="button" data-first-focus onClick={onAgain}>Try again</button>
        <button type="button" className="reader-control" onClick={onClose}>Close</button>
      </div>
    </Modal>
  )
}

/** Home before the first work is there. */
export function Welcome({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="hero hero-welcome">
      <div className="hero-content">
        <p className="eyebrow"><span className="status-dot" />Welcome</p>
        <h1 id="hero-title">Manga <span className="accent">Shelf</span></h1>
        <p className="hero-details">Your manga and novels, on a shelf. Pick the folder where your chapters are, or drop it here, and start reading.</p>
        <div className="hero-actions">
          <button type="button" className="button" onClick={onAdd} data-focus-key="hero-add">
            Add your first manga <span aria-hidden="true">&#8594;</span>
          </button>
        </div>
      </div>
      <ol className="welcome-steps" aria-label="How it works">
        <li><b>1</b><span><strong>Choose folders or files</strong>One folder per series, or single files.</span></li>
        <li><b>2</b><span><strong>It sorts itself</strong>Chapters are ordered and grouped into volumes.</span></li>
        <li><b>3</b><span><strong>Read</strong>Your place is saved; Resume brings you back.</span></li>
      </ol>
    </div>
  )
}

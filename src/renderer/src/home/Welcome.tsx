/** Home before the first work is there. */
export function Welcome({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="hero hero-welcome">
      <div className="hero-content">
        <h1 id="hero-title">Manga <span className="accent">Shelf</span></h1>
        <p className="hero-details">Pick the folder your chapters are in, or drop it here.</p>
        <div className="hero-actions">
          <button type="button" className="button" onClick={onAdd} data-focus-key="hero-add">
            Add your first manga <span aria-hidden="true">&#8594;</span>
          </button>
        </div>
      </div>
    </div>
  )
}

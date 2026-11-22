import { useLibrary } from '../state/library'
import { Hero } from '../components/Hero'
import { SeriesCard } from '../components/SeriesCard'
import { pad } from '../components/common'

export function LibraryView({ onAdd }: { onAdd: () => void }) {
  const { library } = useLibrary()
  return (
    <>
      <Hero onAdd={onAdd} />
      <div className="library-head">
        <h2 className="section-title" id="library-title">Your library</h2>
        <span className="micro" id="series-count">{pad(library.series.length)} series</span>
      </div>
      <div className="collection" id="collection">
        {library.series.map((series) => <SeriesCard key={series.id} series={series} />)}
        <button type="button" className="add-card" id="add" onClick={onAdd} data-focus-key="add">
          <span className="add-icon" aria-hidden="true">+</span>
          <strong>Add manga</strong>
          <small>Choose a folder of PDFs</small>
        </button>
      </div>
    </>
  )
}

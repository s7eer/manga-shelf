import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/fonts'
import './styles/system.css'
import './styles/base.css'
import './styles/parts.css'
import './styles/app.css'
import './styles/page-slider.css'
import './styles/recently-read.css'
import './styles/smart-add.css'
import './styles/upscale.css'
import './styles/enhance.css'
import './styles/anilist.css'
import './styles/sources.css'
import './styles/site-lists.css'
import './styles/source-reader.css'
import './styles/source-extras.css'
import './styles/polish.css'
import './styles/rail.css'
import './styles/reader.css'
import './styles/reader-pages.css'
import './styles/page-turn.css'
import './styles/series.css'
import './styles/library.css'
import './styles/shelf.css'
import './styles/translate.css'
import './styles/mend.css'
import './styles/translation-files.css'
import './styles/novel.css'
import './styles/opened.css'
import './styles/settings.css'
import './styles/look.css'
import './styles/first-page.css'
import './styles/home.css'
import './styles/calendar.css'
import './styles/lean-strip.css'
import './styles/sites.css'
import './styles/chapter-ruler.css'
import './styles/turned.css'
import './styles/flag.css'
import './styles/found.css'
import './styles/site-work.css'
import './styles/light.css'
import './styles/contrast.css'
import { LibraryProvider } from './state/library'
import { UpscalingProvider } from './state/upscaling'
import { SourceDownloadsProvider } from './state/source-downloads'
import { NavProvider } from './state/nav'
import { OpenedFiles } from './opened/OpenedFiles'
import { App } from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { startLight } from './state/light'
import { startLook } from './state/look'
import { documentPool } from './pdf/documents'
import { pageRenderer } from './pdf/renderer'
import { mendPictures } from './pdf/thumbnails'

// Read-only counters used by the memory tests.
;(window as unknown as Record<string, unknown>).__mangaShelfDebug = async () => ({
  renderer: pageRenderer.stats(),
  documents: await documentPool.stats()
})

startLight()
startLook()
mendPictures()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary variant="page">
      <LibraryProvider>
        <UpscalingProvider>
          <SourceDownloadsProvider>
            <NavProvider>
              <OpenedFiles><App /></OpenedFiles>
            </NavProvider>
          </SourceDownloadsProvider>
        </UpscalingProvider>
      </LibraryProvider>
    </ErrorBoundary>
  </StrictMode>
)

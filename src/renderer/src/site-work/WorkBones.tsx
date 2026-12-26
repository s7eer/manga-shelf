/** What is still on its way on the page of a work, without words: each piece as large as what will stand there, so that nothing moves when it comes. */
import { BoneRows } from './ChapterRows'

/** Three lines of the story, "More", and the line under it. Arabic lines are higher. */
export const StoryBones = ({ isArabic = false }: { isArabic?: boolean }) => <span className={`site-work-told${isArabic ? ' is-arabic' : ''}`} aria-hidden="true"><span className="bone" /><span className="bone" /><span className="bone is-short" /></span>
export const PlateBones = () => <span className="site-work-plates" aria-hidden="true"><span className="bone" /><span className="bone" /><span className="bone" /><span className="bone" /></span>
/** `isLow`: there is no wide picture. */
export const RulerBone = ({ isLow }: { isLow: boolean }) => <div className="site-work-ruler" aria-hidden="true"><span className={`bone${isLow ? ' is-low' : ''}`} /></div>
export const ChapterBones = () => <section className="site-work-chapters" aria-hidden="true"><h2><span className="bone" /></h2><BoneRows count={7} /></section>

/** The whole page, until it is known how it will look: with a wide picture, or with its cover. A name that stood there before would jump. */
export function WorkBones({ name }: { name: string | null }) {
  return (
    <div className="site-work-bones" role="status" aria-label="Loading">
      <div className="site-work-head is-wide">
        <h1 className="site-work-name" id="source-manga-title"><span className="sr-only">{name ?? 'Loading'}</span><span className="bone" aria-hidden="true" /></h1>
        <div className="site-work-side"><div className="site-work-about"><StoryBones /></div><div className="site-work-does"><PlateBones /></div></div>
      </div>
      <RulerBone isLow={false} />
      <div className="site-work-columns" aria-hidden="true">
        <ChapterBones />
        <section className="site-work-places"><h2><span className="bone" /></h2>{Array.from({ length: 4 }, (_, i) => <div key={i} className="site-line is-bone"><span className="bone" /><span className="bone" /><span className="bone" /></div>)}</section>
      </div>
    </div>
  )
}

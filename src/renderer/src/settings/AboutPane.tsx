import { Item } from './parts'

/** Whose the works are and where the app knows of them, once and in short: the pages themselves do not speak of it. */
export function AboutPane() {
  return (
    <div>
      <h2>About</h2>
      <p className="set-lead">Series and covers belong to their authors and publishers.</p>
      <Item title="Calendar" text="Names and covers are from AniList. The days of chapters are from MangaUpdates and the magazines." testId="about-calendar" />
      <Item title="Where the anime stopped" text="The chapters are from MangaUpdates, where readers write them down. The seasons are from AniList." testId="about-anime" />
      <Item title="Sites" text="What kind of series it is and how well it is known are from AniList and MangaUpdates." testId="about-sites" />
    </div>
  )
}

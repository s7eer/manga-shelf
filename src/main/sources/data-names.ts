/**
 * What things are usually called in the data of a site (data-path.ts). A recipe only names what is called otherwise.
 */
import type { DataName, SiteRecipe } from '../../shared/sites'

const USUAL: Record<DataName, string> = {
  title: 'title|name|postTitle|post_title|seriesTitle|series_title|series_name|mangaTitle|manga_title|manga_name',
  names: 'altTitles|alt_titles|alternativeTitles|alternative_titles|alternativeNames|alternative_names|otherNames|other_names|synonyms|aliases',
  slug: 'slug|series_slug|manga_slug|hid|uuid|id|_id',
  id: 'id|_id|hid|uuid',
  aniList: 'anilist_id|anilistId|idAniList',
  url: 'url|link|permalink|href',
  cover: 'cover|cover_url|coverUrl|cover_image|coverImage|thumbnail|thumbnail_url|thumb|poster_url|posterUrl|poster|image_url|imageUrl|image|featuredImage|picture',
  story: 'description|summary|synopsis|story|about|overview|postContent',
  genres: 'genres|genre|categories|tags',
  tags: '',
  state: 'status|state|seriesStatus|publication_status',
  kind: 'type|kind|seriesType|series_type|format|country|originalLanguage|original_language',
  author: 'author|authors|writer|writers',
  artist: 'artist|artists|illustrator',
  adult: 'adult|is_adult|isAdult|nsfw|is_nsfw|isNsfw',
  rating: 'contentRating|content_rating',
  languages: '',
  year: '',
  last: '',
  anew: '',
  latest: 'latest_chapter|latestChapter|last_chapter|lastChapter',
  number: 'number|chapter_number|chapterNumber|chapter|chap|num|no|index|order',
  name: 'title|name|chapter_title|chapterTitle|chapter_name|chapterName',
  volume: 'volume|vol|volume_number|volumeNumber',
  at: 'date|published_at|publishedAt|publishAt|release_date|releaseDate|released_at|releasedAt|created_at|createdAt|uploaded_at|uploadedAt|updated_at|updatedAt',
  language: 'language|lang|translatedLanguage|translated_language',
  team: 'team|group|scanlator',
  locked: 'locked|is_locked|isLocked|premium|is_premium|isPremium|paid|is_paid|isPaid|price|coins',
  elsewhere: 'external_url|externalUrl',
  work: 'series|manga|novel|comic|work|book',
  images: 'images|pages|image_urls|imageUrls|page_urls|pageUrls|page_images|pageImages|chapter_images|chapterImages',
  text: 'content|text|body|html|chapter_content|chapterContent'
}

export type Names = Record<DataName, string>

export const namesOf = ({ data }: Pick<SiteRecipe, 'data'>): Names => ({ ...USUAL, ...data })

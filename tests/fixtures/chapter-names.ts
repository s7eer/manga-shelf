/**
 * Real-world shapes of chapter files and folders, each with the chapter a person would say it is.
 * `want`: the number, 'none' when there is no number (oneshot, extra), 'volume:N' for a whole volume.
 * `from`: where the shape comes from. Titles are mixed freely; what matters is the shape.
 */
export interface Name { name: string; want: number | string; from: string }
const n = (from: string, list: [string, number | string][]): Name[] => list.map(([name, want]) => ({ name, want, from }))

export const NAMES: Name[] = [
  // As a download program names them.
  ...n('HakuNeko and PDF', [
    ['ch1', 1], ['ch31.5', 31.5], ['ch37-color', 37], ['Chapter 1', 1], ['Chapter 41.1', 41.1], ['# 1', 1], ['# 110', 110]
  ]),
  // Mihon / Tachiyomi: "<scanlator>_<chapter name>", since 0.19 with "_" and six characters of a hash behind it.
  ...n('Mihon', [
    ['Chapter 12', 12], ['Sable Scans_Chapter 12', 12], ['Sable Scans_Chapter 12_3fa94c', 12], ['MANGA Plus_#012', 12], ['MANGA Plus_#1123_a81f02', 1123],
    ['Meteor Scans_Vol.1 Ch.1 - The Boy Who Was Sent', 1], ['Vol.1 Ch.12.5 - Extra', 12.5], ['Vol.1 Ch.12.5 - Extra_09bd1e', 12.5],
    ['Oneshot', 'none'], ['Official_Oneshot_77ab21', 'none'], ['Ch.12', 12], ['Ch.0', 0], ['Vol.0 Ch.0 - Prologue', 0], ['Webtoons_Episode 12', 12], ['Webtoons_(S2) Episode 34', 34],
    ['LINE Webtoon_Ep. 101 - Final', 101], ['Webtoons_[Season 2] Ep. 5', 5], ['Unknown_12', 12], ['Chapter', 'none'], ['12Scans_Chapter 7', 7], ['Team 86_Chapter 9', 9],
    ['Inkwell_Ch.12_2f1c55', 12], ['1st Lamp Manga_Chapter 44', 44], ['Sable Scans_Chapter 12_123456', 12], ['7_12', 12]
  ]),
  // Suwayomi (Tachidesk) writes the same "<scanlator>_<name>".
  ...n('Suwayomi', [['Cinder Scans_Chapter 101 - Return', 101], ['Official_Chapter 3', 3], ['Breeze_Chapter 000', 0]]),
  // Kotatsu keeps "<index>_<name>" folders inside its archive and names single files after the chapter.
  ...n('Kotatsu', [['Chapter 12 - Vol 2', 12], ['0012_Chapter 12', 12], ['Vol 2 Chapter 12', 12], ['Глава 12', 12], ['Том 2 Глава 12', 12], ['Том 2. Глава 12.5', 12.5]]),
  // HakuNeko writes the site's own title without \ / : * ? " < > |
  ...n('HakuNeko', [
    ['Vol.01 Ch.0012 - The Title (en) [Some Group]', 12], ['Vol.01 Ch.0012.5 - Extra (en) [Some Group]', 12.5], ['Ch.0001 - Start (ar) [فريق البندق]', 1], ['Ch.0000 - Prologue (en) [Group]', 0],
    ['Ch.0012.5 - Extra', 12.5], ['Volume 3 Chapter 25 The Fall', 25], ['Episode 7', 7], ['Season 2 Episode 13', 13], ['Season 2 Chapter 13', 13], ['S2 Chapter 13', 13], ['S2 - 13', 13],
    ['12 The Title', 12], ['354 - مشروع الطريق - العمق', 354], ['0a - السياف الاسود', 0], ['Chapter 100 End', 100], ['Chapter 12 [END]', 12], ['Prologue', 'none'], ['Epilogue', 'none'],
    ['Special 3', 3], ['Side Story 4', 4], ['Extra 1', 1], ['Bonus Chapter 2', 2], ['Volume 6', 'volume:6'], ['Notice', 'none'], ['Hiatus Notice 2024', 'none']
  ]),
  // FMD2 (Free Manga Downloader): "%MANGA% %CHAPTER%" and numbered forms.
  ...n('FMD2', [
    ['One Piece 1100', 1100], ['One Piece [1100]', 1100], ['0012 One Piece Chapter 12', 12], ['0012 - Chapter 12', 12], ['[0012] One Piece 12', 12], ['One Piece Vol.99 Ch.1003', 1003],
    ['One Piece Chapter 1003 - A Night', 1003], ['One Piece v099 c1003', 1003], ['One_Piece_Chapter_1003', 1003], ['One Piece Vol. 99 Chapter 1003.5', 1003.5]
  ]),
  // gallery-dl: folder "v01 c012.5: Title" (":" becomes "_" on Windows), files "Name_c012_001.jpg".
  ...n('gallery-dl', [
    ['v01 c012', 12], ['c012', 12], ['c012.5', 12.5], ['v01 c012.5_ Title', 12.5], ['c001_ Romance Dawn', 1], ['c000', 0], ['c1100_ Title 2', 1100], ['12345 Oneshot', 'none']
  ]),
  // inkwell-downloader: "[Group] Volume. 1 Chapter. 12 - Title".
  ...n('inkwell-downloader', [
    ['Volume. 1 Chapter. 12', 12], ['[Group] Volume. 1 Chapter. 12 - Title', 12], ['Vol. 1 Ch. 12', 12], ['Ch. 12', 12], ['Chapter. 12', 12], ['[Group] Oneshot', 'none'], ['Volume. 1 Chapter. 0', 0], ['Volume. 2', 'volume:2'],
    ['Volume. No Volume Chapter. 5', 5]
  ]),
  // Scene and digital releases.
  ...n('releases', [
    ['One Piece 1080 (2023) (Digital) (1r0n)', 1080], ['Chainsaw Man 120 (2023) (Digital) (danke-Empire)', 120], ['Blue Box - c001 (v01) [Viz]', 1], ['Blue Box - c001 (v01) - p000 [dig] [Viz]', 1],
    ['c001 (v01)', 1], ['c001-008 (v01)', 1], ['Berserk c001-008', 1], ['Berserk Chapter 364.5', 364.5], ['20th Century Boys 012', 12], ['20th Century Boys - c012 (v02)', 12], ['Mob Psycho 100 - 012', 12],
    ['Mob Psycho 100 012', 12], ['Mob Psycho 100 c012', 12], ['86 - Eighty Six - Ch.1', 1], ['Zom 100 Chapter 12', 12], ['7 Seeds 100', 100], ['Kaiju No. 8 - 012', 12], ['Kaiju No. 8 012 (2021) (Digital)', 12], ['Kaiju No. 8 #12', 12],
    ['Dr. STONE 012', 12], ['Gantz 0 Chapter 3', 3], ['No. 6 Chapter 12', 12], ['Oshi no Ko 012v2', 12], ['Frieren 012v2 [Group]', 12], ['Frieren - 012 v2', 12], ['Chapter 12v2', 12], ['Chapter 12 v2', 12], ['c012v2', 12],
    ['Tomodachi Game - Chapter 45 HQ 1600px', 45], ['Chapter 12 (1080p)', 12], ['Chapter 12 [2048x1536]', 12], ['[2024-05-12] Chapter 12', 12], ['2024-05-12 Chapter 12', 12], ['2024.05.12 - 012', 12], ['Chapter 12 (12-05-2024)', 12],
    ['Dragon Ball Super 2023 Special 88', 88], ['Vagabond_v01_c001', 1], ['Vagabond.v01.c001', 1], ['vagabond-chapter-12', 12], ['vagabond_12', 12], ['vagabond-12', 12], ['vagabond 012-013', 12], ['Chapter 12-13', 12], ['Chapter 12 & 13', 12], ['Chapter 12 + 13', 12], ['Chapter 12,5', 12.5], ['Chapter 12-5', 12.5], ['Chapter 12_5', 12.5], ['Chapter 12.1.2', 12.1], ['Chapter 12a', 12.1], ['Chapter 12b', 12.2], ['Chapter 12A', 12.1], ['Chapter 12.05', 12.05], ['Chapter 012.10', 12.1],
    ['CH_012', 12], ['CH-012', 12], ['Ch 12', 12], ['chap12', 12], ['Chap 12', 12], ['Chp. 12', 12], ['Chpt 12', 12], ['Chapter #12', 12], ['Chapter No. 12', 12], ['Chapter.12', 12], ['Chapter:12', 12], ['Chapter - 12', 12], ['CHAPTER 012 - END', 12], ['Ch.00125', 125], ['Chapter 00012', 12], ['Chapter 10000', 10000], ['5001', 5001]
  ]),
  // Webtoons and manhwa sites.
  ...n('manhwa', [
    ['Episode 12', 12], ['Ep. 12', 12], ['Ep 12', 12], ['EP12', 12], ['Ep.12 - Title', 12], ['[Season 3] Ep. 12', 12], ['[S3] Episode 12', 12], ['S3 Ep 12', 12], ['S3E12', 12], ['S03E12', 12], ['Season 1 - Chapter 5', 5], ['(S2) Ep. 13', 13], ['Tower of God S3 Ep. 12', 12], ['Tower of God Season 2 Chapter 120', 120], ['Solo Leveling Chapter 179 (END)', 179], ['Chapter 200 [Season 1 End]', 200], ['Side Story Ep. 3', 3], ['Special Episode 2', 2], ['Hiatus Special Ep. 1', 1]
  ]),
  // Arabic: sites, teams and Telegram channels.
  ...n('Arabic', [
    ['الفصل 12', 12], ['الفصل 12.5', 12.5], ['فصل 12', 12], ['الفصل ١٢', 12], ['الفصل ١٢٫٥', 12.5], ['١٢', 12], ['الفصل: 12', 12], ['الفصل-12', 12], ['الفصل_12', 12], ['الفصل رقم 12', 12], ['الفصل 0', 0], ['الفصل 0 - المقدمة', 0],
    ['الفصل 1100 - ون بيس', 1100], ['ون بيس 1100', 1100], ['ون بيس الفصل 1100', 1100], ['ون بيس - 1100', 1100], ['[البندق] ون بيس 1100', 1100], ['ون بيس الفصل 1100 مترجم', 1100], ['مانجا ون بيس الفصل 1100 مترجم عربي', 1100], ['المجلد 3 الفصل 12', 12], ['مجلد 3 فصل 12', 12], ['المجلد 3', 'volume:3'], ['المجلد الثالث', 'volume:3'],
    ['الموسم 2 الفصل 13', 13], ['الموسم الثاني الفصل 13', 13], ['الحلقة 12', 12], ['الفصل الثاني عشر', 12], ['الفصل الأخير', 'none'], ['الفصل 200 الأخير', 200], ['فصل خاص', 'none'], ['فصل خاص 2', 2], ['الفصل 12 والأخير', 12], ['قاتل الشياطين 205', 205], ['جوجوتسو كايسن 236', 236], ['هجوم العمالقة - الفصل 139', 139],
    ['البارت الأول', 1], ['البارت الثاني عشر', 12], ['البارت 12', 12], ['بارت ١٢', 12], ['بارت12', 12], ['البارت (12)', 12], ['بـــارت 12', 12], ['ظل القصر - البارت 12 - العودة', 12], ['رواية ظل القصر البارت الخامس', 5], ['البارت الأخير', 'none'],
    ['الفصـــل 12', 12], ['الفَصْلُ 12', 12], ['الفَصْلُ الثاني عشر', 12], ['بارت 2 الفصل 12', 12], ['الفصل 12 بارت 2', 12.2], ['عمي بارتولوميو', 'none'], ['بارتولوميو 7', 7],
    ['354 - مشروع الطريق', 354], ['0b - مطاردة الشيطان', 0], ['Chapter 12 مترجم', 12], ['Ch.12 [فريق البندق]', 12], ['ch 12 ar', 12], ['Berserk_Ar_364', 364], ['OP-1100-AR', 1100], ['‏الفصل 12', 12], ['الفصل  12  (بجودة عالية)', 12]
  ]),
  // Other languages people have files in.
  ...n('other languages', [
    ['Chapitre 12', 12], ['Chap.12', 12], ['Capítulo 12', 12], ['Cap 12', 12], ['Cap. 12', 12], ['Capitolo 12', 12], ['Kapitel 12', 12], ['Bölüm 12', 12], ['12. Bölüm', 12], ['Bab 12', 12], ['Chương 12', 12], ['第12話', 12], ['第12话', 12], ['第十二話', 12], ['第01巻', 'volume:1'], ['第3巻 第12話', 12], ['12화', 12], ['제12화', 12], ['시즌2 12화', 12], ['ตอนที่ 12', 12], ['Tome 3 Chapitre 25', 25], ['Volumen 3 Capítulo 25', 25]
  ]),
  // Whole volumes.
  ...n('volumes', [
    ['Berserk v01 (2003) (Digital) (danke-Empire)', 'volume:1'], ['Berserk v41 (2022)', 'volume:41'], ['Vinland Saga v01', 'volume:1'], ['20th Century Boys v01', 'volume:1'], ['Volume 1', 'volume:1'], ['Vol. 01', 'volume:1'], ['Vol.03', 'volume:3'], ['v12', 'volume:12'], ['Tome 3', 'volume:3'], ['Berserk Deluxe v01', 'volume:1'], ['Monster - Perfect Edition v01 (2014)', 'volume:1'], ['Volume 01-05', 'volume:1']
  ]),
  // Without a number of their own.
  ...n('no number', [
    ['Extra', 'none'], ['Extras', 'none'], ['Omake', 'none'], ['Afterword', 'none'], ['Artbook 2020', 'none'], ['Volume Extras', 'none'], ['Vol.30 Omake', 'none'], ['Pilot', 'none'], ['One-shot', 'none'], ['Colored Edition', 'none'], ['Databook 1', 'none']
  ]),
  // Digits that are glued to letters, volumes behind a title with a number, ranges and halves without a word.
  ...n('glued and short', [
    ['JJK12', 12], ['JJK012', 12], ['JJK12.5', 12.5], ['JJK12_final', 12], ['12JJK', 12], ['12th chapter', 12], ['12ar', 12], ['TokyoGhoulRe12', 12], ['ناروتو12', 12], ['ف12', 12], ['ف 12', 12], ['3abq12', 12],
    ['Prologue_3fa94c', 'none'], ['The Black Swordsman_09bd1e', 'none'], ['Mob Psycho 100 v01', 'volume:1'], ['No.6 v01', 'volume:1'], ['Ranma 1-2 v05', 'volume:5'], ['Ranma ½ v05', 'volume:5'], ['Naruto 012 v02', 12],
    ['Vol. 1 - 12', 12], ['v2 - 12', 12], ['v01 - 012', 12], ['Vol 1-3', 'volume:1'], ['Volumes 1 - 3', 'volume:1'], ['Christmas 2020', 'none'], ['Jujutsu 3 of 12', 3], ['12-5', 12.5], ['6-9', 6], ['10-15', 10], ['001-010', 1]
  ]),
  // Titles with a word in them that also marks extras.
  ...n('titles like extras', [
    ['Special A - Ch 12', 12], ['Bonus Stage - Ch 12', 12], ['Prologue of Love - Ch 12', 12], ['Special A 12', 12], ['Special Chapter 2', 2], ['Extra - 5', 5], ['Special_ Chapter 3', 3]
  ]),
  // Very long names and names Windows had to change.
  ...n('long and odd', [
    [`I Was Reincarnated as the 7th Prince so I Can Take My Time Perfecting My Magical Ability - Chapter 12 - ${'A Very Long Chapter Title That Goes On '.repeat(3).trim()}`, 12],
    ['Re_Zero - Chapter 12', 12], ['Re꞉Zero Chapter 12', 12], ['Chapter 12 – “What？”', 12], ['Chapter\u00a012', 12], ['  Chapter 12  ', 12], ['Chapter 12.', 12], ['Chapter １２', 12], ['100% Chapter 3', 3], ['Chapter 3 - 100 Girlfriends', 3], ['Chapter 3 - Year 2049', 3], ['3 - Year 2049', 3], ['The 100 Girlfriends 12', 12], ['Chapter 12 Part 2', 12.2], ['Chapter 12 (Part 2)', 12.2], ['Chapter 12 pt.2', 12.2], ['Chapter 12 - Part 1', 12.1], ['Part 5 Chapter 12', 12], ['JoJo Part 8 - 012', 12], ['Act 3', 3], ['Stage 12', 12], ['Mission 45', 45], ['Mission_ 45', 45], ['File 12', 12], ['Page.12', 12], ['Night 12', 12], ['Round 12', 12], ['Case 12', 12], ['Quest 12', 12], ['Story 12', 12], ['Scene 12', 12], ['Track 12', 12], ['Lesson 12', 12], ['Phase 12', 12], ['No.12', 12], ['Room 12', 12]
  ])
]

/** Whole folders: which number counts is often seen only beside the other names. The files stand in the order a person reads them. */
export interface NamedFolder { what: string; folder: string; files: string[]; numbers: number[] }
const count = (length: number, name: (n: number) => string, number = (n: number): number => n): Pick<NamedFolder, 'files' | 'numbers'> => {
  const all = Array.from({ length }, (_, index) => index + 1)
  return { files: all.map(name), numbers: all.map(number) }
}
export const FOLDERS: NamedFolder[] = [
  { what: 'titles with a number in them', folder: 'Night Train', files: ['1 Departure.cbz', '2 Agent 47.cbz', '3 Room 101.cbz', '4 The End of the Line.cbz', '5 Home.cbz'], numbers: [1, 2, 3, 4, 5] },
  { what: 'a dot behind the number', folder: 'Hotel', ...count(12, (n) => `${n}. Room ${n + 200}.cbz`) },
  { what: 'titles that end in a number each', folder: 'Nights', ...count(5, (n) => `${n} Night of ${n + 20}.cbz`) },
  { what: 'an agent called 007', folder: 'Agents', files: ['08 Paris.cbz', '09 Rome.cbz', '10 Agent 007.cbz'], numbers: [8, 9, 10] },
  { what: 'a series that begins with a number', folder: 'Comics', ...count(12, (n) => `7 Seeds ${n}.cbz`) },
  { what: 'such a series with chapter titles', folder: 'Comics', files: ['100 Bullets 1 - The 3 Men.cbz', '100 Bullets 2 - Agent 47.cbz', '100 Bullets 3 - Home.cbz'], numbers: [1, 2, 3] },
  { what: 'a series called like its folder', folder: '20 Century', ...count(5, (n) => `20 Century ${n}.cbz`) },
  { what: 'a series that ends in a number', folder: 'Mob', ...count(12, (n) => `Mob Psycho 100 ${n}.cbz`) },
  { what: 'the part of the series in front', folder: 'JoJo', ...count(12, (n) => `JoJo Part 4 ${n}.pdf`) },
  { what: 'years in front', folder: 'Batman', ...count(5, (n) => `${2015 + n} Batman ${n}.cbz`) },
  { what: 'sizes behind', folder: 'Berserk', ...count(5, (n) => `Berserk ${n} 1200x1800.pdf`) },
  { what: 'one of twelve', folder: 'Jujutsu', ...count(12, (n) => `Jujutsu ${n} of 12.cbz`) },
  { what: 'letters glued to it', folder: 'Kaisen', ...count(24, (n) => `JJK${n}.pdf`) },
  { what: 'Arabic letters glued to it', folder: 'مانجا', ...count(12, (n) => `ناروتو${n}.pdf`) },
  { what: 'a language glued to it', folder: 'Jujutsu', ...count(12, (n) => `${n}ar.pdf`) },
  { what: 'halves with a dash', folder: 'Berserk', files: ['12.cbz', '12-5.cbz', '13.cbz'], numbers: [12, 12.5, 13] },
  { what: 'halves of the first chapters, as sites write them', folder: 'Reborn', files: ['chapter-1.cbz', 'chapter-1-5.cbz', 'chapter-2.cbz', 'chapter-3.cbz', 'chapter-10.cbz', 'chapter-10-1.cbz'], numbers: [1, 1.5, 2, 3, 10, 10.1] },
  { what: 'the same without a word', folder: 'Reborn', files: ['1.cbz', '1-5.cbz', '2.cbz', '3.cbz'], numbers: [1, 1.5, 2, 3] },
  { what: 'small ranges', folder: 'Berserk', files: ['1-5.pdf', '6-9.pdf', '10-15.pdf'], numbers: [1, 6, 10] },
  { what: 'volume and chapter with a dash', folder: 'Berserk', files: ['1-1.cbz', '1-2.cbz', '1-10.cbz', '2-1.cbz', '2-2.cbz'], numbers: [1, 1, 1, 2, 2] },
  { what: 'a volume in front, no word for the chapter', folder: 'Naruto', files: ['Vol. 1 - 1.cbz', 'Vol. 1 - 2.cbz', 'Vol. 2 - 3.cbz', 'Vol. 2 - 4.cbz'], numbers: [1, 2, 3, 4] },
  { what: 'the same chapter in two formats', folder: 'Night Train', files: ['1 Departure.cbz', '1 Departure.pdf', '2 Agent 47.cbz', '2 Agent 47.pdf', '3 Home.cbz', '3 Home.pdf'], numbers: [1, 1, 2, 2, 3, 3] },
  { what: 'two ways of naming in one folder', folder: 'Berserk', files: ['1.pdf', '2.pdf', '3.pdf', 'Chapter 4.cbz', 'Ch.5.cbr', 'Berserk 6.zip'], numbers: [1, 2, 3, 4, 5, 6] }
]

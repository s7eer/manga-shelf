/** Line icons drawn on a 24-unit grid; they take the colour of the text around them. */
const PATHS = {
  home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z',
  find: 'M10.500 4.500a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15 15l5 5',
  voice: 'M4 10v4h3l5 4V6L7 10zM15.500 9c1.300 1.700 1.300 4.300 0 6M18 6.500c2.600 3.200 2.600 7.800 0 11',
  pause: 'M8 5v14M16 5v14',
  books: 'M5 4h4v16H5zM10 4h4v16h-4zM15.5 5l3.6-.9 3 14.6-3.7.9z',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  calendar: 'M4 6h16v14H4zM4 10.500h16M8.500 3.500v4M15.500 3.500v4',
  bell: 'M6.500 16.500V11a5.500 5.500 0 0 1 11 0v5.500l1.500 1.500H5zM10 20.500a2.100 2.100 0 0 0 4 0',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
  back: 'M15 5l-7 7 7 7',
  spread: 'M3 5h9v14H3zM12 5h9v14h-9z',
  single: 'M7 4h10v16H7z',
  scroll: 'M7 3h10v7H7zM7 13h10v8H7z',
  bookmark: 'M7 4h10v16l-5-4-5 4z',
  list: 'M4 7h16M4 12h16M4 17h10',
  pages: 'M4 4h6.500v6.500H4zM13.500 4H20v6.500h-6.500zM4 13.500h6.500V20H4zM13.500 13.500H20V20h-6.500z',
  plus: 'M12 5v14M5 12h14',
  fullscreen: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  play: 'M8 5l11 7-11 7z',
  check: 'M5 12l5 5 9-10',
  search: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM15.300 15.300 20 20',
  more: 'M5.4 12a.6.6 0 1 0 1.2 0 .6.6 0 1 0-1.2 0M11.4 12a.6.6 0 1 0 1.2 0 .6.6 0 1 0-1.2 0M17.4 12a.6.6 0 1 0 1.2 0 .6.6 0 1 0-1.2 0',
  translate: 'M3 6h11M8.5 4v2M12 6c-1 4.5-4 7.500-8 9M5.500 9c1.200 2.600 3.200 4.600 6 6M12.500 20l4-10 4 10M14 17h5',
  spark: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z'
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}

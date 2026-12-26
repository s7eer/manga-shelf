/**
 * The mark of the app: chapters as strips, the red line where the reader is, and what comes after it. It is build/icon.svg without the plate, which only a
 * light task bar needs, in the colours of the app.
 */
export const AppMark = () => (
  <svg className="app-mark" viewBox="0 0 100 100" aria-hidden="true">
    <g transform="translate(15.9 0) skewX(-9.6)">
      <g className="is-read">
        <rect x="3.5" y="13" width="16.3" height="74" rx="1.4" />
        <rect x="22.4" y="13" width="16.3" height="74" rx="1.4" />
        <rect x="41.3" y="13" width="16.3" height="74" rx="1.4" />
      </g>
      <rect className="is-ahead" x="72.5" y="13" width="8.2" height="74" rx="1.4" />
      <rect className="is-place" x="60.7" width="9" height="100" rx="1.4" />
    </g>
  </svg>
)

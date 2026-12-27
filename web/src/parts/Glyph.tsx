const PATHS = {
  x: 'M4 4l8 8M12 4l-8 8', out: 'M6 4h6v6M12 4L4.5 11.5', left: 'M10 3L5 8l5 5', right: 'M6 3l5 5-5 5', down: 'M3.5 6l4.5 4.5L12.5 6', check: 'M3 8.5l3.2 3.2L13 5', copy: 'M5.5 5.5V3h7.5v7.5h-2.5M3 5.5h7.5V13H3z', plus: 'M8 3v10M3 8h10',
  search: 'M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM10.5 10.5L14 14', menu: 'M2.5 5h11M2.5 11h11', sun: 'M8 5.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6zM8 1.2v1.6M8 13.2v1.6M1.2 8h1.6M13.2 8h1.6M3.2 3.2l1.1 1.1M11.7 11.7l1.1 1.1M12.8 3.2l-1.1 1.1M4.3 11.7l-1.1 1.1', moon: 'M13 9.6A5.6 5.6 0 0 1 6.4 3 5.6 5.6 0 1 0 13 9.6z',
  snow: 'M8 1.8v12.4M2.6 4.9l10.8 6.2M13.4 4.9L2.6 11.1', pause: 'M5.5 3.5v9M10.5 3.5v9', play: 'M5 3.2l7.5 4.8L5 12.8z', again: 'M12.8 6.2A5.2 5.2 0 1 0 13.2 9M13 2.8v3.6H9.4', key: 'M10.5 8.5a3 3 0 1 0-2.9-2.2L2.5 11.4v2.1h2.4v-1.8h1.8l1-1a3 3 0 0 0 2.8-2.2z',
} as const
export type GlyphName = keyof typeof PATHS
export function Glyph({ of, size = 16 }: { of: GlyphName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[of]} /></svg>
}
/** The mark of X. */
export const XMark = ({ size = 15 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.66l-5.21-6.82-5.97 6.82H1.68l7.73-8.84L1.25 2.25h6.83l4.71 6.23zm-1.16 17.52h1.83L7.08 4.13H5.12z" /></svg>

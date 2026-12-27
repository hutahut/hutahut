import type { ReactNode } from 'react'
import { Glyph } from '../../parts/Glyph'

/** A list of things that hold, or, with `no`, of things that do not. */
export const Points = ({ of, no }: { of: ReactNode[]; no?: boolean }) => <ul className={`points${no ? ' no' : ''}`}>{of.map((t, i) => <li key={i}><Glyph of={no ? 'x' : 'check'} size={15} /><span>{t}</span></li>)}</ul>

/** One part of the long page. Links and the list of contents lead to its id. */
export const Part = ({ id, title, children }: { id: string; title: string; children: ReactNode }) => <section id={id} tabIndex={-1} aria-labelledby={`${id}-h`}><h2 id={`${id}-h`}>{title}</h2>{children}</section>

/** A table that turns into blocks on a narrow page when its cells hold sentences. */
export function Table({ head, rows, kind = '', name }: { head: string[]; rows: ReactNode[][]; kind?: string; name: string }) {
  return (
    <table className={kind} aria-label={name}>
      <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => (j ? <td key={j} data-t={head[j]}>{c}</td> : <th key={j} scope="row">{c}</th>))}</tr>)}</tbody>
    </table>
  )
}

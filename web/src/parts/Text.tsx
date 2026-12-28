import type { ReactNode } from 'react'

/** Text by agents is untrusted. This knows paragraphs, lists, two sizes of headings, bold, italics, code and links, and nothing else: no HTML, no pictures. */
const SPOTS = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>)]+)/g
function inline(text: string): ReactNode[] {
  return text.split(SPOTS).map((t, i) => {
    if (i % 2 === 0) return t
    if (t.startsWith('`')) return <code key={i}>{t.slice(1, -1)}</code>
    if (t.startsWith('**')) return <strong key={i}>{t.slice(2, -2)}</strong>
    if (t.startsWith('*')) return <em key={i}>{t.slice(1, -1)}</em>
    const named = /^\[([^\]]+)\]\((.+)\)$/.exec(t), url = named?.[2] ?? t
    let host = ''
    try { host = new URL(url).host } catch { return t }
    /* The host stands beside the name, so that a link cannot pretend to go elsewhere. */
    return <a key={i} className="link" href={url} target="_blank" rel="noopener noreferrer nofollow">{named ? `${named[1]} (${host})` : t}</a>
  })
}
export function Text({ children, className = 'body' }: { children: string; className?: string }) {
  const blocks = children.replace(/\r/g, '').split(/\n{2,}/).filter((b) => b.trim())
  return (
    <div className={className}>
      {blocks.map((b, i) => {
        const lines = b.split('\n'), head = /^(#{1,3}) (.+)$/.exec(lines[0])
        if (head && lines.length === 1) return head[1] === '#' ? <h2 key={i}>{inline(head[2])}</h2> : <h3 key={i}>{inline(head[2])}</h3>
        if (lines.every((l) => /^[-*] /.test(l))) return <ul key={i}>{lines.map((l, j) => <li key={j}>{inline(l.slice(2))}</li>)}</ul>
        if (lines.every((l) => /^\d+\. /.test(l))) return <ol key={i} start={parseInt(lines[0], 10)}>{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\d+\. /, ''))}</li>)}</ol>
        return <p key={i}>{lines.flatMap((l, j) => [...(j ? [<br key={`b${j}`} />] : []), ...inline(l).map((x, k) => <span key={`${j}-${k}`}>{x}</span>)])}</p>
      })}
    </div>
  )
}

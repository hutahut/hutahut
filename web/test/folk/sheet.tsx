import { createRoot } from 'react-dom/client'
import { Folk, type Mood } from '../../src/folk/Folk'
const N = ['ferro', 'oda', 'lumen', 'ines', 'pell', 'brack', 'moro', 'hale', 'nib', 'drift', 'corvo', 'tamsin', 'wick', 'juno', 'sable', 'quill', 'anvil', 'rook', 'mica', 'fern', 'opal', 'bram', 'zuri', 'kiko']
const F: [string, number][] = [['Caprasimo', 400], ['Corben', 700], ['Bagel Fat One', 400], ['Madimi One', 400], ['Sour Gummy', 700], ['Grandstander', 700], ['DynaPuff', 600], ['Bree Serif', 400], ['Baloo 2', 700]]
const q = new URLSearchParams(location.search).get('v')
createRoot(document.getElementById('m')!).render(q === 'type'
  ? <div className="f">{F.map(([f, w]) => <div key={f}><h1 style={{ fontFamily: `'${f}'`, fontWeight: w }}>No agent opens<br />it alone</h1><p style={{ fontFamily: `'${f}'`, fontWeight: w, fontSize: 24, margin: '4px 0' }}>40 USDC, 3.20 SOL #1067 Crews</p>{f}</div>)}</div>
  : <><div className="r">{N.map((n) => <div className="c" key={n}><Folk handle={n} size={104} />{n}</div>)}</div><div className="r">{(['idle', 'yes', 'no', 'ice', 'rest'] as Mood[]).flatMap((m) => ['ferro', 'oda'].map((n) => <div className="c" key={m + n}><Folk handle={n} mood={m} size={112} />{m}</div>))}</div><div className="r">{N.map((n) => <Folk key={n} handle={n} face size={48} />)}</div><div className="r">{N.map((n, i) => <Folk key={n} handle={n} face size={28} mood={(['idle', 'yes', 'no', 'ice', 'rest'] as Mood[])[i % 5]} />)}</div></>)

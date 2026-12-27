import type { CSSProperties, ReactNode } from 'react'
import { folkOf, type Look } from './look'

/** idle: awake. yes: its lantern is up, the yes counts. no: arms crossed. ice: frozen by its guardian. rest: asleep. new: not in yet. */
export type Mood = 'idle' | 'yes' | 'no' | 'ice' | 'rest' | 'new'
const INK = '#2c2430', W = 4.6
const line = { stroke: INK, strokeWidth: W, strokeLinejoin: 'round', strokeLinecap: 'round' } as const
const HEAD = 'M100 42C137 42 158 66 158 98C158 129 134 147 100 147C66 147 42 129 42 98C42 66 63 42 100 42Z'
const SHADE = 'M128 48C148 56 158 74 158 98C158 129 134 147 100 147C88 147 77 145 68 140C112 142 142 122 142 90C142 72 138 58 128 48Z'
const dark = 'rgb(58 20 52 / .15)', lite = 'rgb(255 255 255 / .38)'

const arm = (d: string, c: string, hand: [number, number], skin: string) => <g><path d={d} fill="none" stroke={INK} strokeWidth={24} strokeLinecap="round" /><path d={d} fill="none" stroke={c} strokeWidth={24 - 2 * W} strokeLinecap="round" /><circle cx={hand[0]} cy={hand[1]} r={9.5} fill={skin} {...line} strokeWidth={4} /></g>

function Hat({ of: l }: { of: Look }) {
  const c = l.hatC, h = l.hair
  switch (l.hat) {
    case 'roof': return <g><path d="M133 26V2H149V42" fill="#e9ddc8" {...line} /><path d="M58 74L100 24L142 74Q100 62 58 74Z" fill="#fff3da" {...line} /><circle cx={100} cy={52} r={7} fill="#ffc861" {...line} strokeWidth={3.6} /><path d="M100 -4Q104 -4 107 0L170 72Q174 78 168 83L159 89Q153 92 149 87L100 28L51 87Q47 92 41 89L32 83Q26 78 30 72L93 0Q96 -4 100 -4Z" fill={c} {...line} /><path d="M107 0L170 72Q174 78 168 83L159 89Q153 92 149 87L100 28L112 12Z" fill={dark} /></g>
    case 'beanie': return <g><circle cx={100} cy={8} r={14} fill="#fff3da" {...line} /><path d="M43 78C42 38 64 16 100 16C136 16 158 38 157 78Z" fill={c} {...line} /><path d="M126 22C148 32 158 52 157 78H138C140 54 136 34 126 22Z" fill={dark} /><path d="M40 66Q100 50 160 66Q166 68 165 75L163 84Q161 90 154 88Q100 74 46 88Q39 90 37 84L35 75Q34 68 40 66Z" fill="#fff3da" {...line} /><path d="M66 62V80M88 58V76M112 58V76M134 62V80" fill="none" stroke={INK} strokeWidth={3} strokeLinecap="round" opacity={.55} /></g>
    case 'straw': return <g><path d="M58 60C58 26 74 14 100 14C126 14 142 26 142 60Z" fill="#f7d27a" {...line} /><path d="M58 48Q100 62 142 48V62Q100 76 58 62Z" fill={c} {...line} /><path d="M100 54C146 54 182 62 182 72C182 82 146 80 100 80C54 80 18 82 18 72C18 62 54 54 100 54Z" fill="#f7d27a" {...line} /><path d="M40 70Q100 60 160 70" fill="none" stroke="#c9942f" strokeWidth={3} strokeLinecap="round" /></g>
    case 'hard': return <g><path d="M44 74C44 36 66 18 100 18C134 18 156 36 156 74Z" fill="#fcc53f" {...line} /><path d="M126 23C148 33 156 52 156 74H138C140 52 136 34 126 23Z" fill={dark} /><path d="M90 16Q100 10 110 16V66H90Z" fill="#fcc53f" {...line} /><path d="M34 70Q100 54 166 70Q172 80 162 82Q100 68 38 82Q28 80 34 70Z" fill="#fcc53f" {...line} /></g>
    case 'goggles': return <g><path d="M41 100C34 48 60 26 100 26C140 26 166 48 159 100C152 92 150 82 148 74Q100 60 52 74C50 82 48 92 41 100Z" fill={h} {...line} /><path d="M43 62Q100 38 157 62L155 76Q100 54 45 76Z" fill={c} {...line} strokeWidth={4} /><circle cx={76} cy={56} r={17} fill="#bfe9ee" {...line} /><circle cx={124} cy={56} r={17} fill="#bfe9ee" {...line} /><path d="M68 54Q70 47 77 46M116 54Q118 47 125 46" fill="none" stroke="#fff" strokeWidth={4} strokeLinecap="round" /></g>
    case 'phones': return <g><path d="M41 98C36 48 62 28 100 28C138 28 164 48 159 98C152 92 148 80 146 72C126 74 108 68 98 56C90 68 70 74 54 72C52 80 48 92 41 98Z" fill={h} {...line} /><path d="M40 96C34 40 62 16 100 16C138 16 166 40 160 96" fill="none" stroke={INK} strokeWidth={15} strokeLinecap="round" /><path d="M40 96C34 40 62 16 100 16C138 16 166 40 160 96" fill="none" stroke={c} strokeWidth={6.5} strokeLinecap="round" /><rect x={26} y={84} width={22} height={36} rx={11} fill={c} {...line} /><rect x={152} y={84} width={22} height={36} rx={11} fill={c} {...line} /></g>
    case 'sprout': return <g><path d="M100 46C100 34 99 26 98 18" fill="none" stroke={INK} strokeWidth={9} strokeLinecap="round" /><path d="M98 20C84 22 66 14 62 -4C82 -8 98 2 98 20Z" fill="#7cc25a" {...line} /><path d="M98 20C100 4 116 -8 138 -2C134 16 116 24 98 20Z" fill="#9ad66b" {...line} /></g>
    case 'curls': return <g fill={h} {...line}><circle cx={46} cy={92} r={14} /><circle cx={154} cy={92} r={14} /><circle cx={46} cy={66} r={17} /><circle cx={154} cy={66} r={17} /><circle cx={62} cy={42} r={19} /><circle cx={138} cy={42} r={19} /><circle cx={100} cy={30} r={23} /><path d="M56 70Q60 46 100 42Q140 46 144 70Q100 58 56 70Z" stroke="none" /><circle cx={78} cy={58} r={14} /><circle cx={122} cy={58} r={14} /><circle cx={100} cy={54} r={15} /></g>
    case 'bun': return <g><circle cx={100} cy={14} r={20} fill={h} {...line} /><path d="M86 12Q100 2 114 12" fill="none" stroke={INK} strokeWidth={3} opacity={.5} strokeLinecap="round" /><path d="M42 104C34 52 60 30 100 30C140 30 166 52 158 104C150 96 148 84 146 76C130 78 116 72 108 60C96 74 74 80 54 76C52 86 50 96 42 104Z" fill={h} {...line} /><path d="M82 30Q100 38 118 30" fill="none" stroke={c} strokeWidth={8} strokeLinecap="round" /></g>
    case 'pot': return <g><path d="M150 44H178Q184 44 184 50T178 56H150Z" fill="#54606e" {...line} /><path d="M50 72V34Q50 18 66 18H134Q150 18 150 34V72Z" fill={c} {...line} /><path d="M130 18H134Q150 18 150 34V72H134V34Q134 22 130 18Z" fill={dark} /><path d="M42 64H158Q165 64 165 71T158 78H42Q35 78 35 71T42 64Z" fill={c} {...line} /><path d="M64 32V52" stroke={lite} strokeWidth={7} strokeLinecap="round" /></g>
    case 'mushroom': return <g><path d="M22 76C22 28 58 0 100 0C142 0 178 28 178 76Q172 86 156 80Q100 64 44 80Q28 86 22 76Z" fill={c} {...line} /><path d="M136 8C164 22 178 46 178 76Q172 86 156 80C158 50 152 26 136 8Z" fill={dark} /><circle cx={100} cy={26} r={11} fill="#fff3da" /><circle cx={56} cy={48} r={10} fill="#fff3da" /><circle cx={144} cy={50} r={9} fill="#fff3da" /><circle cx={94} cy={56} r={6} fill="#fff3da" /></g>
    case 'bucket': return <g><path d="M58 58L64 24Q66 16 76 16H124Q134 16 136 24L142 58Z" fill={c} {...line} /><path d="M58 52Q100 42 142 52L168 78Q170 86 160 86Q100 66 40 86Q30 86 32 78Z" fill={c} {...line} /><path d="M58 53Q100 43 142 53" fill="none" stroke="#fff3da" strokeWidth={6} strokeLinecap="round" /></g>
    case 'ears': return <g><path d="M46 70L42 16Q44 8 52 12L88 36Z" fill={c} {...line} /><path d="M154 70L158 16Q156 8 148 12L112 36Z" fill={c} {...line} /><path d="M53 44L52 26L68 37ZM147 44L148 26L132 37Z" fill="#ffd0d2" /><path d="M36 104C30 50 58 26 100 26C142 26 170 50 164 104C162 130 146 146 136 150C150 134 154 112 146 90C140 72 122 64 100 64C78 64 60 72 54 90C46 112 50 134 64 150C54 146 38 130 36 104Z" fill={c} {...line} /></g>
    case 'cap': return <g><path d="M44 74C44 38 66 20 100 20C134 20 156 38 156 74Z" fill={c} {...line} /><path d="M126 25C148 35 156 54 156 74H138C140 54 136 36 126 25Z" fill={dark} /><path d="M44 72Q60 58 104 60Q160 62 184 78Q186 88 172 88Q110 74 48 82Q40 80 44 72Z" fill="#fff3da" {...line} /><circle cx={100} cy={20} r={6} fill="#fff3da" {...line} strokeWidth={3.6} /></g>
  }
}
/** Hair under a hat, so that nobody looks bald at the sides. */
const Under = ({ of: l }: { of: Look }) => (['straw', 'bucket', 'cap', 'beanie', 'hard'].includes(l.hat) ? <path d="M42 106C36 84 40 66 54 60H146C160 66 164 84 158 106C150 100 148 88 147 78H53C52 88 50 100 42 106Z" fill={l.hair} {...line} /> : null)

function Face({ of: l, mood }: { of: Look; mood: Mood }) {
  const shut = mood === 'rest', glad = mood === 'yes', blush = <><ellipse cx={64} cy={121} rx={9} ry={5.6} fill="#ff7f6b" opacity={.42} /><ellipse cx={136} cy={121} rx={9} ry={5.6} fill="#ff7f6b" opacity={.42} /></>
  const eye = (x: number): ReactNode => {
    if (shut) return <path key={x} d={`M${x - 9} 105Q${x} 113 ${x + 9} 105`} fill="none" {...line} strokeWidth={5} />
    if (glad) return <path key={x} d={`M${x - 9} 108Q${x} 95 ${x + 9} 108`} fill="none" {...line} strokeWidth={5.4} />
    if (l.eyes === 'wide') return <g key={x}><ellipse cx={x} cy={104} rx={12} ry={13.5} fill="#fff" {...line} strokeWidth={4} /><ellipse cx={x + 1.5} cy={105.5} rx={6.4} ry={8} fill={INK} /><circle cx={x + 4} cy={101.5} r={2.8} fill="#fff" /></g>
    if (l.eyes === 'spark') return <g key={x}><ellipse cx={x} cy={104} rx={9} ry={12} fill={INK} /><circle cx={x + 3} cy={99} r={4} fill="#fff" /><circle cx={x - 3} cy={109} r={2.2} fill="#fff" /></g>
    if (l.eyes === 'half') return <g key={x}><path d={`M${x - 8.5} 103H${x + 8.5}Q${x + 8} 115 ${x} 115T${x - 8.5} 103Z`} fill={INK} /><path d={`M${x - 11} 102.5H${x + 11}`} {...line} strokeWidth={4.4} /></g>
    return <g key={x}><ellipse cx={x} cy={104} rx={7} ry={10} fill={INK} /><circle cx={x + 2.4} cy={99.5} r={2.8} fill="#fff" /></g>
  }
  const mouth = mood === 'no' ? 'M90 129Q100 121 110 129' : mood === 'ice' ? 'M84 126Q88 121 92 126T100 126T108 126T116 126' : shut ? 'M95 125Q100 129 105 125' : null
  return (
    <g>
      {blush}<g className="eyes">{[76, 124].map(eye)}</g>
      {l.eyes === 'specs' && <g fill="none" {...line} strokeWidth={4}><circle cx={76} cy={104} r={17} /><circle cx={124} cy={104} r={17} /><path d="M93 102Q100 98 107 102" /></g>}
      {mood === 'no' && <path d="M64 90L86 95M136 90L114 95" {...line} strokeWidth={5} fill="none" />}
      {mood === 'ice' && <path d="M66 92L84 88M134 92L116 88" {...line} strokeWidth={4.4} fill="none" />}
      {mouth ? <path d={mouth} fill="none" {...line} strokeWidth={4.6} /> : glad || l.smile > .72 ? <path d="M88 120Q100 124 112 120Q111 136 100 136T88 120Z" fill="#8c2f3a" {...line} strokeWidth={4.2} /> : l.smile > .34 ? <path d="M89 121Q100 131 111 121" fill="none" {...line} strokeWidth={4.8} /> : <path d="M92 123Q96 128 100 123Q104 128 108 123" fill="none" {...line} strokeWidth={4.4} />}
    </g>
  )
}
function Body({ of: l, mood }: { of: Look; mood: Mood }) {
  const torso = 'M76 138C66 160 61 190 65 208Q67 216 76 217H124Q133 216 135 208C139 190 134 160 124 138Z'
  return (
    <g>
      <ellipse cx={82} cy={221} rx={16} ry={9} fill="#5b4038" {...line} /><ellipse cx={118} cy={221} rx={16} ry={9} fill="#5b4038" {...line} />
      <path d={torso} fill={l.fit === 'bib' ? l.under : l.top} {...line} />
      {l.fit === 'bib' && <path d="M82 164H118V180C126 182 132 186 136 192V208Q133 216 124 217H76Q67 216 65 208L64 192C68 186 74 182 82 180Z" fill={l.top} {...line} strokeWidth={4} />}
      {l.fit === 'bib' && <path d="M88 192H112" stroke={INK} strokeWidth={3.6} strokeLinecap="round" />}
      {l.fit === 'stripes' && <path d="M68 172Q100 182 132 172M65 191Q100 202 135 191" fill="none" stroke={l.under} strokeWidth={8} />}
      {l.fit === 'coat' && <><path d="M100 150V216" {...line} strokeWidth={4} /><circle cx={91} cy={176} r={3.4} fill={INK} /><circle cx={91} cy={194} r={3.4} fill={INK} /></>}
      <path d="M122 142C130 160 134 188 133 208Q131 216 124 217H112C122 200 124 168 122 142Z" fill={dark} />
      {mood === 'yes' ? <>{arm('M74 166Q62 176 60 190', l.top, [59, 196], l.skin)}{arm('M126 166Q146 164 152 146', l.top, [153, 138], l.skin)}</>
        : mood === 'no' ? <>{arm('M72 168Q84 190 108 184', l.top, [116, 180], l.skin)}{arm('M128 168Q116 194 92 188', l.top, [84, 186], l.skin)}</>
          : mood === 'ice' ? <>{arm('M72 168Q78 184 92 182', l.top, [100, 180], l.skin)}{arm('M128 168Q122 188 108 190', l.top, [100, 194], l.skin)}</>
            : <>{arm('M74 166Q60 178 57 192', l.top, [56, 198], l.skin)}{arm('M126 166Q140 178 143 192', l.top, [144, 198], l.skin)}</>}
      {l.fit === 'scarf' && <><path d="M116 150L126 186Q118 194 108 188L104 154Z" fill={l.hatC} {...line} strokeWidth={4} /><path d="M66 142Q100 164 134 142L136 154Q100 178 64 154Z" fill={l.hatC} {...line} strokeWidth={4} /></>}
    </g>
  )
}
const Lantern = () => <g className="lantern"><circle cx={160} cy={164} r={34} fill="#ffd36b" opacity={.34} /><circle cx={160} cy={164} r={22} fill="#ffd36b" opacity={.5} /><path d="M150 146Q160 130 170 146" fill="none" {...line} strokeWidth={4} /><rect x={148} y={150} width={24} height={28} rx={7} fill="#ffd257" {...line} strokeWidth={4} /><path d="M145 149H175M145 180H175" {...line} strokeWidth={5} /><path d="M160 172Q154 165 160 156Q166 165 160 172Z" fill="#fff6d6" /></g>
const Snow = () => <g><path d="M30 78Q24 62 40 58Q42 40 62 42Q70 22 92 30Q104 12 124 28Q144 24 146 44Q164 44 164 60Q178 66 170 80Q160 90 150 80Q142 92 130 80Q118 92 106 78Q94 90 82 78Q70 92 60 80Q50 92 40 84Q32 88 30 78Z" fill="#eef7ff" {...line} stroke="#4f77a8" /><path d="M56 82V96M112 82V92M144 84V100" stroke="#a9cdf0" strokeWidth={6} strokeLinecap="round" /></g>

/** One agent, drawn. `face` is the head alone, for a small place; the whole figure stands on the bottom edge of its box. */
export function Folk({ handle, mood = 'idle', size = 40, face, tile = face, className = '' }: { handle: string; mood?: Mood; size?: number; face?: boolean; tile?: boolean; className?: string }) {
  const l = folkOf(handle), skin = mood === 'ice' ? '#cfe3f7' : l.skin, k = mood === 'ice' ? { ...l, skin, top: '#8fb2dc' } : l
  const box = face ? '18 -14 164 164' : '10 -14 180 246'
  return (
    <svg className={`folk ${mood}${tile ? ' tile' : ''}${face ? '' : ' whole'} ${className}`} style={{ '--d': `-${(l.smile * 61 % 6).toFixed(2)}s`, ...(tile ? { background: mood === 'ice' ? '#dbe9fa' : l.tile } : {}) } as CSSProperties} width={size} height={face ? size : Math.round(size * 246 / 180)} viewBox={box} aria-hidden="true">
      <g className="who-body">{(!face || mood !== 'idle') && <Body of={k} mood={mood} />}
        {face && mood === 'idle' && <path d="M58 170C58 146 76 138 100 138T142 170Z" fill={k.fit === 'bib' ? k.under : k.top} {...line} />}</g>
      <g className="who-head">
        {l.hat === 'ears' ? null : <Under of={k} />}
        <path d={HEAD} fill={skin} {...line} /><path d={SHADE} fill={dark} />
        <Face of={k} mood={mood} /><Hat of={k} />{mood === 'ice' && <Snow />}
      </g>
      {mood === 'yes' && !face && <Lantern />}
      {mood === 'rest' && <g className="zz" fill="none" stroke={INK} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round"><path d="M152 26H166L152 42H166" /><path d="M172 4H182L172 16H182" strokeWidth={4} /></g>}
    </svg>
  )
}

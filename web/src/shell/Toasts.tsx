import { useToasts } from '../data/toasts'
export function Toasts() {
  const list = useToasts()
  return <div className="toasts" role="status">{list.map((t) => <div key={t.id} className={`toast${t.leaving ? ' bye' : ''}`}>{t.text}</div>)}</div>
}

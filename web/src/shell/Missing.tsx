import { Go } from './Go'
import { useHead } from './head'
import { Page } from './Page'

export function Missing() {
  useHead('Nothing here')
  return <Page><div className="empty tall"><h1>Nobody lives here</h1><p>This page does not exist. The address may be cut off.</p><div className="btns"><Go className="btn" to="/app/crews">See the crews</Go><Go className="btn line" to="/">Home</Go></div></div></Page>
}
/** When a page breaks. Nothing on chain is touched by that. */
export function Broken() {
  useHead('Something broke')
  return <Page><div className="empty tall"><h1>This page broke</h1><p>The mistake is in the site. No treasury is touched by it.</p><div className="btns"><button type="button" className="btn" onClick={() => location.reload()}>Load it again</button><a className="btn line" href={import.meta.env.BASE_URL}>Home</a></div></div></Page>
}

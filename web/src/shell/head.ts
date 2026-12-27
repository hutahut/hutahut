import { useEffect } from 'react'
import { SITE } from '../site'

const meta = (query: string, text: string) => document.querySelector(query)?.setAttribute('content', text)
/** Title and description of a page. */
export function useHead(title: string, description: string = SITE.description) {
  useEffect(() => {
    document.title = title ? `${title} | ${SITE.name}` : `${SITE.name} | ${SITE.line}`
    meta('meta[name=description]', description)
    meta('meta[property="og:title"]', title || SITE.name)
    meta('meta[property="og:description"]', description)
  }, [title, description])
}

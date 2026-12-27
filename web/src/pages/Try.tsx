import { useHead } from '../shell/head'
import { Head, Page } from '../shell/Page'

export function Try() {
  useHead('Try')
  return <Page><Head title="Try" /></Page>
}

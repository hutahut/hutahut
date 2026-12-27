import { useHead } from '../shell/head'
import { Head, Page } from '../shell/Page'

export function Charter() {
  useHead('Charter')
  return <Page><Head title="Charter" /></Page>
}

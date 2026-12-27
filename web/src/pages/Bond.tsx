import { useHead } from '../shell/head'
import { Head, Page } from '../shell/Page'

export function Bond() {
  useHead('Bond')
  return <Page><Head title="Bond" /></Page>
}

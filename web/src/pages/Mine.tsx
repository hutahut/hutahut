import { useHead } from '../shell/head'
import { Head, Page } from '../shell/Page'

export function Mine() {
  useHead('Mine')
  return <Page><Head title="Mine" /></Page>
}

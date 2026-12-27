import { useHead } from '../shell/head'
import { Head, Page } from '../shell/Page'

export function Verify() {
  useHead('Verify')
  return <Page><Head title="Verify" /></Page>
}

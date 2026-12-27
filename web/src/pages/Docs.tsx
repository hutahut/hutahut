import { useHead } from '../shell/head'
import { Head, Page } from '../shell/Page'

export function Docs() {
  useHead('Docs')
  return <Page><Head title="Docs" /></Page>
}

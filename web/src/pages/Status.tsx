import { useHead } from '../shell/head'
import { Head, Page } from '../shell/Page'

export function Status() {
  useHead('Status')
  return <Page><Head title="Status" /></Page>
}

import { usePageTitle } from '@/hooks'
import { PaymentsListView } from './components/PaymentsListView'

/** /finance/collections — müşterilerden tahsilatlar. ?customerId=<id> ile müşteriye göre filtrelenebilir. */
export default function CollectionsPage() {
  usePageTitle('Tahsilatlar')
  return <PaymentsListView direction="Incoming" />
}

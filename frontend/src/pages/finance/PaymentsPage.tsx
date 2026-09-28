import { usePageTitle } from '@/hooks'
import { PaymentsListView } from './components/PaymentsListView'

/** /finance/payments — tedarikçilere yapılan ödemeler. ?supplierId=<id> ile tedarikçiye göre filtrelenebilir. */
export default function PaymentsPage() {
  usePageTitle('Tedarikçi ödemeleri')
  return <PaymentsListView direction="Outgoing" />
}

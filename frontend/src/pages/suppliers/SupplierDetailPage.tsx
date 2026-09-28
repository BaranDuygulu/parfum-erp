import { PageHeader } from '@/components/data/layout-blocks'
import { EmptyState } from '@/components/data/states'

// GEÇİCİ: bu sayfa geliştirme aşamasında.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export default function SupplierDetailPage(_props: Record<string, unknown>) {
  return (
    <div>
      <PageHeader title="SupplierDetailPage" />
      <EmptyState title="Bu sayfa hazırlanıyor." />
    </div>
  )
}

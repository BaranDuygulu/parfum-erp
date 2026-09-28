import { ArrowRight, Barcode, Factory, FlaskConical, Loader2, Plus, Printer, Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { LabelBadge, StatusBadge } from '@/components/data/badges'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { formatCases, formatMoney, formatNumber, formatPercent } from '@/lib/format'
import { stockStatusLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import type { VariantDetail } from '@/types'
import { Ean13Barcode } from './Ean13Barcode'
import { CoverValue, WarehouseDistribution } from './StockBits'
import { stockStatusOf } from './stock-helpers'
import { useBarcodeActions } from './useBarcodeActions'

interface VariantCardProps {
  variant: VariantDetail
  onManageBarcodes: () => void
  onPrintLabel: (code: string) => void
}

function Metric({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-sm font-medium tabular">{children}</div>
    </div>
  )
}

/** Varyant kartı: fiyat, maliyet/marj (yetkiye göre), stok ve depo dağılımı, satış hızı, reçete ve barkod. */
export function VariantCard({ variant: v, onManageBarcodes, onPrintLabel }: VariantCardProps) {
  const { can } = useAuth()
  const { generate } = useBarcodeActions()
  const showCost = can(P.CostsView)
  const status = stockStatusOf(v.stock, v.minStock)
  const extraCount = v.barcodes.length

  return (
    <article className={cn('flex flex-col rounded-xl border bg-card shadow-soft', !v.isActive && 'bg-surface/50')}>
      <header className="flex items-start justify-between gap-3 border-b px-5 py-4">
        <div className="min-w-0">
          <h3 className="text-lg leading-tight font-semibold tracking-tight">{v.name}</h3>
          <div className="mt-0.5 font-mono text-xs text-muted-foreground">{v.sku}</div>
        </div>
        <div className="flex flex-wrap justify-end gap-1.5">
          {!v.isActive && <StatusBadge tone="muted">Pasif</StatusBadge>}
          {v.isSample && <StatusBadge tone="info" dot={false}>Numune</StatusBadge>}
          <LabelBadge value={status} map={stockStatusLabels} />
        </div>
      </header>

      <div className="flex-1 space-y-5 px-5 py-4">
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Metric label="Perakende (KDV dahil)">
            <span className="text-base">{formatMoney(v.retailPrice)}</span>
          </Metric>
          <Metric label={`Toptan taban · min ${formatNumber(v.minWholesaleQuantity)} adet`}>
            <span className="text-base">{formatMoney(v.wholesalePrice)}</span>
          </Metric>
          <Metric label="KDV">%{formatNumber(v.vatRate)}</Metric>
          <Metric label="Hacim">{formatNumber(v.volumeMl, 1)} ml</Metric>
          {showCost && (
            <>
              <Metric label="Birim maliyet">{formatMoney(v.unitCost)}</Metric>
              <Metric label="Brüt marj">
                <span className={cn(v.marginPercent !== null && v.marginPercent < 0 && 'text-danger', v.marginPercent !== null && v.marginPercent >= 50 && 'text-success')}>
                  {formatPercent(v.marginPercent)}
                </span>
              </Metric>
              {v.recipeUnitCost !== null && (
                <Metric label="Reçete maliyeti (güncel malzeme fiyatlarıyla)" className="col-span-2">
                  {formatMoney(v.recipeUnitCost)}
                </Metric>
              )}
            </>
          )}
        </div>

        <div className="rounded-lg bg-surface/60 p-3">
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="text-xs text-muted-foreground">Toplam stok</div>
              <div className={cn('text-xl font-semibold tabular', status === 'out' && 'text-danger', status === 'low' && 'text-warning')}>
                {formatNumber(v.stock)} <span className="text-sm font-normal text-muted-foreground">adet</span>
              </div>
            </div>
            <div className="text-right text-xs text-muted-foreground">
              <div>Kritik seviye {formatNumber(v.minStock)} adet</div>
              <div>Koli içi {formatNumber(v.caseSize)} adet</div>
            </div>
          </div>
          {v.caseSize > 1 && v.stock > 0 && <div className="mt-1 text-xs text-muted-foreground">{formatCases(v.stock, v.caseSize)}</div>}
          <WarehouseDistribution rows={v.stockByWarehouse} unit="adet" className="mt-3" />
        </div>

        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Metric label="Son 30 gün satış">{formatNumber(v.soldLast30Days)} adet</Metric>
          <Metric label="Günlük ortalama">{v.averageDailySales !== null ? `≈ ${formatNumber(v.averageDailySales, 1)} adet` : '—'}</Metric>
          <Metric label="Tahmini yeterlilik" className="col-span-2">
            {v.daysOfCover !== null ? <CoverValue days={v.daysOfCover} /> : <span className="font-normal text-muted-foreground">Satış geçmişi yok — hesaplanamadı</span>}
          </Metric>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">Barkod</span>
            <button type="button" onClick={onManageBarcodes} className="inline-flex items-center gap-1 text-xs font-medium hover:underline">
              <Barcode className="size-3.5" />
              {extraCount > 0 ? `Barkodlar (+${extraCount} ek)` : 'Barkodlar'}
            </button>
          </div>
          {v.barcode ? (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onManageBarcodes}
                className="w-full max-w-[200px] rounded-md ring-1 ring-border transition-shadow hover:shadow-lift"
                aria-label={`${v.barcode} barkodunu yönet`}
              >
                <Ean13Barcode code={v.barcode} />
              </button>
              <Button type="button" variant="outline" size="icon-sm" onClick={() => onPrintLabel(v.barcode!)} aria-label="Etiket yazdır" title="Etiket yazdır">
                <Printer />
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2.5">
              <span className="text-sm text-muted-foreground">Barkod tanımlı değil</span>
              {can(P.ProductsManage) && (
                <Button type="button" variant="outline" size="sm" onClick={() => generate.mutate(v.id)} disabled={generate.isPending}>
                  {generate.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />}
                  EAN-13 üret
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t px-5 py-3">
        {v.recipeId !== null ? (
          can(P.RecipesView, P.ProductionView) ? (
            <Button variant="ghost" size="sm" asChild>
              <Link to={`/production/recipes/${v.recipeId}`}>
                <FlaskConical /> Reçete{v.activeRecipeVersionNo !== null ? ` v${v.activeRecipeVersionNo}` : ''}
              </Link>
            </Button>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2 text-xs text-muted-foreground">
              <FlaskConical className="size-3.5" /> Reçete tanımlı
            </span>
          )
        ) : can(P.RecipesManage) ? (
          <Button variant="ghost" size="sm" asChild>
            <Link to={`/production/recipes/new?variantId=${v.id}`}>
              <Plus /> Reçete oluştur
            </Link>
          </Button>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-2 text-xs text-muted-foreground">
            <FlaskConical className="size-3.5" /> Reçete yok
          </span>
        )}
        {can(P.ProductionManage) && v.isActive && (
          <Button variant="ghost" size="sm" asChild>
            <Link to={`/production/orders?new=1&variantId=${v.id}`}>
              <Factory /> Üret
            </Link>
          </Button>
        )}
        {can(P.StockView) && (
          <Button variant="ghost" size="sm" className="ml-auto" asChild>
            <Link to={`/stock/movements?productVariantId=${v.id}`}>
              Hareketler <ArrowRight />
            </Link>
          </Button>
        )}
      </footer>
    </article>
  )
}

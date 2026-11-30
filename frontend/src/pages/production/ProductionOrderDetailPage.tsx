import { useMutation, useQuery } from '@tanstack/react-query'
import { addDays, parseISO } from 'date-fns'
import { Ban, CheckCheck, Factory, Layers, Loader2, Play, Printer } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { toast } from 'sonner'
import { LabelBadge, StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { DetailList, MiniStat, PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/data/states'
import { useConfirm } from '@/components/forms/confirm'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { usePageTitle } from '@/hooks'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatDateTime, formatMoney, formatNumber, formatQuantity, formatSignedPercent } from '@/lib/format'
import { materialTypeLabels, productionStatusLabels, unitLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { keys, productionApi, settingsApi } from '@/services'
import type { ProductionOrderDetail, RequirementLine } from '@/types'
import { CompleteProductionDialog } from './components/CompleteProductionDialog'
import { ExpiryText, PrintArea, ShortageAlert, SummaryRow } from './components/shared'
import { isOpenStatus, printArea, useProductionSettings, useVariant } from './lib'

export default function ProductionOrderDetailPage() {
  const { id } = useParams()
  const orderId = Number(id)
  const valid = Number.isInteger(orderId) && orderId > 0
  const query = useQuery({
    queryKey: [keys.production, 'order', orderId],
    queryFn: () => productionApi.order(orderId),
    enabled: valid,
  })
  usePageTitle(query.data?.orderNo ?? 'Üretim emri')

  if (!valid || (query.error instanceof ApiError && query.error.status === 404)) {
    return (
      <div>
        <PageHeader title="Üretim emri" back={{ to: '/production/orders', label: 'Üretim emirleri' }} />
        <EmptyState icon={Factory} title="Üretim emri bulunamadı." description="Kayıt silinmiş ya da bağlantı hatalı olabilir." />
      </div>
    )
  }
  if (query.isError && !query.data) {
    return (
      <div>
        <PageHeader title="Üretim emri" back={{ to: '/production/orders', label: 'Üretim emirleri' }} />
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    )
  }
  if (!query.data) return <PageSkeleton />
  return <OrderView order={query.data} onRefresh={() => void query.refetch()} />
}

function OrderView({ order, onRefresh }: { order: ProductionOrderDetail; onRefresh: () => void }) {
  const { can } = useAuth()
  const confirm = useConfirm()
  const settings = useProductionSettings()
  const variant = useVariant(order.productVariantId)
  const [completeOpen, setCompleteOpen] = useState(false)
  const showCost = can(P.CostsView)
  const canManage = can(P.ProductionManage)
  const open = isOpenStatus(order.status)
  const completed = order.status === 'Completed'

  const start = useMutation({
    mutationFn: () => productionApi.start(order.id),
    onSuccess: async (o) => {
      toast.success(`${o.orderNo} üretime alındı.`)
      await invalidateBusinessData()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const cancel = useMutation({
    mutationFn: (reason: string | undefined) => productionApi.cancel(order.id, reason),
    onSuccess: async (o) => {
      toast.success(`${o.orderNo} iptal edildi.`, { description: 'Stok hareketi yapılmadı.' })
      await invalidateBusinessData()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const askCancel = async () => {
    const reason = { value: '' }
    const ok = await confirm({
      title: `${order.orderNo} iptal edilsin mi?`,
      description: (
        <>
          <span className="block">Emir iptal edilir; malzeme düşülmez ve ürün stoğa girmez. Bu işlem geri alınamaz.</span>
          <Textarea
            className="mt-3 text-foreground"
            placeholder="İptal nedeni (isteğe bağlı, emrin notlarına eklenir)"
            maxLength={500}
            rows={2}
            onChange={(e) => {
              reason.value = e.target.value
            }}
          />
        </>
      ),
      confirmText: 'Emri iptal et',
      cancelText: 'Vazgeç',
      destructive: true,
    })
    if (ok) cancel.mutate(reason.value.trim() || undefined)
  }

  const shortages = order.items
    .filter((i) => !i.isSufficient)
    .map((i) => ({ key: i.materialId, materialId: i.materialId, name: i.materialName, missing: i.shortage, unitLabel: unitLabels[i.unit], required: i.required, available: i.available }))
  const busy = start.isPending || cancel.isPending
  const readyDate = completed && order.completedAt && order.macerationDays ? addDays(parseISO(order.completedAt), order.macerationDays) : null
  const costDiff =
    order.actualUnitCost !== null && order.estimatedUnitCost ? ((order.actualUnitCost - order.estimatedUnitCost) / order.estimatedUnitCost) * 100 : null

  return (
    <div className="space-y-4">
      <PageHeader
        title={order.orderNo}
        back={open ? { to: '/production/orders', label: 'Üretim emirleri' } : { to: '/production/history', label: 'Üretim geçmişi' }}
        badge={
          <>
            <LabelBadge value={order.status} map={productionStatusLabels} />
            {open && !order.canProduceNow && <StatusBadge tone="danger">Malzeme eksik</StatusBadge>}
          </>
        }
        description={
          <>
            {variant.data ? (
              <Link to={`/products/${variant.data.productId}`} className="font-medium text-foreground hover:underline">{order.productName}</Link>
            ) : (
              <span className="font-medium text-foreground">{order.productName}</span>
            )}
            <span> · {order.sku} · {formatNumber(order.plannedQuantity)} adet</span>
          </>
        }
        actions={
          <>
            <Button variant="outline" onClick={printArea}>
              <Printer /> Yazdır
            </Button>
            {canManage && order.status === 'Planned' && (
              <Button variant="outline" disabled={busy} onClick={() => start.mutate()}>
                {start.isPending ? <Loader2 className="animate-spin" /> : <Play />} Başlat
              </Button>
            )}
            {canManage && open && (
              <Button variant="destructive" disabled={busy} onClick={() => void askCancel()}>
                {cancel.isPending ? <Loader2 className="animate-spin" /> : <Ban />} İptal et
              </Button>
            )}
            {canManage && open && (
              <Button
                disabled={busy}
                onClick={() => {
                  onRefresh()
                  setCompleteOpen(true)
                }}
              >
                <CheckCheck /> Tamamla
              </Button>
            )}
            {order.batch && (
              <Button variant="outline" asChild>
                <Link to={`/production/batches/${order.batch.id}`}>
                  <Layers /> {order.batch.batchNo}
                </Link>
              </Button>
            )}
          </>
        }
      />

      {open && !order.canProduceNow && (
        <ShortageAlert
          items={shortages}
          hint="Emir planlı olarak bekleyebilir; eksik malzemeler depoya girdiğinde üretimi tamamlayabilirsiniz."
        />
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MiniStat label="Planlanan" value={`${formatNumber(order.plannedQuantity)} adet`} />
        <MiniStat
          label={order.wasteQuantity ? `Üretilen · fire ${formatNumber(order.wasteQuantity)}` : 'Üretilen'}
          value={order.producedQuantity !== null ? `${formatNumber(order.producedQuantity)} adet` : '—'}
          tone={completed ? 'success' : 'default'}
        />
        {showCost ? (
          <>
            <MiniStat label="Tahmini birim maliyet" value={formatMoney(order.estimatedUnitCost)} />
            <MiniStat label="Gerçek birim maliyet" value={formatMoney(order.actualUnitCost)} tone={order.actualUnitCost !== null ? 'gold' : 'default'} />
          </>
        ) : (
          <>
            <MiniStat label="Planlanan tarih" value={formatDate(order.plannedDate)} />
            <MiniStat label="Maserasyon" value={order.macerationDays ? `${order.macerationDays} gün` : '—'} />
          </>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <SectionCard
            title={open ? 'Malzeme ihtiyacı' : completed ? 'Malzeme tüketimi' : 'Malzemeler'}
            description={
              open
                ? `Mevcut miktarlar ${order.sourceWarehouseName} deposundaki kullanılabilir (süresi geçmemiş) stoktur.`
                : completed
                  ? 'Planlanan ve gerçekte tüketilen miktarlar; maliyet, tüketilen lotların gerçek maliyetidir.'
                  : 'Emir iptal edildiği için malzeme düşülmedi.'
            }
            flush
          >
            <RequirementsTable order={order} showCost={showCost} />
          </SectionCard>
        </div>

        <div className="min-w-0 space-y-4">
          {order.batch && (
            <SectionCard title="Oluşan parti" actions={<Layers className="size-4 text-gold" />}>
              <Link to={`/production/batches/${order.batch.id}`} className="font-mono text-xl font-semibold tracking-wide text-gold tabular hover:underline">
                {order.batch.batchNo}
              </Link>
              <div className="mt-3 space-y-2">
                <SummaryRow label="Adet" value={`${formatNumber(order.batch.quantity)} adet`} />
                {order.batch.wasteQuantity > 0 && <SummaryRow label="Fire" value={`${formatNumber(order.batch.wasteQuantity)} adet`} />}
                <SummaryRow label="Üretim tarihi" value={formatDate(order.batch.productionDate)} />
                <SummaryRow label="Son kullanma" value={<ExpiryText date={order.batch.expiryDate} warningDays={settings.expiryWarningDays} />} />
                {showCost && <SummaryRow label="Birim maliyet" value={formatMoney(order.batch.unitCost)} strong />}
              </div>
              <Button variant="outline" size="sm" asChild className="mt-4 w-full">
                <Link to={`/production/batches/${order.batch.id}`}>İzlenebilirlik ve satışlar</Link>
              </Button>
            </SectionCard>
          )}

          {showCost && (
            <SectionCard title="Maliyet özeti" description="Tahmini: emir açılırken malzemelerin ortalama maliyeti. Gerçek: tüketilen lotların maliyeti.">
              <div className="space-y-2">
                <SummaryRow label="Tahmini birim" value={formatMoney(order.estimatedUnitCost)} />
                <SummaryRow label="Tahmini toplam" value={formatMoney(order.estimatedTotalCost)} />
                {completed && (
                  <>
                    <div className="my-2 border-t" />
                    <SummaryRow label="Gerçek birim" value={formatMoney(order.actualUnitCost)} strong />
                    <SummaryRow label="Gerçek toplam" value={formatMoney(order.actualTotalCost)} />
                    {costDiff !== null && (
                      <SummaryRow
                        label="Sapma"
                        value={
                          <span className={cn('font-medium', Math.abs(costDiff) < 0.05 ? 'text-muted-foreground' : costDiff > 0 ? 'text-danger' : 'text-success')}>
                            {formatSignedPercent(costDiff, 1)}
                          </span>
                        }
                      />
                    )}
                    {order.wasteQuantity ? (
                      <p className="pt-1 text-xs text-muted-foreground">Fire, birim maliyeti artırır: toplam maliyet sağlam adede bölünür.</p>
                    ) : null}
                  </>
                )}
              </div>
            </SectionCard>
          )}

          <SectionCard title="Emir bilgileri">
            <DetailList
              columns={1}
              items={[
                {
                  label: 'Reçete',
                  value: (
                    <Link to={`/production/recipes/${order.recipeId}`} className="hover:underline">
                      Versiyon {order.recipeVersionNo}
                    </Link>
                  ),
                },
                {
                  label: 'Maserasyon (dinlendirme)',
                  value: order.macerationDays ? (
                    <span>
                      {order.macerationDays} gün
                      {readyDate && <span className="block text-xs font-normal text-muted-foreground">Tahmini satışa hazır: {formatDate(readyDate)}</span>}
                    </span>
                  ) : (
                    '—'
                  ),
                },
                { label: 'Kaynak depo (malzeme)', value: order.sourceWarehouseName },
                { label: 'Hedef depo (ürün)', value: order.targetWarehouseName },
                { label: 'Planlanan tarih', value: formatDate(order.plannedDate) },
                { label: 'Oluşturuldu', value: <Stamp at={order.createdAt} by={order.createdBy} /> },
                { label: 'Başladı', value: <Stamp at={order.startedAt} />, hidden: !order.startedAt },
                { label: 'Tamamlandı', value: <Stamp at={order.completedAt} by={order.completedBy} />, hidden: !order.completedAt },
                { label: 'İptal edildi', value: <Stamp at={order.cancelledAt} />, hidden: !order.cancelledAt },
                { label: 'Notlar', value: <span className="font-normal whitespace-pre-line">{order.notes}</span>, hidden: !order.notes },
              ]}
            />
          </SectionCard>
        </div>
      </div>

      {/* Tamamlanınca emir kapanır; başarı ekranı (parti no) kullanıcı kapatana dek açık kalır. */}
      {canManage && (open || completeOpen) && <CompleteProductionDialog order={order} open={completeOpen} onOpenChange={setCompleteOpen} />}

      <PrintArea>
        <ProductionOrderPrint order={order} />
      </PrintArea>
    </div>
  )
}

function Stamp({ at, by }: { at: string | null; by?: string | null }) {
  return (
    <span>
      {formatDateTime(at)}
      {by && <span className="block text-xs font-normal text-muted-foreground">{by}</span>}
    </span>
  )
}

function RequirementsTable({ order, showCost }: { order: ProductionOrderDetail; showCost: boolean }) {
  const open = isOpenStatus(order.status)
  const completed = order.status === 'Completed'
  const q = (line: RequirementLine, value: number | null) => formatQuantity(value, unitLabels[line.unit])

  const columns: DataColumn<RequirementLine>[] = [
    {
      key: 'material',
      header: 'Malzeme',
      mobile: 'title',
      cell: (l) => (
        <div className="min-w-0">
          <Link to={`/materials/${l.materialId}`} className={cn('font-medium hover:underline', !l.isSufficient && 'text-danger')}>
            {l.materialName}
          </Link>
          <div className="text-xs text-muted-foreground">
            {l.materialCode} · {materialTypeLabels[l.materialType]}
          </div>
        </div>
      ),
    },
    { key: 'perUnit', header: 'Birim başı', align: 'right', hideBelow: 'md', mobile: 'hidden', cell: (l) => <span className="whitespace-nowrap">{q(l, l.perUnit)}</span> },
    {
      key: 'required',
      header: completed ? 'Planlanan' : 'Gereken',
      align: 'right',
      mobile: 'value',
      cell: (l) => <span className="font-medium whitespace-nowrap">{q(l, l.required)}</span>,
    },
    ...(open
      ? [
          {
            key: 'available',
            header: 'Mevcut',
            align: 'right' as const,
            cell: (l: RequirementLine) => <span className="whitespace-nowrap">{q(l, l.available)}</span>,
          },
          {
            key: 'shortage',
            header: 'Eksik',
            align: 'right' as const,
            cell: (l: RequirementLine) =>
              l.shortage > 0 ? <span className="font-medium whitespace-nowrap text-danger">{q(l, l.shortage)}</span> : <span className="text-success">Yeterli</span>,
          },
        ]
      : []),
    ...(completed
      ? [
          {
            key: 'consumed',
            header: 'Tüketilen',
            align: 'right' as const,
            cell: (l: RequirementLine) => <span className="whitespace-nowrap">{q(l, l.consumed)}</span>,
          },
          {
            key: 'diff',
            header: 'Fark',
            align: 'right' as const,
            hideBelow: 'lg' as const,
            cell: (l: RequirementLine) => {
              const diff = (l.consumed ?? 0) - l.required
              if (Math.abs(diff) < 0.0005) return <span className="text-muted-foreground">—</span>
              return <span className={cn('whitespace-nowrap', diff > 0 ? 'text-danger' : 'text-success')}>{diff > 0 ? '+' : '−'}{q(l, Math.abs(diff))}</span>
            },
          },
        ]
      : []),
    ...(showCost
      ? [
          {
            key: 'unitCost',
            header: 'Birim maliyet',
            align: 'right' as const,
            hideBelow: 'xl' as const,
            mobile: 'hidden' as const,
            cell: (l: RequirementLine) => (
              <span className="whitespace-nowrap text-muted-foreground">
                {formatMoney(l.unitCost)}
                {l.unitCost !== null && <span className="text-xs"> / {unitLabels[l.unit]}</span>}
              </span>
            ),
          },
          {
            key: 'cost',
            header: completed ? 'Gerçek maliyet' : 'Tahmini maliyet',
            label: 'Maliyet',
            align: 'right' as const,
            hideBelow: 'lg' as const,
            cell: (l: RequirementLine) => <span className="whitespace-nowrap">{formatMoney(l.totalCost)}</span>,
          },
        ]
      : []),
  ]

  return (
    <DataTable
      className="rounded-none border-0 shadow-none"
      columns={columns}
      data={order.items}
      getRowId={(l) => l.materialId}
      rowClassName={(l) => (!l.isSufficient ? 'bg-danger-soft/40 hover:bg-danger-soft/60' : undefined)}
      empty={{ title: 'Bu emirde malzeme yok.' }}
    />
  )
}

/** Yazdırma dostu üretim emri (A4). Üretim sahası için: maliyet içermez; tartım/kontrol ve imza alanları vardır. */
function ProductionOrderPrint({ order }: { order: ProductionOrderDetail }) {
  const { data: company } = useQuery({ queryKey: [keys.publicSettings], queryFn: settingsApi.public, staleTime: 5 * 60_000 })
  const completed = order.status === 'Completed'
  const info: [string, string][] = [
    ['Ürün', order.productName],
    ['SKU', order.sku],
    ['Planlanan adet', `${formatNumber(order.plannedQuantity)} adet`],
    ['Planlanan tarih', formatDate(order.plannedDate)],
    ['Reçete versiyonu', `v${order.recipeVersionNo}`],
    ['Maserasyon', order.macerationDays ? `${order.macerationDays} gün` : '—'],
    ['Kaynak depo', order.sourceWarehouseName],
    ['Hedef depo', order.targetWarehouseName],
    ['Oluşturan', `${order.createdBy ?? '—'} · ${formatDateTime(order.createdAt)}`],
  ]
  if (completed && order.batch) {
    info.push(['Parti no', order.batch.batchNo], ['Üretilen', `${formatNumber(order.batch.quantity)} adet`], ['SKT', formatDate(order.batch.expiryDate)])
  }

  return (
    <div className="mx-auto max-w-[190mm] font-sans text-[11pt] leading-snug">
      <div className="flex items-start justify-between gap-6 border-b-2 border-black pb-3">
        <div>
          <div className="text-[9pt] tracking-widest uppercase">{company?.companyLegalName || company?.companyName || 'Altaylı Parfüme'}</div>
          <div className="mt-1 text-[18pt] font-bold">ÜRETİM EMRİ</div>
        </div>
        <div className="text-right">
          <div className="font-mono text-[16pt] font-bold">{order.orderNo}</div>
          <div className="text-[9pt]">Durum: {productionStatusLabels[order.status][0]}</div>
          <div className="text-[9pt]">Yazdırma: {formatDateTime(new Date())}</div>
        </div>
      </div>

      <table className="mt-4 w-full border-collapse text-[10pt]">
        <tbody>
          {Array.from({ length: Math.ceil(info.length / 2) }).map((_, row) => (
            <tr key={row}>
              {info.slice(row * 2, row * 2 + 2).map(([label, value]) => (
                <td key={label} className="w-1/2 border border-black/40 px-2 py-1.5 align-top">
                  <div className="text-[8pt] text-black/60 uppercase">{label}</div>
                  <div className="font-semibold">{value}</div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-5 mb-1.5 text-[11pt] font-bold">Malzeme listesi</div>
      <table className="w-full border-collapse text-[10pt]">
        <thead>
          <tr className="bg-black/5">
            <th className="border border-black/40 px-2 py-1 text-left">#</th>
            <th className="border border-black/40 px-2 py-1 text-left">Malzeme</th>
            <th className="border border-black/40 px-2 py-1 text-right">Birim başı</th>
            <th className="border border-black/40 px-2 py-1 text-right">{completed ? 'Planlanan' : 'Gereken'}</th>
            {completed && <th className="border border-black/40 px-2 py-1 text-right">Tüketilen</th>}
            <th className="border border-black/40 px-2 py-1 text-left">Lot / tartım</th>
            <th className="w-12 border border-black/40 px-2 py-1 text-center">Kontrol</th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((l, i) => (
            <tr key={l.materialId}>
              <td className="border border-black/40 px-2 py-1.5">{i + 1}</td>
              <td className="border border-black/40 px-2 py-1.5">
                <div className="font-semibold">{l.materialName}</div>
                <div className="text-[8pt] text-black/60">{l.materialCode}</div>
              </td>
              <td className="border border-black/40 px-2 py-1.5 text-right whitespace-nowrap">{formatQuantity(l.perUnit, unitLabels[l.unit])}</td>
              <td className="border border-black/40 px-2 py-1.5 text-right font-semibold whitespace-nowrap">{formatQuantity(l.required, unitLabels[l.unit])}</td>
              {completed && <td className="border border-black/40 px-2 py-1.5 text-right whitespace-nowrap">{formatQuantity(l.consumed, unitLabels[l.unit])}</td>}
              <td className="min-w-[35mm] border border-black/40 px-2 py-1.5" />
              <td className="border border-black/40 px-2 py-1.5 text-center">☐</td>
            </tr>
          ))}
        </tbody>
      </table>

      {order.notes && (
        <div className="mt-4 border border-black/40 px-2 py-1.5 text-[10pt]">
          <div className="text-[8pt] text-black/60 uppercase">Notlar</div>
          <div className="whitespace-pre-line">{order.notes}</div>
        </div>
      )}

      <div className="mt-10 grid grid-cols-3 gap-6 text-[9pt]">
        {['Hazırlayan', 'Üretimi yapan', 'Kalite kontrol'].map((role) => (
          <div key={role}>
            <div className="h-12 border-b border-black" />
            <div className="mt-1">{role}</div>
            <div className="text-black/60">Ad soyad / tarih / imza</div>
          </div>
        ))}
      </div>
    </div>
  )
}

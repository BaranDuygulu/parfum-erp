import { useMutation } from '@tanstack/react-query'
import { ArrowRight, Factory, History, Layers, MapPin, MoreHorizontal, Pencil, Plus, Store, Trash2, Warehouse as WarehouseIcon } from 'lucide-react'
import { useState, type ComponentType, type MouseEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/data/badges'
import { PageHeader } from '@/components/data/layout-blocks'
import { CardsSkeleton, EmptyState, ErrorState } from '@/components/data/states'
import { useConfirm } from '@/components/forms/confirm'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatMoney, formatNumber } from '@/lib/format'
import { warehouseTypeLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { warehousesApi } from '@/services'
import type { Warehouse, WarehouseType } from '@/types'
import { WarehouseDialog } from './components/WarehouseDialog'
import { useWarehouses } from './stock-utils'

const typeIcons: Record<WarehouseType, ComponentType<{ className?: string }>> = { Main: WarehouseIcon, Store, Production: Factory }
const stop = (e: MouseEvent) => e.stopPropagation()

export default function WarehousesPage() {
  usePageTitle('Depolar')
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const canManage = can(P.StockManage, P.SettingsManage)
  const confirm = useConfirm()
  const warehouses = useWarehouses()
  const [editing, setEditing] = useState<{ open: boolean; warehouse: Warehouse | null }>({ open: false, warehouse: null })

  const remove = useMutation({
    mutationFn: (w: Warehouse) => warehousesApi.delete(w.id),
    onSuccess: async (_, w) => {
      toast.success(`${w.name} deposu silindi.`)
      await invalidateBusinessData()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const askDelete = async (w: Warehouse) => {
    const ok = await confirm({
      title: `${w.name} silinsin mi?`,
      description:
        w.itemCount > 0
          ? `Bu depoda ${formatNumber(w.itemCount)} kalem stok görünüyor. İçinde stok bulunan depo silinemez; önce stoğu transfer belgesiyle başka depoya taşıyın.`
          : 'Depo listeden kaldırılır. Geçmiş hareket ve belgelerdeki kayıtları korunur.',
      confirmText: 'Depoyu sil',
      destructive: true,
    })
    if (ok) remove.mutate(w)
  }

  const list = warehouses.data ?? []
  const activeCount = list.filter((w) => w.isActive).length
  const totalValue = list.reduce((s, w) => s + (w.stockValue ?? 0), 0)

  return (
    <div className="space-y-4">
      <PageHeader
        title="Depolar"
        description={
          warehouses.data
            ? `${formatNumber(list.length)} depo · ${formatNumber(activeCount)} aktif${showCost ? ` · toplam stok değeri ${formatMoney(totalValue, { whole: true })}` : ''}`
            : 'Stoğun tutulduğu yerler: ana depo, mağazalar ve üretim alanı.'
        }
        actions={
          canManage && (
            <Button onClick={() => setEditing({ open: true, warehouse: null })}>
              <Plus /> Yeni depo
            </Button>
          )
        }
      />

      {warehouses.isLoading ? (
        <CardsSkeleton count={3} className="sm:grid-cols-2 xl:grid-cols-3" />
      ) : warehouses.isError ? (
        <div className="rounded-xl border bg-card shadow-soft">
          <ErrorState message={errorMessage(warehouses.error)} onRetry={() => void warehouses.refetch()} />
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-xl border bg-card shadow-soft">
          <EmptyState
            icon={WarehouseIcon}
            title="Henüz depo tanımlanmamış."
            description="Stok kaydı yapabilmek için en az bir depo gerekir. Ana deponuzu ekleyerek başlayın."
            action={
              canManage ? (
                <Button size="sm" onClick={() => setEditing({ open: true, warehouse: null })}>
                  <Plus /> Yeni depo
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((w) => (
            <WarehouseCard
              key={w.id}
              warehouse={w}
              showCost={showCost}
              canManage={canManage}
              deleting={remove.isPending && remove.variables?.id === w.id}
              onEdit={() => setEditing({ open: true, warehouse: w })}
              onDelete={() => void askDelete(w)}
            />
          ))}
        </div>
      )}

      {canManage && (
        <WarehouseDialog
          open={editing.open}
          warehouse={editing.warehouse}
          onOpenChange={(open) => setEditing((s) => ({ ...s, open }))}
        />
      )}
    </div>
  )
}

function WarehouseCard({ warehouse: w, showCost, canManage, deleting, onEdit, onDelete }: {
  warehouse: Warehouse; showCost: boolean; canManage: boolean; deleting: boolean; onEdit: () => void; onDelete: () => void
}) {
  const navigate = useNavigate()
  const Icon = typeIcons[w.type]
  const open = () => navigate(`/stock?warehouseId=${w.id}`)
  return (
    <div
      role="link"
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => {
        // Yalnızca kartın kendisi odaktayken; iç düğmelerden/menüden (portal) kabarcıklanan Enter yok sayılır.
        if (e.key === 'Enter' && e.target === e.currentTarget) open()
      }}
      className={cn(
        'group flex cursor-pointer flex-col rounded-xl border bg-card p-4 shadow-soft transition-shadow outline-none hover:shadow-lift focus-visible:ring-3 focus-visible:ring-ring/50',
        !w.isActive && 'bg-surface/60',
        deleting && 'pointer-events-none opacity-60',
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-lg border bg-surface text-muted-foreground',
            w.type === 'Main' && w.isActive && 'border-gold/30 bg-gold-soft text-gold',
          )}
        >
          <Icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate font-semibold">{w.name}</h3>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span className="rounded bg-muted px-1.5 py-0.5 font-medium tracking-wide text-foreground/80 tabular">{w.code}</span>
            <span>{warehouseTypeLabels[w.type]}</span>
          </div>
        </div>
        {canManage && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" onClick={stop} aria-label={`${w.name} işlemleri`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onClick={stop}>
              <DropdownMenuItem onSelect={onEdit}>
                <Pencil /> Düzenle
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                <Trash2 /> Sil
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <p className="mt-3 flex min-h-5 items-start gap-1.5 text-sm text-muted-foreground">
        <MapPin className="mt-0.5 size-3.5 shrink-0" />
        <span className="line-clamp-2">{w.address || 'Adres girilmemiş'}</span>
      </p>

      <dl className={cn('mt-4 grid gap-3 border-t pt-3', showCost ? 'grid-cols-2' : 'grid-cols-1')}>
        <div>
          <dt className="text-xs text-muted-foreground">Stoklu kalem</dt>
          <dd className="text-lg font-semibold tabular">{formatNumber(w.itemCount)}</dd>
        </div>
        {showCost && (
          <div>
            <dt className="text-xs text-muted-foreground">Stok değeri</dt>
            <dd className="text-lg font-semibold tabular">{formatMoney(w.stockValue, { whole: true })}</dd>
          </div>
        )}
      </dl>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        {w.isActive ? <StatusBadge tone="success">Aktif</StatusBadge> : <StatusBadge tone="muted">Pasif</StatusBadge>}
        <div className="flex items-center gap-1">
          <Button asChild variant="ghost" size="sm">
            <Link to={`/stock/movements?warehouseId=${w.id}`} onClick={stop}>
              <History /> Hareketler
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link to={`/stock/lots?warehouseId=${w.id}`} onClick={stop}>
              <Layers /> Lotlar
            </Link>
          </Button>
          <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
        </div>
      </div>
    </div>
  )
}

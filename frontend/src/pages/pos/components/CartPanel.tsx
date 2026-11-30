import { AlertTriangle, ChevronDown, Gift, Minus, PauseCircle, Percent, Plus, ShoppingCart, Trash2, User, X } from 'lucide-react'
import { useState } from 'react'
import { NumberInput } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAuth } from '@/lib/auth'
import { formatMoney, formatNumber } from '@/lib/format'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { unitPriceOf, type CartLine, type PosCart } from '../use-pos-cart'

interface Props {
  pos: PosCart
  onPickCustomer: () => void
  onPay: () => void
  onPark: () => void
  onClear: () => void
  stockProblems: Map<string, number>
  className?: string
}

/** Sepet: satırlar, satır/sepet indirimi, toplamlar ve ödeme düğmesi. */
export function CartPanel({ pos, onPickCustomer, onPay, onPark, onClear, stockProblems, className }: Props) {
  const { cart, dispatch, totals, itemCount } = pos
  const [expanded, setExpanded] = useState<string | null>(null)
  const empty = cart.lines.length === 0
  const blocked = stockProblems.size > 0 || !!totals.error

  return (
    <div className={cn('flex min-h-0 flex-col rounded-xl border bg-card shadow-soft', className)}>
      {/* Müşteri */}
      <div className="flex items-center gap-2 border-b p-3">
        <button
          type="button"
          onClick={onPickCustomer}
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted"
        >
          <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full', cart.customer ? 'bg-gold-soft text-gold' : 'bg-muted text-muted-foreground')}>
            <User className="size-4" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{cart.customer?.name ?? 'Müşteri seç'}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {cart.customer
                ? [cart.customer.phone, cart.customer.balance ? `Bakiye ${formatMoney(cart.customer.balance)}` : null].filter(Boolean).join(' · ') || 'Perakende müşteri'
                : 'İsteğe bağlı'}
            </span>
          </span>
          <kbd className="ml-auto hidden rounded border bg-muted px-1.5 text-[10px] text-muted-foreground sm:inline">F3</kbd>
        </button>
        {cart.customer && (
          <Button variant="ghost" size="icon-sm" aria-label="Müşteriyi kaldır" onClick={() => dispatch({ type: 'setCustomer', customer: null })}>
            <X />
          </Button>
        )}
      </div>

      {/* Satırlar */}
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
        {empty ? (
          <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
            <ShoppingCart className="size-8 opacity-40" />
            <p className="text-sm">Sepet boş</p>
            <p className="max-w-56 text-xs">Barkodu okutun ya da soldan ürüne dokunun. "3*barkod" yazarak 3 adet ekleyebilirsiniz.</p>
          </div>
        ) : (
          <ul className="divide-y">
            {cart.lines.map((line, index) => (
              <CartLineRow
                key={line.key}
                line={line}
                lineTotal={totals.lines[index]?.total ?? 0}
                shortage={stockProblems.get(line.key)}
                expanded={expanded === line.key}
                onToggle={() => setExpanded((k) => (k === line.key ? null : line.key))}
                pos={pos}
              />
            ))}
          </ul>
        )}
      </div>

      {/* Toplamlar */}
      <div className="space-y-3 border-t p-3">
        {!empty && <CartDiscount pos={pos} />}
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between text-muted-foreground">
            <dt>Ara toplam ({formatNumber(itemCount)} adet)</dt>
            <dd className="tabular">{formatMoney(totals.gross)}</dd>
          </div>
          {totals.discountTotal > 0 && (
            <div className="flex justify-between text-success">
              <dt>İndirim</dt>
              <dd className="tabular">−{formatMoney(totals.discountTotal)}</dd>
            </div>
          )}
          <div className="flex justify-between text-muted-foreground">
            <dt>KDV (dahil)</dt>
            <dd className="tabular">{formatMoney(totals.vat)}</dd>
          </div>
          <div className="flex items-baseline justify-between pt-1">
            <dt className="font-medium">Toplam</dt>
            <dd className="font-brand text-3xl font-semibold tracking-tight tabular">{formatMoney(totals.total)}</dd>
          </div>
        </dl>
        {totals.error && <p className="text-xs text-danger">{totals.error}</p>}
        {stockProblems.size > 0 && (
          <p className="flex items-start gap-1.5 text-xs text-danger">
            <AlertTriangle className="mt-px size-3.5 shrink-0" /> Bazı ürünlerde seçili depoda yeterli stok yok. Miktarı düzeltin ya da depoyu değiştirin.
          </p>
        )}
        <div className="flex gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="lg" className="px-3" onClick={onPark} disabled={empty} aria-label="Sepeti beklet">
                <PauseCircle />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Sepeti beklet (F8)</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="lg" className="px-3" onClick={onClear} disabled={empty} aria-label="Sepeti temizle">
                <Trash2 />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Sepeti temizle</TooltipContent>
          </Tooltip>
          <Button size="lg" className="flex-1 text-base" onClick={onPay} disabled={empty || blocked}>
            Ödeme al
            <kbd className="ml-1 rounded border border-background/30 px-1.5 text-[10px] font-medium opacity-80">F9</kbd>
          </Button>
        </div>
      </div>
    </div>
  )
}

function CartLineRow({ line, lineTotal, shortage, expanded, onToggle, pos }: {
  line: CartLine; lineTotal: number; shortage: number | undefined; expanded: boolean; onToggle: () => void; pos: PosCart
}) {
  const { can } = useAuth()
  const { dispatch } = pos
  const price = unitPriceOf(line)
  const discounted = line.isGift || line.discountPercent > 0 || line.overridePrice !== null

  return (
    <li className={cn('px-3 py-2.5', shortage !== undefined && 'bg-danger-soft/40')}>
      <div className="flex items-start gap-2">
        <button type="button" onClick={onToggle} className="min-w-0 flex-1 text-left" aria-expanded={expanded}>
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium">{line.variant.productName}</span>
            <ChevronDown className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180')} />
          </div>
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span>{line.variant.name}</span>
            <span className="tabular">{formatMoney(price)}</span>
            {line.priceSource !== 'Etiket fiyatı' && line.overridePrice === null && <span className="text-gold">{line.priceSource}</span>}
            {line.overridePrice !== null && <span className="text-warning">Elle fiyat · referans {formatMoney(line.listPrice)}</span>}
            {line.isGift && <span className="inline-flex items-center gap-0.5 text-success"><Gift className="size-3" />Hediye</span>}
            {!line.isGift && line.discountPercent > 0 && <span className="text-success">%{formatNumber(line.discountPercent)} indirim</span>}
          </div>
          {shortage !== undefined && <div className="mt-0.5 text-xs text-danger">Depoda yalnız {formatNumber(shortage)} adet var</div>}
        </button>
        <div className="text-right">
          <div className="text-sm font-semibold tabular">{formatMoney(lineTotal)}</div>
          {discounted && <div className="text-[11px] text-muted-foreground line-through tabular">{formatMoney(line.listPrice * line.quantity)}</div>}
        </div>
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        <Button variant="outline" size="icon" aria-label="Azalt" onClick={() => dispatch({ type: 'setQuantity', key: line.key, quantity: line.quantity - 1 })}>
          <Minus />
        </Button>
        <Input
          value={line.quantity}
          inputMode="numeric"
          aria-label="Miktar"
          className="h-9 w-16 text-center text-base tabular"
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            const n = Number(e.target.value.replace(/\D/g, ''))
            if (Number.isFinite(n) && n > 0) dispatch({ type: 'setQuantity', key: line.key, quantity: Math.min(n, 9999) })
          }}
        />
        <Button variant="outline" size="icon" aria-label="Artır" onClick={() => dispatch({ type: 'setQuantity', key: line.key, quantity: line.quantity + 1 })}>
          <Plus />
        </Button>
        <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={onToggle} aria-expanded={expanded}>
          Fiyat / indirim
        </Button>
        <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-danger" aria-label="Satırı sil" onClick={() => dispatch({ type: 'remove', key: line.key })}>
          <Trash2 />
        </Button>
      </div>
      {expanded && (
        <div className="mt-2.5 space-y-2.5 rounded-lg bg-surface p-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-muted-foreground">İndirim</span>
            {[0, 5, 10, 15, 20].map((p) => (
              <Button
                key={p}
                size="xs"
                variant={line.discountPercent === p && !line.isGift ? 'default' : 'outline'}
                onClick={() => dispatch({ type: 'update', key: line.key, changes: { discountPercent: p, isGift: false } })}
              >
                {p === 0 ? 'Yok' : `%${p}`}
              </Button>
            ))}
            <NumberInput
              className="h-7 w-20"
              value={line.discountPercent}
              decimals={2}
              suffix="%"
              min={0}
              onChange={(v) => dispatch({ type: 'update', key: line.key, changes: { discountPercent: Math.min(100, v ?? 0) } })}
            />
          </div>
          {can(P.PriceOverride) && (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">Satış fiyatı</span>
                <NumberInput
                  className="h-9 w-36"
                  value={line.overridePrice ?? line.listPrice}
                  prefix="₺"
                  min={0}
                  onChange={(v) => dispatch({ type: 'update', key: line.key, changes: { overridePrice: v === null || v === line.listPrice ? null : v } })}
                />
                {line.overridePrice !== null && (
                  <Button size="sm" variant="ghost" onClick={() => dispatch({ type: 'update', key: line.key, changes: { overridePrice: null } })}>
                    Referans fiyata dön
                  </Button>
                )}
              </div>
              <div className="text-[11px] text-muted-foreground">
                Referans fiyat {formatMoney(line.listPrice)} ({line.priceSource}). Değişiklik, kullanıcı adı ve saatle kayda geçer.
              </div>
            </div>
          )}
          <label className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5"><Gift className="size-3.5 text-muted-foreground" /> Hediye (ücretsiz, stoktan düşer)</span>
            <Switch checked={line.isGift} onCheckedChange={(v) => dispatch({ type: 'update', key: line.key, changes: { isGift: v } })} />
          </label>
          <div className="text-[11px] text-muted-foreground">SKU {line.variant.sku}{line.variant.barcode ? ` · Barkod ${line.variant.barcode}` : ''}</div>
        </div>
      )}
    </li>
  )
}

function CartDiscount({ pos }: { pos: PosCart }) {
  const { cart, dispatch } = pos
  const [open, setOpen] = useState(cart.discountValue > 0)
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
        <Percent className="size-3.5" /> Sepet indirimi ekle
      </button>
    )
  }
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-muted-foreground">Sepet indirimi</span>
      <div className="inline-flex rounded-md border p-0.5">
        {(['percent', 'amount'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => dispatch({ type: 'setDiscount', mode, value: 0 })}
            className={cn('rounded px-2 py-0.5 text-xs', cart.discountMode === mode ? 'bg-foreground text-background' : 'text-muted-foreground')}
          >
            {mode === 'percent' ? '%' : '₺'}
          </button>
        ))}
      </div>
      <NumberInput
        className="h-8 flex-1"
        value={cart.discountValue}
        min={0}
        suffix={cart.discountMode === 'percent' ? '%' : '₺'}
        onChange={(v) => dispatch({ type: 'setDiscount', mode: cart.discountMode, value: cart.discountMode === 'percent' ? Math.min(100, v ?? 0) : v ?? 0 })}
      />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Sepet indirimini kaldır"
        onClick={() => {
          dispatch({ type: 'setDiscount', mode: cart.discountMode, value: 0 })
          setOpen(false)
        }}
      >
        <X />
      </Button>
    </div>
  )
}

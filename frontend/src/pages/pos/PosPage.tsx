import { useMutation, useQuery } from '@tanstack/react-query'
import { Barcode, Clock, Loader2, PauseCircle, ScanLine, ShoppingCart, Trash2, Warehouse } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useConfirm } from '@/components/forms/confirm'
import { SelectField } from '@/components/forms/fields'
import { SaleReceiptPrintPortal, printSaleReceipt } from '@/components/sales/SaleReceipt'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { useDebounce, useHotkey, useIsMobile, useLocalStorage, usePageTitle } from '@/hooks'
import { ApiError, errorMessage } from '@/lib/api'
import { formatMoney, formatNumber, formatRelative } from '@/lib/format'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { catalogApi, keys, posApi, settingsApi, variantsApi, warehousesApi } from '@/services'
import type { PosPaymentInput, PosSaleResult, VariantLookup } from '@/types'
import { CartPanel } from './components/CartPanel'
import { CustomerDialog } from './components/CustomerDialog'
import { PaymentDialog } from './components/PaymentDialog'
import { ProductGrid } from './components/ProductGrid'
import { SaleCompleteDialog } from './components/SaleCompleteDialog'
import { UnknownBarcodeDialog } from './components/UnknownBarcodeDialog'
import { parseScan } from './pos-math'
import { unitPriceOf, usePosCart, type PosCart } from './use-pos-cart'

/**
 * Perakende hızlı satış (POS). Barkod okuyucu klavye gibi çalışır: arama kutusu odaktayken okutulan barkod Enter ile sepete eklenir.
 * Kısayollar: F2 ürün arama · F3 müşteri · F8 sepeti beklet · F9 / Ctrl+Enter ödeme · ESC aramayı temizle.
 */
export default function PosPage() {
  usePageTitle('Hızlı satış')
  const confirm = useConfirm()
  const isMobile = useIsMobile()
  const pos = usePosCart()
  const { cart, dispatch, totals, itemCount } = pos

  const settings = useQuery({ queryKey: [keys.publicSettings], queryFn: settingsApi.public, staleTime: 5 * 60_000 })
  const warehouses = useQuery({ queryKey: [keys.warehouses], queryFn: warehousesApi.list, staleTime: 5 * 60_000 })
  const categories = useQuery({ queryKey: [keys.categories], queryFn: catalogApi.categories, staleTime: 5 * 60_000 })

  const [savedWarehouse, setSavedWarehouse] = useLocalStorage<number | null>('perp.pos.warehouse', null)
  const activeWarehouses = (warehouses.data ?? []).filter((w) => w.isActive)
  const warehouseId =
    (savedWarehouse && activeWarehouses.some((w) => w.id === savedWarehouse) ? savedWarehouse : null) ??
    settings.data?.posWarehouseId ??
    activeWarehouses.find((w) => w.type === 'Store')?.id ??
    activeWarehouses[0]?.id ??
    null

  const [search, setSearch] = useState('')
  const debouncedSearch = useDebounce(search.trim(), 250)
  const [categoryId, setCategoryId] = useState<number | null>(null)
  const [inStockOnly, setInStockOnly] = useLocalStorage('perp.pos.inStockOnly', false)
  const [customerOpen, setCustomerOpen] = useState(false)
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [cartOpen, setCartOpen] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [completed, setCompleted] = useState<PosSaleResult | null>(null)
  const [unknownCode, setUnknownCode] = useState<string | null>(null)
  const [printSale, setPrintSale] = useState<PosSaleResult | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  // Aynı satışın çift gönderilmesini sunucu bu kimlikle engeller (idempotent).
  const requestId = useRef<string>(crypto.randomUUID())

  const focusSearch = useCallback(() => {
    if (!isMobile) requestAnimationFrame(() => searchRef.current?.focus())
  }, [isMobile])

  // ---- Fiyatlar: seçili müşteriye göre sunucudan (müşterinin perakende listesi ya da etiket fiyatı) ----
  const variantIds = useMemo(() => [...new Set(cart.lines.map((l) => l.variant.id))].sort((a, b) => a - b), [cart.lines])
  const prices = useQuery({
    queryKey: ['pos-prices', cart.customer?.id ?? null, variantIds],
    queryFn: () => posApi.prices({ customerId: cart.customer?.id ?? null, variantIds }),
    enabled: variantIds.length > 0,
    staleTime: 60_000,
  })
  useEffect(() => {
    if (prices.data) {
      dispatch({ type: 'applyPrices', prices: new Map(prices.data.map((p) => [p.productVariantId, { price: p.unitPrice, source: p.source }])) })
    }
  }, [prices.data, dispatch])

  // ---- Stok: depo değişince (ya da sayfa yeniden açılınca) sepetteki ürünlerin depo stoğu tazelenir ----
  const stock = useQuery({
    queryKey: [keys.variants, 'pos-stock', warehouseId, variantIds],
    queryFn: () => Promise.all(variantIds.map((id) => variantsApi.get(id, warehouseId ?? undefined))),
    enabled: variantIds.length > 0 && warehouseId !== null,
    staleTime: 30_000,
  })
  useEffect(() => {
    stock.data?.forEach((variant) => dispatch({ type: 'refreshVariant', variant }))
  }, [stock.data, dispatch])

  const cartQuantities = useMemo(() => {
    const m = new Map<number, number>()
    for (const l of cart.lines) m.set(l.variant.id, (m.get(l.variant.id) ?? 0) + l.quantity)
    return m
  }, [cart.lines])

  const stockProblems = useMemo(() => {
    const problems = new Map<string, number>()
    for (const l of cart.lines) {
      if ((cartQuantities.get(l.variant.id) ?? 0) > l.variant.stock) problems.set(l.key, l.variant.stock)
    }
    return problems
  }, [cart.lines, cartQuantities])

  // ---- Sepete ekleme ----
  const addToCart = useCallback(
    (variant: VariantLookup, quantity = 1) => {
      if (!variant.isActive) {
        toast.error(`${variant.displayName} satışa kapalı.`)
        return false
      }
      const inCart = cartQuantities.get(variant.id) ?? 0
      if (inCart + quantity > variant.stock) {
        toast.error(
          variant.stock <= 0
            ? `${variant.displayName} seçili depoda stokta yok.`
            : `${variant.displayName}: depoda ${formatNumber(variant.stock)} adet var, sepette ${formatNumber(inCart)}.`,
        )
        return false
      }
      dispatch({ type: 'add', variant, quantity })
      if (isMobile) toast.success(`${variant.displayName} sepete eklendi`, { duration: 1200 })
      return true
    },
    [cartQuantities, dispatch, isMobile],
  )

  const handleScan = useCallback(async () => {
    const text = search.trim()
    if (!text) return
    const { quantity, code } = parseScan(text)
    setScanning(true)
    // Barkod olabilecek her kod (rakam, harf, tire; boşluksuz) önce tam eşleşmeyle aranır: eski barkodlar harf içerebilir.
    // En az bir rakam şartı: yanlış yazılmış bir ürün adı "tanımsız barkod" sanılmasın.
    const looksLikeBarcode = /^[0-9A-Za-z][0-9A-Za-z\-._]{2,39}$/.test(code) && /\d/.test(code)
    try {
      if (looksLikeBarcode) {
        try {
          const found = await variantsApi.byBarcode(code, warehouseId)
          addToCart(found.variant, quantity * found.multiplier)
          setSearch('')
          return
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 404)) throw e
        }
      }
      // Barkod değilse: arama tek sonuç döndürüyorsa onu ekle.
      const results = await variantsApi.lookup({ search: code, warehouseId: warehouseId ?? undefined, onlyActive: true, pageSize: 2 })
      if (results.items.length === 1) {
        addToCart(results.items[0], quantity)
        setSearch('')
      } else if (results.items.length === 0) {
        if (looksLikeBarcode) {
          setSearch('')
          setUnknownCode(code)
        } else {
          toast.error(`"${code}" ile eşleşen ürün bulunamadı.`)
        }
      } else {
        setSearch(code)
        toast.info('Birden fazla ürün eşleşti; listeden seçin.')
      }
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setScanning(false)
      focusSearch()
    }
  }, [search, warehouseId, addToCart, focusSearch])

  // ---- Satış ----
  const sale = useMutation({
    mutationFn: (payments: PosPaymentInput[]) =>
      posApi.createSale({
        warehouseId,
        customerId: cart.customer?.id ?? null,
        lines: cart.lines.map((l) => ({
          productVariantId: l.variant.id,
          quantity: l.quantity,
          unitPrice: l.overridePrice !== null ? unitPriceOf(l) : null,
          discountPercent: l.isGift ? 0 : l.discountPercent,
          isGift: l.isGift,
        })),
        payments,
        cartDiscountAmount: cart.discountMode === 'amount' ? cart.discountValue : 0,
        cartDiscountPercent: cart.discountMode === 'percent' ? cart.discountValue : 0,
        notes: cart.notes.trim() || null,
        clientRequestId: requestId.current,
      }),
    onSuccess: (result) => {
      requestId.current = crypto.randomUUID()
      const previewTotal = totals.total
      dispatch({ type: 'clear' })
      setPaymentOpen(false)
      setCartOpen(false)
      setCompleted(result)
      setPrintSale(result)
      if (Math.abs(result.sale.grandTotal - previewTotal) > 0.009) {
        toast.info(`Satış tutarı güncel fiyatlarla ${formatMoney(result.sale.grandTotal)} olarak kesinleşti.`)
      }
      if (settings.data?.posPrintReceipt) setTimeout(printSaleReceipt, 200)
      void invalidateBusinessData()
    },
    onError: () => {
      // Stok ya da fiyat bu arada değişmiş olabilir: sepet verilerini tazele (hata ödeme ekranında gösterilir).
      void stock.refetch()
      void prices.refetch()
    },
  })

  const openPayment = () => {
    if (cart.lines.length === 0) {
      toast.info('Sepet boş.')
      return
    }
    if (stockProblems.size > 0) {
      toast.error('Sepette seçili depoda stoğu yetmeyen ürün var.')
      return
    }
    if (totals.error) {
      toast.error(totals.error)
      return
    }
    sale.reset()
    setPaymentOpen(true)
  }

  const park = useCallback(() => {
    if (pos.park()) {
      toast.success('Sepet bekletmeye alındı.')
      focusSearch()
    }
  }, [pos, focusSearch])

  const clearCart = useCallback(async () => {
    if (cart.lines.length === 0) return
    const ok = await confirm({
      title: 'Sepet temizlensin mi?',
      description: `${cart.lines.length} kalem sepetten çıkarılacak.`,
      confirmText: 'Temizle',
      destructive: true,
    })
    if (ok) {
      dispatch({ type: 'clear' })
      focusSearch()
    }
  }, [cart.lines.length, confirm, dispatch, focusSearch])

  const dialogOpen = customerOpen || paymentOpen || !!completed || !!unknownCode
  useHotkey('F2', () => searchRef.current?.focus(), !dialogOpen)
  useHotkey('F3', () => setCustomerOpen(true), !dialogOpen)
  useHotkey('F8', park, !dialogOpen)
  useHotkey('F9', openPayment, !dialogOpen)
  useHotkey('ctrl+Enter', openPayment, !dialogOpen)

  useEffect(() => {
    focusSearch()
  }, [focusSearch])

  const cartPanel = (
    <CartPanel
      pos={pos}
      stockProblems={stockProblems}
      onPickCustomer={() => setCustomerOpen(true)}
      onPay={openPayment}
      onPark={park}
      onClear={() => void clearCart()}
      className="h-full"
    />
  )

  return (
    <div className="flex flex-col gap-4 lg:h-[calc(100svh-7rem)] lg:flex-row">
      {/* Sol: arama + ürünler */}
      <section className="flex min-w-0 flex-1 flex-col gap-3 pb-20 lg:min-h-0 lg:pb-0">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <ScanLine className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.ctrlKey) {
                  e.preventDefault()
                  void handleScan()
                } else if (e.key === 'Escape' && search) {
                  e.preventDefault()
                  setSearch('')
                }
              }}
              placeholder="Barkod okutun ya da ürün adı / SKU yazın…"
              aria-label="Barkod veya ürün arama"
              className="h-12 pr-16 pl-11 text-base"
              autoComplete="off"
              enterKeyHint="search"
            />
            <span className="absolute top-1/2 right-3 -translate-y-1/2">
              {scanning ? (
                <Loader2 className="size-4 animate-spin text-muted-foreground" />
              ) : (
                <kbd className="hidden rounded border bg-muted px-1.5 text-[10px] text-muted-foreground sm:inline">F2</kbd>
              )}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <SelectField
              className="h-12! w-full sm:w-48"
              value={warehouseId ? String(warehouseId) : null}
              onChange={(v) => setSavedWarehouse(v ? Number(v) : null)}
              placeholder="Depo"
              options={activeWarehouses.map((w) => ({
                value: String(w.id),
                label: <span className="inline-flex items-center gap-1.5"><Warehouse className="size-3.5" />{w.name}</span>,
              }))}
            />
            <ParkedMenu pos={pos} onRestore={focusSearch} />
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            <CategoryChip active={categoryId === null} onClick={() => setCategoryId(null)}>Tümü</CategoryChip>
            {(categories.data ?? []).filter((c) => c.productCount > 0).map((c) => (
              <CategoryChip key={c.id} active={categoryId === c.id} onClick={() => setCategoryId(c.id)}>{c.name}</CategoryChip>
            ))}
          </div>
          <label className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
            <Switch checked={inStockOnly} onCheckedChange={setInStockOnly} />
            <span className="hidden sm:inline">Yalnız stoktakiler</span>
            <span className="sm:hidden">Stokta</span>
          </label>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pt-2 pr-1 scrollbar-thin">
          <ProductGrid
            search={debouncedSearch}
            categoryId={categoryId}
            warehouseId={warehouseId}
            inStockOnly={inStockOnly}
            cartQuantities={cartQuantities}
            onAdd={(v) => {
              addToCart(v)
              focusSearch()
            }}
          />
        </div>
      </section>

      {/* Sağ: sepet (masaüstü) */}
      <aside className="hidden w-[370px] shrink-0 lg:block xl:w-[400px] 2xl:w-[440px]">{cartPanel}</aside>

      {/* Mobil / tablet: alt çubuk + sepet çekmecesi */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 p-3 backdrop-blur safe-bottom md:left-[68px] lg:hidden no-print">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="lg" className="relative min-w-0 flex-1 justify-start" onClick={() => setCartOpen(true)}>
            <ShoppingCart />
            <span className="truncate">Sepet</span>
            {itemCount > 0 && <Badge className="ml-1 tabular">{formatNumber(itemCount)}</Badge>}
            <span className="ml-auto font-semibold tabular">{formatMoney(totals.total)}</span>
          </Button>
          <Button size="lg" onClick={openPayment} disabled={cart.lines.length === 0 || stockProblems.size > 0}>
            Ödeme al
          </Button>
        </div>
      </div>
      <Sheet open={cartOpen} onOpenChange={setCartOpen}>
        <SheetContent side="bottom" className="h-[88svh] gap-0 rounded-t-2xl p-2 lg:hidden">
          <SheetTitle className="sr-only">Sepet</SheetTitle>
          <div className="mx-auto mb-2 h-1.5 w-10 shrink-0 rounded-full bg-muted" />
          <div className="min-h-0 flex-1">{cartPanel}</div>
        </SheetContent>
      </Sheet>

      <CustomerDialog
        open={customerOpen}
        onOpenChange={(open) => {
          setCustomerOpen(open)
          if (!open) focusSearch()
        }}
        current={cart.customer}
        onSelect={(customer) => {
          dispatch({ type: 'setCustomer', customer })
          if (customer) toast.success(`Müşteri: ${customer.name}`, { duration: 1500 })
        }}
      />
      <PaymentDialog
        open={paymentOpen}
        onOpenChange={(open) => {
          setPaymentOpen(open)
          if (!open) focusSearch()
        }}
        total={totals.total}
        customer={cart.customer}
        defaultMethod={settings.data?.posDefaultPaymentMethod}
        pending={sale.isPending}
        error={sale.error}
        onSubmit={(payments) => sale.mutate(payments)}
        onPickCustomer={() => setCustomerOpen(true)}
      />
      <SaleCompleteDialog
        result={completed}
        onClose={() => {
          setCompleted(null)
          focusSearch()
        }}
      />
      <UnknownBarcodeDialog
        code={unknownCode}
        warehouseId={warehouseId}
        onClose={() => {
          setUnknownCode(null)
          focusSearch()
        }}
        onLinked={(variant, multiplier) => {
          setUnknownCode(null)
          addToCart(variant, multiplier)
          focusSearch()
        }}
      />
      <SaleReceiptPrintPortal sale={printSale?.sale ?? null} changeAmount={printSale?.changeAmount} />
    </div>
  )
}

function CategoryChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
        active ? 'border-foreground bg-foreground text-background' : 'bg-card text-muted-foreground hover:text-foreground',
      )}
    >
      {children}
    </button>
  )
}

function ParkedMenu({ pos, onRestore }: { pos: PosCart; onRestore: () => void }) {
  if (pos.parked.length === 0) {
    return (
      <Button variant="outline" className="size-12 shrink-0" disabled aria-label="Bekleyen sepet yok" title="Bekleyen sepet yok (F8 ile beklet)">
        <PauseCircle />
      </Button>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="h-12 shrink-0 gap-1.5" aria-label="Bekleyen sepetler">
          <PauseCircle />
          <span className="hidden sm:inline">Bekleyen</span>
          <Badge variant="secondary" className="tabular">{pos.parked.length}</Badge>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel>Bekletilen sepetler (bu cihazda)</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {pos.parked.map((p) => {
          const count = p.cart.lines.reduce((s, l) => s + l.quantity, 0)
          return (
            <DropdownMenuItem
              key={p.id}
              className="flex items-center gap-2"
              onSelect={() => {
                pos.restore(p.id)
                onRestore()
              }}
            >
              <Barcode className="text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{p.label}</span>
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Clock className="size-3" /> {formatRelative(p.parkedAt)} · {formatNumber(count)} adet
                </span>
              </span>
              <button
                type="button"
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-danger"
                aria-label="Bekleyen sepeti sil"
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  pos.discardParked(p.id)
                }}
              >
                <Trash2 className="size-3.5" />
              </button>
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

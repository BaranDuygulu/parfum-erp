import { useQuery } from '@tanstack/react-query'
import { Check, ChevronsUpDown, Loader2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useDebounce } from '@/hooks'
import { formatMoney, formatNumber } from '@/lib/format'
import { materialTypeLabels, unitLabels } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { customersApi, materialsApi, suppliersApi, variantsApi } from '@/services'
import type { CustomerListItem, CustomerType, MaterialKind, MaterialListItem, SupplierListItem, VariantLookup } from '@/types'

interface EntityPickerProps<T> {
  queryKey: string
  fetch: (search: string) => Promise<T[]>
  getId: (item: T) => number
  getLabel: (item: T) => string
  renderItem?: (item: T) => ReactNode
  value: number | null | undefined
  /** Seçili kaydın etiketi (liste dışındayken göstermek için). */
  selectedLabel?: string | null
  onChange: (item: T | null) => void
  placeholder?: string
  searchPlaceholder?: string
  className?: string
  disabled?: boolean
  id?: string
  invalid?: boolean
}

/** Sunucu tarafı aramalı açılır seçici (otomatik tamamlama). */
export function EntityPicker<T>({
  queryKey, fetch, getId, getLabel, renderItem, value, selectedLabel, onChange, placeholder = 'Seçin', searchPlaceholder = 'Ara…',
  className, disabled, id, invalid,
}: EntityPickerProps<T>) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const debounced = useDebounce(search, 250)
  const { data, isFetching } = useQuery({
    queryKey: ['picker', queryKey, debounced],
    queryFn: () => fetch(debounced),
    enabled: open,
    staleTime: 60_000,
  })
  const [chosen, setChosen] = useState<T | null>(null)
  const found = value ? (chosen && getId(chosen) === value ? chosen : data?.find((d) => getId(d) === value)) : undefined
  const label = value ? (found ? getLabel(found) : selectedLabel ?? null) : null

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          disabled={disabled}
          className={cn('w-full justify-between bg-card font-normal', !label && 'text-muted-foreground', className)}
        >
          <span className="truncate">{label ?? placeholder}</span>
          <ChevronsUpDown className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-72 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput value={search} onValueChange={setSearch} placeholder={searchPlaceholder} />
          <CommandList>
            {isFetching && !data && (
              <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Aranıyor…
              </div>
            )}
            <CommandEmpty>Sonuç bulunamadı.</CommandEmpty>
            <CommandGroup>
              {data?.map((item) => {
                const itemId = getId(item)
                return (
                  <CommandItem
                    key={itemId}
                    value={String(itemId)}
                    onSelect={() => {
                      setChosen(item)
                      onChange(item)
                      setOpen(false)
                    }}
                  >
                    <Check className={cn('size-4', value === itemId ? 'opacity-100' : 'opacity-0')} />
                    <div className="min-w-0 flex-1">{renderItem ? renderItem(item) : getLabel(item)}</div>
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

type PickerProps<T> = Omit<EntityPickerProps<T>, 'queryKey' | 'fetch' | 'getId' | 'getLabel' | 'renderItem'>

export function VariantPicker({ warehouseId, showCost, ...props }: PickerProps<VariantLookup> & { warehouseId?: number | null; showCost?: boolean }) {
  return (
    <EntityPicker<VariantLookup>
      queryKey={`variants-${warehouseId ?? 'all'}`}
      fetch={async (search) => (await variantsApi.lookup({ search, pageSize: 20, warehouseId: warehouseId ?? undefined })).items}
      getId={(v) => v.id}
      getLabel={(v) => v.displayName}
      placeholder={props.placeholder ?? 'Ürün seçin (ad, SKU veya barkod)'}
      searchPlaceholder="Ürün adı, SKU veya barkod…"
      renderItem={(v) => (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate">{v.displayName}</div>
            <div className="text-xs text-muted-foreground">{v.sku}</div>
          </div>
          <div className="shrink-0 text-right text-xs tabular">
            <div className={cn(v.stock <= 0 && 'text-danger')}>{formatNumber(v.stock)} adet</div>
            {showCost && v.unitCost !== null && <div className="text-muted-foreground">{formatMoney(v.unitCost)}</div>}
          </div>
        </div>
      )}
      {...props}
    />
  )
}

export function CustomerPicker({ type, ...props }: PickerProps<CustomerListItem> & { type?: CustomerType }) {
  return (
    <EntityPicker<CustomerListItem>
      queryKey={`customers-${type ?? 'all'}`}
      fetch={async (search) => (await customersApi.list({ search, pageSize: 20, type, isActive: true })).items}
      getId={(c) => c.id}
      getLabel={(c) => c.displayName}
      placeholder={props.placeholder ?? 'Müşteri seçin'}
      searchPlaceholder="Ad, firma, telefon veya kod…"
      renderItem={(c) => (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate">{c.displayName}</div>
            <div className="text-xs text-muted-foreground">{[c.code, c.phone, c.city].filter(Boolean).join(' · ')}</div>
          </div>
          {c.balance !== 0 && <span className={cn('shrink-0 text-xs tabular', c.balance > 0 && 'text-warning')}>{formatMoney(c.balance)}</span>}
        </div>
      )}
      {...props}
    />
  )
}

export function MaterialPicker({ kind, ...props }: PickerProps<MaterialListItem> & { kind?: MaterialKind }) {
  return (
    <EntityPicker<MaterialListItem>
      queryKey={`materials-${kind ?? 'all'}`}
      fetch={async (search) => (await materialsApi.list({ search, pageSize: 25, kind, isActive: true })).items}
      getId={(m) => m.id}
      getLabel={(m) => m.name}
      placeholder={props.placeholder ?? 'Malzeme seçin'}
      searchPlaceholder="Malzeme adı veya kodu…"
      renderItem={(m) => (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate">{m.name}</div>
            <div className="text-xs text-muted-foreground">{m.code} · {materialTypeLabels[m.type]}</div>
          </div>
          <span className={cn('shrink-0 text-xs tabular', m.stockStatus !== 'ok' && 'text-warning')}>
            {formatNumber(m.stock, 3)} {unitLabels[m.unit]}
          </span>
        </div>
      )}
      {...props}
    />
  )
}

export function SupplierPicker(props: PickerProps<SupplierListItem>) {
  return (
    <EntityPicker<SupplierListItem>
      queryKey="suppliers"
      fetch={async (search) => (await suppliersApi.list({ search, pageSize: 20, isActive: true })).items}
      getId={(s) => s.id}
      getLabel={(s) => s.companyName}
      placeholder={props.placeholder ?? 'Tedarikçi seçin'}
      searchPlaceholder="Firma, yetkili veya kod…"
      renderItem={(s) => (
        <div className="min-w-0">
          <div className="truncate">{s.companyName}</div>
          <div className="text-xs text-muted-foreground">{[s.code, s.contactName, s.city].filter(Boolean).join(' · ')}</div>
        </div>
      )}
      {...props}
    />
  )
}

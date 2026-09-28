# Ön Yüz Geliştirme Kuralları

Bu belge `frontend/` altında yeni sayfa yazan herkes (insan ya da ajan) içindir. Amaç: her ekranın aynı görünmesi,
aynı şekilde davranması ve gerçek veriyle çalışması.

## 1. Temel ilkeler

- **Sahte veri yok.** Her sayı, liste ve grafik API'den gelir. API'de karşılığı olmayan bir düğme koyma.
  Backend'de eksik bir uç nokta görürsen sayfayı onsuz tamamla ve eksikliği raporla; backend koduna dokunma.
- **Tüm arayüz metni Türkçe**, sade ve işletme diliyle ("Tahsilat al", "Stok yetersiz"). Teknik terim gösterme.
- **Yeni npm paketi ekleme.** Gereken her şey kurulu: React 19, React Router 8, TanStack Query/Table, RHF + Zod 4,
  Recharts 3, shadcn/ui (radix), lucide-react, sonner, date-fns.
- **`any` kullanma.** Tipler `src/types/*.ts` içinde (backend DTO'larıyla birebir). Eksik tip varsa ilgili dosyaya ekle.
- Yazdıktan sonra mutlaka: `npx tsc -p tsconfig.app.json --noEmit` (frontend klasöründe) → **0 hata**.

## 2. Nerede ne var

| Konu | Dosya |
|---|---|
| API çağrıları + sorgu anahtarları (`keys`) | `src/services/index.ts` |
| Tipler | `src/types/{common,catalog,operations,sales,parties,system}.ts` |
| Yetki kodları (`P`) | `src/lib/permissions.ts` — `const { can } = useAuth(); can(P.CostsView)`, ya da `<Can permission={P.X}>` |
| Biçimlendirme | `src/lib/format.ts` — `formatMoney`, `formatNumber`, `formatQuantity(v, unitLabels[u])`, `formatDate`, `formatDateTime`, `formatRelative`, `formatPercent`, `formatCases(adet, koliİçi)`, `toIsoDate` |
| Enum → Türkçe etiket (+ ton) | `src/lib/labels.ts` — `saleStatusLabels[s]` → `[etiket, ton]`, `<LabelBadge value={s} map={saleStatusLabels} />` |
| Hata mesajı | `errorMessage(e)` (`src/lib/api.ts`) — backend'in Türkçe mesajını ya da genel mesajı döndürür |
| Yazma sonrası tazeleme | `await invalidateBusinessData()` (`src/lib/query.ts`) — tüm iş verisi sorgularını tazeler |
| Onay diyaloğu | `const confirm = useConfirm(); if (await confirm({ title, description, destructive: true })) ...` |
| Kancalar | `usePageTitle`, `useDebounce`, `useIsMobile`, `useHotkey('ctrl+s', fn)`, `useLocalStorage`, `useListParams` |

### Paylaşılan bileşenler

- `components/data/layout-blocks.tsx`: `PageHeader` (title, description, actions, back={to,label}, badge), `SectionCard`
  (title, description, actions, flush), `KpiCard`, `MiniStat`, `DetailList`, `FilterBar`, `SearchInput`.
- `components/data/DataTable.tsx`: duyarlı tablo (md+ tablo, mobilde kart). Sunucu tarafı sayfalama/sıralama.
  Sütunlarda `mobile: 'title' | 'subtitle' | 'value' | 'meta' | 'hidden'`, `hideBelow: 'md' | 'lg' | 'xl'`, `align: 'right'` (para/miktar).
- `components/data/states.tsx`: `EmptyState`, `ErrorState`, `TableSkeleton`, `CardsSkeleton`, `PageSkeleton`.
- `components/data/badges.tsx`: `StatusBadge tone=...`, `LabelBadge`, `TrendIndicator`.
- `components/data/DateRangeFilter.tsx`: hazır dönem + özel aralık (`{ preset, from, to }`, API'ye `preset/from/to` olarak gider).
- `components/forms/fields.tsx`: `Field` (label, error, hint, required), `NumberInput` (Türkçe virgül, prefix="₺", suffix="ml"),
  `SelectField` (emptyLabel = "Tümü" seçeneği), `DatePicker` (yyyy-MM-dd), `parseDecimal`.
- `components/forms/EntityPicker.tsx`: sunucu aramalı seçiciler — `VariantPicker` (warehouseId, showCost), `CustomerPicker` (type),
  `MaterialPicker` (kind), `SupplierPicker`. Hepsi `value` (id), `selectedLabel`, `onChange(item | null)`.
- `components/finance/PaymentDialogs.tsx`: `CollectionDialog` (müşteriden tahsilat; customerId/wholesaleOrderId ön seçimli
  açılabilir) ve `SupplierPaymentDialog`. Tahsilat/ödeme gereken HER yerde bunları kullan, yenisini yazma.
- `components/charts/chart-kit.tsx`: `SERIES` renkleri, `CHANNEL_COLORS`, `axisProps`, `gridProps`, `ChartTooltip`, `ChartLegend`,
  `formatChartDate`, `compactMoney`. Grafik renkleri yalnızca `SERIES`ten (doğrulanmış palet). Çift eksenli grafik yapma.
- `pages/products/ProductsPage.tsx` → `ProductThumb` (ürün görseli / baş harf).
- shadcn: `components/ui/*` (button, card, dialog, sheet, drawer, tabs, table, select, checkbox, switch, textarea, tooltip, popover,
  dropdown-menu, alert, progress, badge, separator, toggle-group, radio-group, accordion, scroll-area, skeleton ...).
  Yeni shadcn bileşeni eklemen gerekirse elle yazma; raporla.

## 3. Kalıplar

### Liste sayfası (kanonik örnek: `pages/products/ProductsPage.tsx`)

```tsx
const list = useListParams({ sortBy: 'date', desc: true })        // sayfa/arama/sıralama/filtre URL'de
const status = list.get('status') as SaleStatus | undefined       // filtre okuma; list.getNumber('customerId')
const query = { ...list.query, status }
const data = useQuery({ queryKey: [keys.sales, query], queryFn: () => salesApi.list(query), placeholderData: keepPreviousData })
// PageHeader → FilterBar(SearchInput + SelectField'lar + DateRangeFilter) → DataTable(pagination, sort, empty, onRowClick)
```

- Satıra tıklayınca detay sayfası (`navigate(...)`). Boş durumda anlamlı mesaj + (yetki varsa) "Yeni ..." eylemi.
- Filtre değişince sayfa 1'e döner (`list.setFilter` bunu yapar).

### Detay sayfası

- `useParams()` → `Number(id)` → `useQuery`. Yüklenirken `PageSkeleton`, hata/404'te `ErrorState` (+ geri bağlantı).
- Üstte `PageHeader` (back bağlantısı, durum rozeti, eylem düğmeleri), altta `grid gap-4 lg:grid-cols-3` içinde `SectionCard`'lar.
- Eylemler (onayla, iptal, sevk et...) yalnızca durum ve yetki uygunsa görünür. Geri alınamaz eylemde `useConfirm` şart.

### Form

- Tek kayıtlı küçük formlar: `Dialog` (mobilde de çalışır; `max-h-[92svh] overflow-y-auto`). Büyük formlar: ayrı sayfa.
- RHF + Zod (`pages/auth/PasswordChangeForm.tsx` örneği). Zod mesajları Türkçe. Sayı alanları `Controller` + `NumberInput`.
- Gönderimde: düğme `disabled` + `<Loader2 className="animate-spin" />`; başarıda `toast.success(...)`, `invalidateBusinessData()`,
  kapat/yönlendir; hatada `toast.error(errorMessage(e))`. Backend doğrulama hataları `ApiError.errors` içinde alan bazında gelir
  (`problem.errors: Record<string, string[]>`, anahtarlar camelCase; satırlar `lines[0].quantity` biçiminde) — varsa
  `form.setError` ile alana yaz. Stok yetersizliğinde (`code: 'insufficient_stock'` vb.) `ApiError.shortages` listesi gelir:
  eksik kalemleri (ad, gereken, mevcut, eksik) toast yerine ekranda bir `Alert` içinde göster.
- Satırlı belgeler (sipariş, satın alma, stok belgesi, reçete): `useFieldArray` ya da `useState<Line[]>`; satır ekle/sil;
  toplamlar anlık hesaplanır ama **nihai tutarı sunucu hesaplar** — kaydettikten sonra sunucunun döndürdüğü belgeyi göster.

### Maliyet gizliliği

- Kasiyer gibi `P.CostsView` yetkisi olmayan roller için API maliyet alanlarını `null` döndürür. Arayüzde de maliyet/kâr
  sütunlarını ve kartlarını `can(P.CostsView)` ile gizle; `null` gelen değeri `—` göster, asla 0 gösterme.

## 4. Görünüm

- Renkler token'lardan: `bg-card`, `bg-surface`, `text-muted-foreground`, `border`, `text-gold`/`bg-gold-soft` (yalnızca vurgu),
  `text-success`/`bg-success-soft`, `text-warning`/`bg-warning-soft`, `text-danger`/`bg-danger-soft`, `text-info`/`bg-info-soft`.
  Sabit renk (hex, `text-red-500` vb.) yazma — koyu tema bozulur.
- Sayılar `tabular` sınıfıyla, para/miktar sütunları sağa hizalı.
- Sayfa kökü `<div>` (AppShell zaten kenar boşluğu verir). Bölümler arası `space-y-4`/`gap-4`.
- Duyarlılık: 375 px'te yatay kaydırma olmamalı. Izgaralar `grid gap-4 sm:grid-cols-2 lg:grid-cols-4` gibi kademeli.
  Geniş tablolar DataTable ile (mobilde kart). Diyalog içi satır tabloları mobilde alt alta kartlara dönmeli
  ya da `overflow-x-auto` sarmalayıcı içinde olmalı.
- Durumlar: yükleniyor (skeleton), boş (EmptyState), hata (ErrorState + Tekrar dene) — üçü de her veri bölümünde.
- Tahmini değerler (stok bitiş tahmini, öneri miktarı) "Tahmini" / "yaklaşık" etiketiyle gösterilir.

## 5. Dosya sahipliği (paralel çalışma)

- Her geliştirici yalnızca kendisine verilen `pages/<alan>/` dosyalarını yazar/değiştirir.
- Paylaşılan dosyalara (`components/*`, `lib/*`, `services/index.ts`, `types/*`, `app/*`) **dokunma**. İstisna: eksik bir tip
  alanı ya da eksik API fonksiyonu gerekiyorsa yalnızca **ekleme** yap (mevcut satırı değiştirme) ve raporda belirt.
- Kendi alanına özgü yardımcı bileşenleri kendi klasöründe tut (örn. `pages/orders/components/OrderLinesEditor.tsx`).
- Sayfa bileşeni `export default function XxxPage(props)`; router'daki prop'ları (örn. `channel`, `mode`, `kind`, `type`) kabul eder.

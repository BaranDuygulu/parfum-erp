# API

Tüm uçlar `/api` altında, JSON ve **Türkçe hata mesajlarıyla** çalışır. Geliştirme ortamında etkileşimli belge:
**http://localhost:5080/docs** (OpenAPI: `/openapi/v1.json`).

## Kimlik doğrulama

```http
POST /api/auth/login      { "email": "admin@example.com", "password": "Admin123!" }
→ 200 { "accessToken": "…", "expiresAt": "…", "user": { "permissions": [...], "mustChangePassword": false, … } }
   Set-Cookie: perp_rt=…; HttpOnly; SameSite=Strict; Path=/api/auth
```

Sonraki isteklerde `Authorization: Bearer <accessToken>`. Anahtar dolunca `POST /api/auth/refresh` (çerezle) yeni anahtar verir.
`POST /api/auth/logout` çerezi iptal eder. `POST /api/auth/change-password` şifre değiştirir. `GET /api/auth/me` oturum bilgisi.

## Ortak kurallar

| Konu | Biçim |
|---|---|
| Sayfalama | `?page=1&pageSize=25&search=…&sortBy=…&desc=true` → `{ items, totalCount, page, pageSize, totalPages }` |
| Tarih | `yyyy-MM-dd`; dönem filtreli uçlarda `preset=Today|Yesterday|ThisWeek|LastWeek|ThisMonth|LastMonth|Last30Days|ThisYear|Custom` + `from`/`to` |
| Para | ondalık sayı (TL); perakende fiyatlar KDV dahil, toptan KDV hariç |
| Enum | metin (`"Cash"`, `"Wholesale"`…) |
| Maliyet | `costs.view` yetkisi yoksa maliyet/kâr alanları `null` |

### Hata biçimi (RFC 7807)

```json
{ "title": "Nişantaşı Mağaza deposunda yeterli stok yok…", "status": 409, "code": "insufficient_stock",
  "shortages": [{ "itemName": "Black Oud 50 ml", "required": 3, "available": 1, "unit": "adet", "missing": 2 }] }
```

| Durum | Anlam | `code` örnekleri |
|---|---|---|
| 400 | Doğrulama / iş kuralı | `validation` (+ `errors: { "lines[0].quantity": ["…"] }`), `payment_short`, `credit_limit`, `too_long`, `invalid_credentials` |
| 401 | Oturum yok / süresi doldu | |
| 403 | Yetki yok | `forbidden` |
| 404 | Kayıt yok | `not_found` |
| 409 | Çakışma | `insufficient_stock`, `concurrency`, `duplicate`, `constraint` |
| 429 | Çok fazla giriş denemesi | |
| 500 | Beklenmeyen hata | "İşlem sırasında bir hata oluştu. Lütfen tekrar deneyin." |

## Uç grupları

| Grup | Başlıca uçlar |
|---|---|
| `dashboard` | `GET /dashboard?preset=`, `GET /dashboard/alerts` |
| `catalog`, `products`, `variants` | marka/kategori CRUD; ürün CRUD + `POST /products/{id}/image`; `GET /variants` (arama, depo stoğu), `GET /variants/barcode/{code}`, barkod ekle/sil/üret |
| `materials`, `recipes` | malzeme CRUD; reçete + versiyon ekle/aktif yap, `POST /recipes/cost-preview` |
| `production` | `POST /production/preview`, emir oluştur/başlat/tamamla/iptal, `GET /production/batches/{id}` (izlenebilirlik) |
| `stock`, `warehouses` | stok listesi/özeti, hareketler, lotlar, stok belgeleri (`POST /stock/documents`), depolar |
| `pos`, `sales`, `returns` | `POST /pos/sales`, `POST /pos/prices`, satış listesi (+ dönem özeti) ve detayı, iadeler |
| `wholesale-orders`, `pricing`, `price-lists` | sipariş CRUD, `POST /{id}/status`, `POST /{id}/ship`, `POST /{id}/cancel`; `POST /pricing/quote`; fiyat listesi + kademeler (`PUT /price-lists/{id}/variants/{variantId}/tiers`, `POST /{id}/bulk-tiers`) |
| `customers`, `suppliers`, `accounts` | müşteri/tedarikçi CRUD, ekstre, açık faturalar, özel fiyatlar; cari listesi, yaşlandırma, cari hareketler |
| `payments`, `cash` | `POST /payments/collections`, `POST /payments/supplier-payments`, iptal; kasa hesapları, hareketler, gelir/gider fişi, virman, ters kayıt |
| `purchasing` | sipariş CRUD, ver/iptal, `POST /orders/{id}/receive`, `POST /receipts` (siparişsiz alım), `GET /suggestions` |
| `reports` | `GET /reports`, `GET /reports/{key}?preset=…`, `GET /reports/{key}/export?format=xlsx|pdf` |
| `search`, `assistant` | `GET /search?q=` (Ctrl+K), `POST /assistant/ask` |
| `settings`, `users`, `roles`, `audit-logs` | ayarlar (+ `GET /settings/public`), kullanıcılar, roller/yetkiler, denetim kaydı |

Sağlık kontrolü: `GET /health` (kimlik doğrulama gerekmez).

## Örnek: POS satışı

```http
POST /api/pos/sales
{
  "warehouseId": 2,
  "customerId": null,
  "lines": [{ "productVariantId": 13, "quantity": 2, "unitPrice": null, "discountPercent": 0 }],
  "payments": [{ "method": "Cash", "amount": 1000 }],
  "cartDiscountPercent": 0,
  "clientRequestId": "9f1c…"
}
→ 200 { "sale": { "saleNo": "PS-2026-00673", "grandTotal": 898, … }, "changeAmount": 102 }
```

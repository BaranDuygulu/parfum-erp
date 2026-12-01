import { useMutation } from '@tanstack/react-query'
import { CheckCircle2, Download, FileSpreadsheet, Loader2, ShieldCheck, Upload, XCircle } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/data/badges'
import { PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { VariantPicker } from '@/components/forms/EntityPicker'
import { Field, SelectField } from '@/components/forms/fields'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import type { Tone } from '@/lib/labels'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { barcodeImportApi } from '@/services'
import type { ImportCommitResult, ImportRowInput, ImportRowResult, ImportRowStatus, ImportValidateResult, ParsedFile } from '@/types'

type Mapping = { barcode: number | null; sku: number | null; name: number | null; multiplier: number | null }

const statusInfo: Record<ImportRowStatus, [string, Tone]> = {
  Ready: ['Eklenecek', 'success'], AlreadyLinked: ['Zaten kayıtlı', 'muted'], Conflict: ['Çakışma', 'danger'],
  NoMatch: ['Ürün bulunamadı', 'warning'], Invalid: ['Geçersiz', 'danger'], Duplicate: ['Dosyada tekrar', 'muted'],
}

const steps = ['Dosya', 'Sütunlar', 'Doğrulama ve eşleştirme', 'Onay ve kayıt']

/** Sütun başlığından tahmin (Barkod / SKU / Ürün adı / Çarpan). */
function guess(headers: string[]): Mapping {
  const find = (...words: string[]) => {
    const i = headers.findIndex((h) => words.some((w) => h.toLocaleLowerCase('tr-TR').includes(w)))
    return i >= 0 ? i : null
  }
  return { barcode: find('barkod', 'barcode', 'ean'), sku: find('sku', 'stok kod', 'ürün kod', 'kod'), name: find('ürün ad', 'ad', 'isim', 'name', 'ürün'), multiplier: find('çarpan', 'koli', 'adet') }
}

function downloadCsv(rows: ImportRowResult[]) {
  const header = ['Satır', 'Barkod', 'Durum', 'Ürün', 'Eşleşme', 'Açıklama', 'Uyarı']
  const esc = (v: string | number | null) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const body = rows.map((r) => [r.rowNo, r.barcode, statusInfo[r.status][0], r.productName, r.matchedBy, r.message, r.warning].map(esc).join(';'))
  const blob = new Blob(['﻿' + [header.join(';'), ...body].join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `barkod-ice-aktarma-raporu-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}

/**
 * Eski barkodları içe aktarma sihirbazı: dosya seç → sütunları eşleştir → doğrula ve ürünleri eşleştir (kuru çalıştırma, hiçbir şey
 * yazılmaz) → onayla ve toplu kaydet (tek işlem; sorunlu satır varsa hiçbir barkod yazılmaz) → raporu indir.
 */
export default function BarcodeImportPage() {
  usePageTitle('Barkod içe aktarma')
  const fileRef = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState(0)
  const [fileName, setFileName] = useState<string | null>(null)
  const [parsed, setParsed] = useState<ParsedFile | null>(null)
  const [mapping, setMapping] = useState<Mapping>({ barcode: null, sku: null, name: null, multiplier: null })
  const [choices, setChoices] = useState<Record<number, { id: number; label: string }>>({})
  const [excluded, setExcluded] = useState<Set<number>>(new Set())
  const [validation, setValidation] = useState<ImportValidateResult | null>(null)
  const [committed, setCommitted] = useState<ImportCommitResult | null>(null)

  const parse = useMutation({
    mutationFn: (file: File) => barcodeImportApi.parse(file),
    onSuccess: (data, file) => {
      setFileName(file.name); setParsed(data); setMapping(guess(data.headers)); setValidation(null); setCommitted(null); setChoices({}); setExcluded(new Set())
      setStep(1)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const inputs = useMemo<ImportRowInput[]>(() => {
    if (!parsed || mapping.barcode === null) return []
    const cell = (row: string[], i: number | null) => (i === null ? null : (row[i] ?? '').trim() || null)
    return parsed.rows
      .map((row, index) => ({ rowNo: index + 2, row }))
      .filter(({ row, rowNo }) => cell(row, mapping.barcode) && !excluded.has(rowNo))
      .map(({ row, rowNo }) => ({
        rowNo, barcode: cell(row, mapping.barcode), sku: cell(row, mapping.sku), productName: cell(row, mapping.name),
        productVariantId: choices[rowNo]?.id ?? null, multiplier: mapping.multiplier === null ? null : Number(cell(row, mapping.multiplier)) || null,
      }))
  }, [parsed, mapping, choices, excluded])

  const validate = useMutation({
    mutationFn: () => barcodeImportApi.validate(inputs),
    onSuccess: (r) => { setValidation(r); setStep(2) },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const commit = useMutation({
    mutationFn: () => barcodeImportApi.commit(fileName, inputs),
    onSuccess: async (r) => {
      setCommitted(r); setStep(3)
      toast.success(`${r.added} barkod kaydedildi.`)
      await invalidateBusinessData()
    },
    onError: (e) => toast.error(errorMessage(e), { duration: 12000 }),
  })

  const blocking = validation ? validation.conflict + validation.invalid + validation.noMatch : 0
  const headerOptions = (parsed?.headers ?? []).map((h, i) => ({ value: String(i), label: `${h} (örn. ${parsed?.rows[0]?.[i] ?? '—'})` }))

  return (
    <div className="space-y-4">
      <PageHeader title="Barkod İçe Aktarma"
        description="Daha önce kullandığınız barkodları Excel ya da CSV dosyasından ürünlere bağlayın. Kaydetmeden önce her satır kontrol edilir; bir barkod iki ürüne bağlanamaz." />

      <ol className="flex flex-wrap gap-2 text-sm">
        {steps.map((s, i) => (
          <li key={s} className={cn('rounded-full border px-3 py-1', i === step ? 'border-gold bg-gold-soft font-medium' : i < step ? 'text-success' : 'text-muted-foreground')}>
            {i + 1}. {s}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <SectionCard title="1. Dosya seçin">
          <div className="space-y-3 text-sm">
            <p>Dosyada en az bir <b>barkod</b> sütunu olmalı. Ürünü bulmak için <b>ürün kodu (SKU)</b> ya da <b>ürün adı</b> sütunu da ekleyin.</p>
            <p className="text-muted-foreground">Excel'de barkod sütununu "Metin" biçiminde tutun; aksi halde baştaki sıfırlar ve uzun sayılar bozulabilir.</p>
            <input ref={fileRef} type="file" accept=".xlsx,.csv,.txt" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) parse.mutate(f); e.target.value = '' }} />
            <Button size="lg" onClick={() => fileRef.current?.click()} disabled={parse.isPending}>
              {parse.isPending ? <Loader2 className="animate-spin" /> : <Upload />} Excel / CSV dosyası seç
            </Button>
          </div>
        </SectionCard>
      )}

      {step === 1 && parsed && (
        <SectionCard title="2. Sütunları eşleştirin" description={`${fileName} · ${parsed.totalRows} satır`}>
          <div className="space-y-4">
            {parsed.warning && <Alert><AlertDescription>{parsed.warning}</AlertDescription></Alert>}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Barkod sütunu" required>
                <SelectField value={mapping.barcode === null ? null : String(mapping.barcode)} onChange={(v) => setMapping({ ...mapping, barcode: v === null ? null : Number(v) })} options={headerOptions} />
              </Field>
              <Field label="Ürün kodu (SKU) sütunu">
                <SelectField value={mapping.sku === null ? null : String(mapping.sku)} onChange={(v) => setMapping({ ...mapping, sku: v === null ? null : Number(v) })} emptyLabel="Yok" options={headerOptions} />
              </Field>
              <Field label="Ürün adı sütunu">
                <SelectField value={mapping.name === null ? null : String(mapping.name)} onChange={(v) => setMapping({ ...mapping, name: v === null ? null : Number(v) })} emptyLabel="Yok" options={headerOptions} />
              </Field>
              <Field label="Çarpan (koli barkodu) sütunu" hint="Koli barkodu okutulunca kaç adet eklensin. Boşsa 1.">
                <SelectField value={mapping.multiplier === null ? null : String(mapping.multiplier)} onChange={(v) => setMapping({ ...mapping, multiplier: v === null ? null : Number(v) })} emptyLabel="Yok" options={headerOptions} />
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setStep(0)}>Başka dosya</Button>
              <Button size="lg" onClick={() => validate.mutate()} disabled={mapping.barcode === null || (mapping.sku === null && mapping.name === null) || validate.isPending}>
                {validate.isPending ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Kontrol et ({inputs.length} satır)
              </Button>
            </div>
            {mapping.sku === null && mapping.name === null && <p className="text-sm text-warning">Ürünü bulmak için SKU ya da ürün adı sütunu seçin.</p>}
          </div>
        </SectionCard>
      )}

      {step === 2 && validation && (
        <SectionCard title="3. Doğrulama ve eşleştirme" description="Hiçbir şey kaydedilmedi. Sorunlu satırları düzeltin ya da listeden çıkarın, sonra yeniden kontrol edin."
          actions={<Button variant="outline" size="sm" onClick={() => downloadCsv(validation.rows)}><Download /> Raporu indir</Button>}>
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {(Object.keys(statusInfo) as ImportRowStatus[]).map((s) => {
                const count = validation.rows.filter((r) => r.status === s).length
                return count > 0 ? <StatusBadge key={s} tone={statusInfo[s][1]}>{statusInfo[s][0]}: {count}</StatusBadge> : null
              })}
            </div>
            <div className="max-h-[55svh] overflow-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-surface text-xs text-muted-foreground">
                  <tr><th className="px-3 py-2 text-left">Satır</th><th className="px-3 py-2 text-left">Barkod</th><th className="px-3 py-2 text-left">Durum</th><th className="px-3 py-2 text-left">Ürün</th><th className="px-3 py-2" /></tr>
                </thead>
                <tbody className="divide-y">
                  {validation.rows.map((r) => (
                    <tr key={r.rowNo} className={cn(r.status === 'Conflict' || r.status === 'Invalid' ? 'bg-danger-soft/40' : r.status === 'NoMatch' && 'bg-warning-soft/40')}>
                      <td className="px-3 py-2 tabular">{r.rowNo}</td>
                      <td className="px-3 py-2 font-mono text-xs">{r.barcode}</td>
                      <td className="px-3 py-2"><StatusBadge tone={statusInfo[r.status][1]}>{statusInfo[r.status][0]}</StatusBadge></td>
                      <td className="min-w-64 px-3 py-2">
                        {r.status === 'NoMatch' ? (
                          <div className="space-y-1">
                            <VariantPicker value={choices[r.rowNo]?.id ?? null} selectedLabel={choices[r.rowNo]?.label}
                              onChange={(v) => setChoices((c) => { const next = { ...c }; if (v) next[r.rowNo] = { id: v.id, label: v.displayName }; else delete next[r.rowNo]; return next })}
                              placeholder="Ürünü seçin" />
                            {r.candidates.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {r.candidates.map((c) => (
                                  <Button key={c.productVariantId} size="xs" variant="outline" onClick={() => setChoices((s) => ({ ...s, [r.rowNo]: { id: c.productVariantId, label: c.displayName } }))}>
                                    {c.displayName}
                                  </Button>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : (
                          <>
                            <div>{r.productName ?? '—'}</div>
                            {r.matchedBy && <div className="text-xs text-muted-foreground">Eşleşme: {r.matchedBy}</div>}
                          </>
                        )}
                        {r.message && r.status !== 'Ready' && <div className="text-xs text-muted-foreground">{r.message}</div>}
                        {r.warning && <div className="text-xs text-warning">{r.warning}</div>}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button size="xs" variant="ghost" onClick={() => setExcluded((s) => new Set(s).add(r.rowNo))}>Çıkar</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setStep(1)}>Sütunlara dön</Button>
              <Button variant="outline" onClick={() => validate.mutate()} disabled={validate.isPending}>
                {validate.isPending ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Yeniden kontrol et
              </Button>
              <Button size="lg" onClick={() => commit.mutate()} disabled={blocking > 0 || validation.ready === 0 || commit.isPending}>
                {commit.isPending ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />} {validation.ready} barkodu kaydet
              </Button>
            </div>
            {blocking > 0 && (
              <Alert variant="destructive"><XCircle /><AlertTitle>{blocking} satır kaydedilemez durumda</AlertTitle>
                <AlertDescription>Çakışan ve geçersiz satırları "Çıkar" ile listeden çıkarın, bulunamayan ürünleri seçin; sonra "Yeniden kontrol et".</AlertDescription></Alert>
            )}
          </div>
        </SectionCard>
      )}

      {step === 3 && committed && (
        <SectionCard title="4. Kayıt tamamlandı">
          <div className="space-y-3 text-sm">
            <p className="flex items-center gap-2"><CheckCircle2 className="size-5 text-success" /> {committed.added} barkod ürünlere bağlandı ({committed.setAsPrimary} tanesi ürünün ana barkodu yapıldı).
              {committed.skipped > 0 && ` ${committed.skipped} satır atlandı (zaten kayıtlı ya da dosyada tekrar).`}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => downloadCsv(committed.rows)}><Download /> Raporu indir</Button>
              <Button onClick={() => { setStep(0); setParsed(null) }}>Yeni dosya aktar</Button>
            </div>
          </div>
        </SectionCard>
      )}
    </div>
  )
}

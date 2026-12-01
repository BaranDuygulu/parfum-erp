import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Loader2, Minus, Plus, Printer, RefreshCw, Save, TestTube2, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { PageSkeleton } from '@/components/data/states'
import { useConfirm } from '@/components/forms/confirm'
import { VariantPicker } from '@/components/forms/EntityPicker'
import { Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { isDesktopApp } from '@/lib/desktop-bridge'
import { formatMoney } from '@/lib/format'
import { labelInnerHtml, listPrinters, printLabelItems, type LabelConfig, type LabelItem, type LabelTemplate, type PrintOutcome } from '@/lib/label-printing'
import { P } from '@/lib/permissions'
import { queryClient } from '@/lib/query'
import { keys, labelsApi } from '@/services'
import type { VariantLookup } from '@/types'

interface Row { variant: VariantLookup; copies: number }

/**
 * Barkod etiketi yazdırma. Masaüstü uygulamasında Windows yazıcı sürücüsüyle (sayfa = etiket boyutu, her etiket ayrı sayfa) ya da
 * yazıcının komut diliyle (TSPL, yazıcı modeli doğrulanınca) basar; tarayıcıda yazdırma penceresi açılır.
 */
export default function LabelPrintPage() {
  usePageTitle('Etiket yazdırma')
  const { can } = useAuth()
  const confirm = useConfirm()
  const desktop = isDesktopApp()
  const config = useQuery({ queryKey: [keys.labels], queryFn: labelsApi.config })
  const printers = useQuery({ queryKey: [keys.labels, 'printers'], queryFn: listPrinters, enabled: desktop })
  const [draft, setDraft] = useState<LabelConfig | null>(null)
  const [templateId, setTemplateId] = useState<string | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [showPrice, setShowPrice] = useState(true)
  const [last, setLast] = useState<{ outcome: PrintOutcome; signature: string } | null>(null)

  const cfg = draft ?? config.data ?? null
  const template = cfg?.templates.find((t) => t.id === (templateId ?? cfg.defaultTemplateId)) ?? cfg?.templates[0] ?? null
  const items = useMemo<LabelItem[]>(() => rows.flatMap((r) => {
    const code = r.variant.barcode
    if (!code) return []
    const item: LabelItem = { code, name: r.variant.displayName, sku: r.variant.sku, price: showPrice ? formatMoney(r.variant.retailPrice) : null }
    return Array.from({ length: r.copies }, () => item)
  }), [rows, showPrice])
  const missingBarcode = rows.filter((r) => !r.variant.barcode)
  const signature = JSON.stringify([rows.map((r) => [r.variant.id, r.copies]), template?.id, cfg?.printerName])

  const updateTemplate = (changes: Partial<LabelTemplate>) => {
    if (!cfg || !template) return
    setDraft({ ...cfg, templates: cfg.templates.map((t) => (t.id === template.id ? { ...t, ...changes } : t)) })
  }

  const save = useMutation({
    mutationFn: () => labelsApi.saveConfig({ ...cfg!, defaultTemplateId: template?.id ?? cfg!.defaultTemplateId }),
    onSuccess: async () => { toast.success('Etiket ayarları kaydedildi.'); setDraft(null); await queryClient.invalidateQueries({ queryKey: [keys.labels] }) },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const print = useMutation({
    mutationFn: async (list: LabelItem[]) => {
      const outcome = await printLabelItems(list, template!, { printerName: cfg!.printerName, mode: cfg!.mode })
      void labelsApi.log({ templateName: template!.name, printerName: cfg!.printerName, mode: outcome.mode, requested: list.length, sent: outcome.sent,
        result: outcome.ok ? 'gönderildi' : 'başarısız', detail: outcome.message }).catch(() => undefined)
      return outcome
    },
    onSuccess: (outcome, list) => {
      if (list.length > 1 || rows.length > 0) setLast({ outcome, signature })
      if (outcome.ok) toast.success(outcome.message || 'Etiketler yazıcıya gönderildi.')
      else toast.error(outcome.message || 'Yazdırma başarısız.', { duration: 12000 })
    },
    onError: (e) => toast.error(errorMessage(e), { duration: 12000 }),
  })

  const printAll = async () => {
    // Aynı işi farkında olmadan ikinci kez basmayı önle.
    if (last?.outcome.ok && last.signature === signature) {
      const ok = await confirm({ title: 'Bu etiketler az önce basıldı', description: `Aynı ${items.length} etiket yeniden basılsın mı? Rulodan fazladan etiket harcanır.`, confirmText: 'Yeniden bas' })
      if (!ok) return
    }
    print.mutate(items)
  }

  if (config.isLoading || !cfg || !template) return <PageSkeleton />

  return (
    <div className="space-y-4">
      <PageHeader title="Etiket Yazdırma" description="Ürün seçin, adet girin, önizlemeyi kontrol edip yazdırın. Önce bir deneme etiketiyle ölçü ve kaymayı ayarlayın." />

      {!desktop && (
        <Alert><AlertTriangle /><AlertTitle>Tarayıcıdan yazdırıyorsunuz</AlertTitle>
          <AlertDescription>Yazdırma penceresinde etiket yazıcınızı seçin; kenar boşluğu "Yok", ölçek %100 olsun. Tarayıcı baskının yapılıp yapılmadığını bildiremez.
            Yazıcıyı doğrudan seçmek ve sonucu görmek için masaüstü uygulamasını kullanın.</AlertDescription></Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <SectionCard title="Basılacak ürünler">
            <div className="space-y-3">
              <VariantPicker value={null} onChange={(v) => v && setRows((rs) => rs.some((r) => r.variant.id === v.id) ? rs.map((r) => r.variant.id === v.id ? { ...r, copies: r.copies + 1 } : r) : [...rs, { variant: v, copies: 1 }])}
                placeholder="Ürün ekle (ad, SKU ya da barkod)" />
              {rows.length === 0 ? <p className="text-sm text-muted-foreground">Henüz ürün eklenmedi.</p> : (
                <ul className="divide-y rounded-lg border">
                  {rows.map((r) => (
                    <li key={r.variant.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{r.variant.displayName}</div>
                        <div className={r.variant.barcode ? 'text-xs text-muted-foreground' : 'text-xs text-danger'}>
                          {r.variant.barcode ? `Barkod ${r.variant.barcode} · SKU ${r.variant.sku}` : 'Barkodu yok — basılamaz. Önce ürüne barkod verin.'}
                        </div>
                      </div>
                      <Button size="icon" variant="outline" aria-label="Azalt" onClick={() => setRows((rs) => rs.map((x) => x.variant.id === r.variant.id ? { ...x, copies: Math.max(1, x.copies - 1) } : x))}><Minus /></Button>
                      <NumberInput className="h-9 w-20" value={r.copies} decimals={0} min={1} onChange={(v) => setRows((rs) => rs.map((x) => x.variant.id === r.variant.id ? { ...x, copies: Math.min(999, Math.max(1, v ?? 1)) } : x))} />
                      <Button size="icon" variant="outline" aria-label="Artır" onClick={() => setRows((rs) => rs.map((x) => x.variant.id === r.variant.id ? { ...x, copies: Math.min(999, x.copies + 1) } : x))}><Plus /></Button>
                      <Button size="icon" variant="ghost" aria-label="Kaldır" onClick={() => setRows((rs) => rs.filter((x) => x.variant.id !== r.variant.id))}><Trash2 /></Button>
                    </li>
                  ))}
                </ul>
              )}
              <label className="flex items-center gap-2 text-sm"><Switch checked={showPrice} onCheckedChange={setShowPrice} /> Etikette perakende fiyatı göster</label>
            </div>
          </SectionCard>

          <SectionCard title="Önizleme" description={`${template.widthMm} × ${template.heightMm} mm · gerçek boyuta yakın`}>
            {items.length === 0 ? <p className="text-sm text-muted-foreground">Önizleme için barkodlu bir ürün ekleyin.</p> : (
              <div className="flex justify-center rounded-lg bg-surface p-6">
                <div className="bg-white text-black shadow-lift" style={{ width: `${template.widthMm}mm`, height: `${template.heightMm}mm`, zoom: 2 }}>
                  <style>{`.lp .lbl{width:100%;height:100%;display:flex;flex-direction:column;padding:1.2mm 1.8mm;overflow:hidden;font-family:'Segoe UI',sans-serif}.lp .n{font-weight:600;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.lp .m{display:flex;justify-content:space-between;gap:2mm;line-height:1.25}.lp .b{flex:1;min-height:0;display:flex;margin-top:.6mm}.lp .b svg{width:100%;height:100%}`}</style>
                  <div className="lp size-full"><div className="lbl" dangerouslySetInnerHTML={{ __html: labelInnerHtml(items[0], template) }} /></div>
                </div>
              </div>
            )}
          </SectionCard>
        </div>

        <div className="space-y-4">
          <SectionCard title="Yazıcı ve şablon">
            <div className="space-y-3">
              {desktop && (
                <Field label="Yazıcı">
                  <div className="flex gap-2">
                    <SelectField className="flex-1" value={cfg.printerName} onChange={(v) => setDraft({ ...cfg, printerName: v })}
                      placeholder="Yazıcı seçin" options={(printers.data?.printers ?? []).map((p) => ({ value: p, label: p }))} />
                    <Button size="icon" variant="outline" aria-label="Yazıcıları yenile" onClick={() => void printers.refetch()}><RefreshCw /></Button>
                  </div>
                </Field>
              )}
              {desktop && (
                <Field label="Yöntem" hint={cfg.mode === 'tspl' ? 'Ham TSPL komutu: yalnız yazıcınızın TSPL desteklediği doğrulandıysa kullanın. Türkçe karakterler bozulabilir.' : 'Önerilen: Windows yazıcı sürücüsü. Sürücüde etiket ölçüsünü de aynı girin.'}>
                  <SelectField value={cfg.mode} onChange={(v) => setDraft({ ...cfg, mode: (v as 'driver' | 'tspl') ?? 'driver' })}
                    options={[{ value: 'driver', label: 'Windows yazıcı sürücüsü (önerilen)' }, { value: 'tspl', label: 'TSPL komutu (model doğrulanınca)' }]} />
                </Field>
              )}
              <Field label="Şablon">
                <SelectField value={template.id} onChange={(v) => setTemplateId(v)} options={cfg.templates.map((t) => ({ value: t.id, label: t.name }))} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Genişlik"><NumberInput value={template.widthMm} onChange={(v) => updateTemplate({ widthMm: v ?? template.widthMm })} suffix="mm" decimals={1} /></Field>
                <Field label="Yükseklik"><NumberInput value={template.heightMm} onChange={(v) => updateTemplate({ heightMm: v ?? template.heightMm })} suffix="mm" decimals={1} /></Field>
                <Field label="Etiket arası boşluk"><NumberInput value={template.gapMm} onChange={(v) => updateTemplate({ gapMm: v ?? 0 })} suffix="mm" decimals={1} /></Field>
                <Field label="Yazıcı DPI">
                  <SelectField value={String(template.dpi)} onChange={(v) => updateTemplate({ dpi: Number(v ?? 203) })} options={[{ value: '203', label: '203' }, { value: '300', label: '300' }, { value: '600', label: '600' }]} />
                </Field>
                <Field label="Yatay kayma" hint="Kalibrasyon"><NumberInput value={template.offsetXmm} onChange={(v) => updateTemplate({ offsetXmm: v ?? 0 })} suffix="mm" decimals={1} /></Field>
                <Field label="Dikey kayma" hint="Kalibrasyon"><NumberInput value={template.offsetYmm} onChange={(v) => updateTemplate({ offsetYmm: v ?? 0 })} suffix="mm" decimals={1} /></Field>
                <Field label="Yazı ölçeği"><NumberInput value={template.fontScale} onChange={(v) => updateTemplate({ fontScale: v ?? 1 })} decimals={1} /></Field>
              </div>
              <div className="space-y-2 text-sm">
                {([['showName', 'Ürün adı'], ['showSku', 'Ürün kodu (SKU)'], ['showPrice', 'Fiyat alanı'], ['showBarcodeText', 'Barkod numarası']] as const).map(([key, label]) => (
                  <label key={key} className="flex items-center justify-between gap-2"><span>{label}</span><Switch checked={template[key]} onCheckedChange={(v) => updateTemplate({ [key]: v })} /></label>
                ))}
              </div>
              {can(P.ProductsManage) && draft && (
                <Button variant="outline" className="w-full" onClick={() => save.mutate()} disabled={save.isPending}>
                  {save.isPending ? <Loader2 className="animate-spin" /> : <Save />} Ayarları kaydet
                </Button>
              )}
            </div>
          </SectionCard>

          <div className="space-y-2">
            <Button variant="outline" size="lg" className="w-full" disabled={items.length === 0 || print.isPending} onClick={() => print.mutate(items.slice(0, 1))}>
              <TestTube2 /> Deneme etiketi bas (1 adet)
            </Button>
            <Button size="lg" className="h-12 w-full" disabled={items.length === 0 || print.isPending} onClick={() => void printAll()}>
              {print.isPending ? <Loader2 className="animate-spin" /> : <Printer />} {items.length} etiket yazdır
            </Button>
            {missingBarcode.length > 0 && <p className="text-xs text-danger">{missingBarcode.length} ürünün barkodu olmadığı için basılmayacak.</p>}
            {last && (
              <Alert variant={last.outcome.ok ? 'default' : 'destructive'}>
                {last.outcome.ok ? <CheckCircle2 /> : <AlertTriangle />}
                <AlertDescription>
                  {last.outcome.message} {last.outcome.ok && last.outcome.mode !== 'browser' && 'Gönderildi demek basıldı demek değildir: etiket sayısını yazıcıda kontrol edin.'}
                </AlertDescription>
              </Alert>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

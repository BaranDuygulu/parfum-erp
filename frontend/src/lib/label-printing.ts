import JsBarcode from 'jsbarcode'
import { desktopRequest, isDesktopApp } from '@/lib/desktop-bridge'

/** Etiket şablonu (sunucudaki LabelTemplate ile aynı). */
export interface LabelTemplate {
  id: string; name: string; widthMm: number; heightMm: number; gapMm: number; dpi: number; offsetXmm: number; offsetYmm: number
  showName: boolean; showSku: boolean; showPrice: boolean; showBarcodeText: boolean; fontScale: number
}
export interface LabelConfig { templates: LabelTemplate[]; defaultTemplateId: string | null; printerName: string | null; mode: 'driver' | 'tspl' }

export interface LabelItem { code: string; name: string; sku: string; price: string | null }

export interface PrintOutcome { ok: boolean; sent: number; message: string; mode: 'driver' | 'tspl' | 'browser' }

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Kodun basılacağı barkod türü: geçerli EAN-13/EAN-8/UPC ise o, değilse Code128 (harf içeren eski barkodlar). */
export function barcodeFormat(code: string): 'EAN13' | 'EAN8' | 'UPC' | 'CODE128' {
  const digits = /^\d+$/.test(code)
  const check = (s: string) => {
    const body = s.slice(0, -1)
    const sum = [...body].reverse().reduce((acc, ch, i) => acc + Number(ch) * (i % 2 === 0 ? 3 : 1), 0)
    return (10 - (sum % 10)) % 10 === Number(s.at(-1))
  }
  if (digits && code.length === 13 && check(code)) return 'EAN13'
  if (digits && code.length === 8 && check(code)) return 'EAN8'
  if (digits && code.length === 12 && check(code)) return 'UPC'
  return 'CODE128'
}

/** Barkodun SVG çizimi (JsBarcode). Çizilemezse null. */
export function barcodeSvg(code: string, options: { heightPx: number; showText: boolean; fontSize: number }): string | null {
  try {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    let valid = true
    JsBarcode(svg, code, {
      format: barcodeFormat(code), height: options.heightPx, displayValue: options.showText, fontSize: options.fontSize, margin: 0,
      textMargin: 1, width: 2, background: '#ffffff', lineColor: '#000000', valid: (v: boolean) => { valid = v },
    })
    if (!valid) return null
    svg.setAttribute('preserveAspectRatio', 'none')
    return svg.outerHTML
  } catch {
    return null
  }
}

/** Tek etiketin iç HTML'i (önizleme ve baskı aynı çizimi kullanır). */
export function labelInnerHtml(item: LabelItem, t: LabelTemplate): string {
  const fs = (pt: number) => `${(pt * t.fontScale).toFixed(1)}pt`
  const svg = barcodeSvg(item.code, { heightPx: 60, showText: t.showBarcodeText, fontSize: 14 }) ?? `<div style="font:${fs(8)} monospace">${escapeHtml(item.code)}</div>`
  const meta = [t.showSku ? escapeHtml(item.sku) : '', t.showPrice && item.price ? `<b>${escapeHtml(item.price)}</b>` : ''].filter(Boolean)
  return (
    (t.showName ? `<div class="n" style="font-size:${fs(7.5)}">${escapeHtml(item.name)}</div>` : '') +
    (meta.length ? `<div class="m" style="font-size:${fs(6.5)}">${meta.map((m) => `<span>${m}</span>`).join('')}</div>` : '') +
    `<div class="b">${svg}</div>`
  )
}

const baseCss = `
  * { box-sizing: border-box; }
  body { margin: 0; background: #fff; color: #000; font-family: 'Segoe UI', system-ui, sans-serif; }
  .lbl { overflow: hidden; display: flex; flex-direction: column; padding: 1.2mm 1.8mm; }
  .n { font-weight: 600; line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .m { display: flex; justify-content: space-between; gap: 2mm; line-height: 1.25; }
  .m b { white-space: nowrap; }
  .b { flex: 1; min-height: 0; display: flex; align-items: stretch; justify-content: center; margin-top: 0.6mm; }
  .b svg { width: 100%; height: 100%; }
`

/** Etiket yazıcısı için sayfa: sayfa boyutu = etiket, kenar 0, her etiket ayrı sayfa (rulo etiketlerde kayma ve boşa etiket olmaz). */
export function buildLabelPagesHtml(items: LabelItem[], t: LabelTemplate): string {
  const pages = items.map((item) =>
    `<div class="lbl" style="width:${t.widthMm}mm;height:${t.heightMm}mm;transform:translate(${t.offsetXmm}mm,${t.offsetYmm}mm);page-break-after:always;break-after:page">${labelInnerHtml(item, t)}</div>`,
  )
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Etiket</title><style>
    @page { size: ${t.widthMm}mm ${t.heightMm}mm; margin: 0; }
    html, body { width: ${t.widthMm}mm; }
    ${baseCss}
  </style></head><body>${pages.join('')}</body></html>`
}

/**
 * TSPL komutları (TSC uyumlu etiket yazıcıları; birçok Xprinter etiket modeli dahil — model doğrulanmadan varsayılmaz).
 * Türkçe karakterler yazıcının iç yazı tipinde bulunmayabilir; önce deneme etiketi basın.
 */
export function buildTspl(items: LabelItem[], t: LabelTemplate): Uint8Array {
  const dots = (mm: number) => Math.round((mm * t.dpi) / 25.4)
  const ascii = (s: string) => s.replace(/"/g, "'").replace(/[^\x20-\x7EçğıöşüÇĞİÖŞÜ]/g, '')
  const lines: string[] = [`SIZE ${t.widthMm} mm,${t.heightMm} mm`, `GAP ${t.gapMm} mm,0 mm`, 'DIRECTION 1', `REFERENCE ${dots(t.offsetXmm)},${dots(t.offsetYmm)}`, 'CODEPAGE 1254']
  for (const item of items) {
    const format = barcodeFormat(item.code)
    lines.push('CLS')
    let y = dots(1.2)
    if (t.showName) {
      lines.push(`TEXT ${dots(1.8)},${y},"2",0,1,1,"${ascii(item.name).slice(0, 32)}"`)
      y += dots(3)
    }
    if (t.showSku || (t.showPrice && item.price)) {
      lines.push(`TEXT ${dots(1.8)},${y},"1",0,1,1,"${ascii([t.showSku ? item.sku : '', t.showPrice ? item.price ?? '' : ''].filter(Boolean).join('  '))}"`)
      y += dots(2.6)
    }
    const height = Math.max(dots(6), dots(t.heightMm) - y - dots(t.showBarcodeText ? 4 : 1.5))
    const type = format === 'EAN13' ? 'EAN13' : format === 'EAN8' ? 'EAN8' : format === 'UPC' ? 'UPCA' : '128'
    lines.push(`BARCODE ${dots(1.8)},${y},"${type}",${height},${t.showBarcodeText ? 1 : 0},0,2,4,"${item.code}"`)
    lines.push('PRINT 1,1')
  }
  // Windows-1254 kodlama: Türkçe karakterler tek baytla gider (yazıcı destekliyorsa doğru basılır).
  const map: Record<string, number> = { ç: 0xe7, ğ: 0xf0, ı: 0xfd, ö: 0xf6, ş: 0xfe, ü: 0xfc, Ç: 0xc7, Ğ: 0xd0, İ: 0xdd, Ö: 0xd6, Ş: 0xde, Ü: 0xdc }
  const text = lines.join('\r\n') + '\r\n'
  return Uint8Array.from([...text].map((ch) => map[ch] ?? (ch.charCodeAt(0) < 128 ? ch.charCodeAt(0) : 0x3f)))
}

/** Tarayıcı yazdırması (masaüstü uygulaması dışında): görünmez çerçevede, yazdırma penceresinde etiket yazıcısı seçilir. */
function browserPrint(html: string): Promise<void> {
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe')
    Object.assign(iframe.style, { position: 'fixed', left: '-10000px', top: '0', width: '200mm', height: '200mm', border: '0' })
    iframe.onload = () => {
      const win = iframe.contentWindow
      if (!win) return resolve()
      win.addEventListener('afterprint', () => setTimeout(() => { iframe.remove(); resolve() }, 100))
      win.focus()
      win.print()
      setTimeout(() => { iframe.remove(); resolve() }, 60_000)
    }
    iframe.srcdoc = html
    document.body.appendChild(iframe)
  })
}

/**
 * Etiketleri basar. Masaüstünde Windows sürücüsü (ya da ham TSPL); tarayıcıda yazdırma penceresi.
 * Sonuç dürüsttür: "gönderildi" kâğıda basıldığı anlamına gelmez; kâğıt/şerit sorunu yazıcıda görülür.
 */
export async function printLabelItems(items: LabelItem[], t: LabelTemplate, config: Pick<LabelConfig, 'printerName' | 'mode'>): Promise<PrintOutcome> {
  if (items.length === 0) return { ok: false, sent: 0, message: 'Basılacak etiket yok.', mode: config.mode }
  if (!isDesktopApp()) {
    await browserPrint(buildLabelPagesHtml(items, t))
    return { ok: true, sent: items.length, mode: 'browser',
      message: 'Yazdırma penceresi açıldı. Tarayıcı, baskının yapılıp yapılmadığını bildiremez; etiketleri yazıcıda kontrol edin.' }
  }
  if (!config.printerName) return { ok: false, sent: 0, message: 'Önce yazıcıyı seçin.', mode: config.mode }
  if (config.mode === 'tspl') {
    const bytes = buildTspl(items, t)
    let binary = ''
    bytes.forEach((b) => { binary += String.fromCharCode(b) })
    const reply = await desktopRequest('raw.print', { printerName: config.printerName, base64: btoa(binary), documentName: `Altayli etiket (${items.length})` })
    return { ok: reply.ok, sent: reply.ok ? items.length : 0, mode: 'tspl', message: reply.message ?? '' }
  }
  const reply = await desktopRequest('labels.print', { html: buildLabelPagesHtml(items, t), widthMm: t.widthMm, heightMm: t.heightMm, printerName: config.printerName })
  return { ok: reply.ok, sent: reply.ok ? items.length : 0, mode: 'driver', message: reply.message ?? '' }
}

export async function listPrinters(): Promise<{ printers: string[]; defaultPrinter: string | null }> {
  if (!isDesktopApp()) return { printers: [], defaultPrinter: null }
  const reply = await desktopRequest('printers.list', {}, 15_000)
  return { printers: reply.printers ?? [], defaultPrinter: reply.defaultPrinter ?? null }
}

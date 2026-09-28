import { ean13Svg } from './ean13'

export interface BarcodeLabel {
  code: string
  title: string
  subtitle?: string | null
  price?: string | null
}

export type LabelSize = '50x30' | '40x25' | '58x40'

export const labelSizes: Record<LabelSize, { width: number; height: number; label: string }> = {
  '50x30': { width: 50, height: 30, label: '50 × 30 mm' },
  '40x25': { width: 40, height: 25, label: '40 × 25 mm' },
  '58x40': { width: 58, height: 40, label: '58 × 40 mm' },
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Etiket sayfasının HTML'i: her etiket ayrı kutu, A4 ya da etiket yazıcısında kesim çizgisiyle basılabilir. */
export function buildLabelsHtml(labels: BarcodeLabel[], options: { size: LabelSize; copies: number; cutLines: boolean }): string {
  const { width, height } = labelSizes[options.size]
  const small = options.size === '40x25'
  const items: string[] = []
  for (const label of labels) {
    const svg = ean13Svg(label.code) ?? `<div class="raw">${escapeHtml(label.code)}</div>`
    const html =
      `<div class="label">` +
      `<div class="t">${escapeHtml(label.title)}</div>` +
      `<div class="s"><span>${escapeHtml(label.subtitle ?? '')}</span>${label.price ? `<span class="p">${escapeHtml(label.price)}</span>` : ''}</div>` +
      `<div class="b">${svg}</div>` +
      `</div>`
    for (let i = 0; i < options.copies; i++) items.push(html)
  }

  return `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><title>Barkod etiketi</title>
<style>
  @page { margin: 5mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #000; background: #fff; }
  .sheet { display: flex; flex-wrap: wrap; gap: 2mm; }
  .label { width: ${width}mm; height: ${height}mm; padding: 1.5mm 2mm; display: flex; flex-direction: column; overflow: hidden;
    break-inside: avoid; page-break-inside: avoid; ${options.cutLines ? 'outline: 0.2mm dashed #999;' : ''} }
  .t { font-size: ${small ? 7 : 8}pt; font-weight: 600; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .s { display: flex; justify-content: space-between; gap: 2mm; font-size: ${small ? 6 : 7}pt; line-height: 1.3; color: #222; }
  .p { font-weight: 700; color: #000; white-space: nowrap; }
  .b { flex: 1; min-height: 0; display: flex; align-items: flex-end; justify-content: center; margin-top: 0.8mm; }
  .b svg { width: 100%; height: 100%; }
  .raw { font-family: ui-monospace, monospace; font-size: 9pt; }
</style></head>
<body><div class="sheet">${items.join('')}</div></body></html>`
}

/**
 * Etiketleri görünmez bir çerçevede yazdırır (açılır pencere engelleyicisine takılmaz, uygulama sayfası bozulmaz).
 */
export function printLabels(labels: BarcodeLabel[], options: { size: LabelSize; copies: number; cutLines: boolean }) {
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.tabIndex = -1
  // Ekran dışında ama gerçek boyutta: bazı tarayıcılar 0 boyutlu / gizli çerçeveyi boş sayfa olarak basar.
  Object.assign(iframe.style, { position: 'fixed', left: '-10000px', top: '0', width: '210mm', height: '297mm', border: '0' })

  let removed = false
  const cleanup = () => {
    if (removed) return
    removed = true
    iframe.remove()
  }

  iframe.onload = () => {
    const win = iframe.contentWindow
    if (!win) return cleanup()
    win.addEventListener('afterprint', () => setTimeout(cleanup, 100))
    win.focus()
    win.print()
    // afterprint olayını göndermeyen tarayıcılar için güvenlik temizliği.
    setTimeout(cleanup, 60_000)
  }
  iframe.srcdoc = buildLabelsHtml(labels, options)
  document.body.appendChild(iframe)
}

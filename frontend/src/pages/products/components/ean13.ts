/**
 * EAN-13 kodlaması (GS1): 95 modül = başlangıç koruması (101) + 6 sol hane (L/G desenleri, ilk haneye göre parite)
 * + orta koruma (01010) + 6 sağ hane (R deseni) + bitiş koruması (101). İlk hane çizgiye dönüşmez; sol hanelerin
 * L/G sırasını belirler. Sol sessiz bölge 11, sağ sessiz bölge 7 modüldür.
 */

const L_CODES = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
const G_CODES = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111']
const R_CODES = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100']

/** İlk haneye göre sol 6 hanenin parite düzeni (L = tek, G = çift). */
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']

const QUIET_LEFT = 11
const QUIET_RIGHT = 7
const TOTAL_MODULES = 95
const GUARD_MODULES = new Set([0, 1, 2, 45, 46, 47, 48, 49, 92, 93, 94])

/** 12 haneden kontrol hanesini hesaplar (soldan tek sıradakiler ×1, çift sıradakiler ×3). */
export function ean13CheckDigit(first12: string): number {
  let sum = 0
  for (let i = 0; i < 12; i++) {
    const digit = first12.charCodeAt(i) - 48
    sum += i % 2 === 0 ? digit : digit * 3
  }
  return (10 - (sum % 10)) % 10
}

export const isThirteenDigits = (code: string) => /^\d{13}$/.test(code.trim())

export function isValidEan13(code: string | null | undefined): boolean {
  if (!code) return false
  const clean = code.trim()
  return isThirteenDigits(clean) && ean13CheckDigit(clean.slice(0, 12)) === clean.charCodeAt(12) - 48
}

/** 95 karakterlik modül dizisi ('1' = siyah çizgi). Geçersiz kodda null. */
export function ean13Modules(code: string): string | null {
  const clean = code.trim()
  if (!isValidEan13(clean)) return null
  const digits = clean.split('').map(Number)
  const parity = PARITY[digits[0]]
  let modules = '101'
  for (let i = 1; i <= 6; i++) modules += (parity[i - 1] === 'L' ? L_CODES : G_CODES)[digits[i]]
  modules += '01010'
  for (let i = 7; i <= 12; i++) modules += R_CODES[digits[i]]
  modules += '101'
  return modules
}

export interface Ean13Bar { x: number; width: number; height: number }
export interface Ean13Digit { x: number; text: string }

export interface Ean13Geometry {
  width: number
  height: number
  top: number
  bars: Ean13Bar[]
  digits: Ean13Digit[]
  textY: number
  fontSize: number
}

/**
 * Çizim geometrisi (birim = 1 modül). Aynı veri hem ekrandaki React SVG'sinde hem de yazdırılan etikette kullanılır.
 * Koruma çizgileri, rakamların arasına uzanacak şekilde normal çizgilerden daha uzundur.
 */
export function ean13Geometry(code: string, showText = true): Ean13Geometry | null {
  const modules = ean13Modules(code)
  if (!modules) return null
  const top = 2
  const barHeight = showText ? 52 : 58
  const guardHeight = showText ? 57 : 58
  const fontSize = 9

  const bars: Ean13Bar[] = []
  let i = 0
  while (i < TOTAL_MODULES) {
    if (modules[i] !== '1') {
      i++
      continue
    }
    const start = i
    while (i < TOTAL_MODULES && modules[i] === '1') i++
    bars.push({ x: QUIET_LEFT + start, width: i - start, height: GUARD_MODULES.has(start) ? guardHeight : barHeight })
  }

  const clean = code.trim()
  const digits: Ean13Digit[] = [{ x: QUIET_LEFT - 5, text: clean[0] }]
  for (let d = 0; d < 6; d++) digits.push({ x: QUIET_LEFT + 3 + d * 7 + 3.5, text: clean[d + 1] })
  for (let d = 0; d < 6; d++) digits.push({ x: QUIET_LEFT + 50 + d * 7 + 3.5, text: clean[d + 7] })

  return {
    width: QUIET_LEFT + TOTAL_MODULES + QUIET_RIGHT,
    height: top + (showText ? barHeight + fontSize + 2 : guardHeight) + 1,
    top,
    bars,
    digits: showText ? digits : [],
    textY: top + barHeight + fontSize - 0.5,
    fontSize,
  }
}

const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * Yazdırma için bağımsız SVG metni. Barkod her temada siyah-beyaz çizilir: okuyucular koyu zemin üzerinde açık
 * çizgiyi okuyamaz, bu yüzden burada tema rengi değil sabit siyah/beyaz kullanılır.
 */
export function ean13Svg(code: string, showText = true): string | null {
  const g = ean13Geometry(code, showText)
  if (!g) return null
  const bars = g.bars.map((b) => `<rect x="${b.x}" y="${g.top}" width="${b.width}" height="${b.height}"/>`).join('')
  const text = g.digits
    .map((d) => `<text x="${d.x}" y="${g.textY}" text-anchor="middle">${escapeXml(d.text)}</text>`)
    .join('')
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${g.width} ${g.height}" shape-rendering="crispEdges" role="img" aria-label="EAN-13 ${escapeXml(code)}">` +
    `<rect width="${g.width}" height="${g.height}" fill="#fff"/>` +
    `<g fill="#000">${bars}</g>` +
    (text ? `<g fill="#000" font-family="ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace" font-size="${g.fontSize}">${text}</g>` : '') +
    `</svg>`
  )
}

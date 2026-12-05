import { BarcodeFormat } from '@zxing/library'

/** Kamerayla okunan ürün barkodu biçimleri: EAN-13, EAN-8, Code 128. */
export const PRODUCT_FORMATS = [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.CODE_128]

/** EAN-13 / EAN-8 kontrol hanesi doğrulaması (kameranın yanlış okumalarını eler). */
export function isValidEan(code: string): boolean {
  if (!/^\d{8}$|^\d{13}$/.test(code)) return false
  const digits = code.split('').map(Number)
  const check = digits.pop()!
  const sum = digits.reverse().reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10 === check
}

import { describe, expect, it } from 'vitest'
import { isValidEan } from '@/lib/barcode'
import { buildConnectionQr, parseConnectionQr, sanitize } from '@/lib/connection'
import { assetUrl, formatFingerprint, normalizeFingerprint, normalizeServerUrl, setApiBase } from '@/lib/platform'

const FP = 'AB12CD34EF56AB12CD34EF56AB12CD34EF56AB12CD34EF56AB12CD34EF56AB12'

describe('sunucu adresi', () => {
  it('https ekler, sondaki / ve yolu atar', () => {
    expect(normalizeServerUrl(' erp.ornek.com/ ')).toBe('https://erp.ornek.com')
    expect(normalizeServerUrl('https://192.168.1.20:5443/api')).toBe('https://192.168.1.20:5443')
  })
  it('http ve geçersiz adresleri reddeder', () => {
    expect(normalizeServerUrl('http://erp.ornek.com')).toBeNull()
    expect(normalizeServerUrl('')).toBeNull()
    expect(normalizeServerUrl('https://')).toBeNull()
  })
})

describe('sertifika parmak izi', () => {
  it('ayraçları atar, büyük harf yapar, 64 hane ister', () => {
    const spaced = formatFingerprint(FP).toLowerCase().replace(/ /g, ':')
    expect(normalizeFingerprint(spaced)).toBe(FP)
    expect(normalizeFingerprint('ABCD')).toBeNull()
    expect(formatFingerprint(FP).split(' ')).toHaveLength(16)
  })
})

describe('bağlantı QR kodu', () => {
  it('oluşturulan kod geri okunur', () => {
    const qr = buildConnectionQr({ remoteUrl: 'https://erp.ornek.com', lanUrls: ['https://192.168.1.20:5443'], fingerprint: FP })
    expect(qr.startsWith('altayli://baglan?')).toBe(true)
    expect(parseConnectionQr(qr)).toEqual({ remoteUrl: 'https://erp.ornek.com', lanUrls: ['https://192.168.1.20:5443'], fingerprint: FP })
  })
  it('parmak izi olmadan yerel ağ adresi kabul edilmez', () => {
    expect(sanitize({ lanUrls: ['https://192.168.1.20:5443'], fingerprint: null }).lanUrls).toEqual([])
    expect(parseConnectionQr('altayli://baglan?l=https%3A%2F%2F192.168.1.20%3A5443')).toBeNull()
  })
  it('yalnız uzak adres yeterli', () => {
    expect(parseConnectionQr(buildConnectionQr({ remoteUrl: 'https://erp.ornek.com' }))?.remoteUrl).toBe('https://erp.ornek.com')
  })
  it('başka QR kodları reddedilir', () => {
    expect(parseConnectionQr('https://ornek.com')).toBeNull()
    expect(parseConnectionQr('rastgele metin')).toBeNull()
    expect(parseConnectionQr('altayli://baglan?r=http%3A%2F%2Ferp.ornek.com')).toBeNull()
  })
})

describe('EAN kontrol hanesi', () => {
  it('geçerli EAN-13 ve EAN-8', () => {
    expect(isValidEan('4006381333931')).toBe(true)
    expect(isValidEan('96385074')).toBe(true)
  })
  it('hatalı kontrol hanesi ve uzunluk', () => {
    expect(isValidEan('4006381333932')).toBe(false)
    expect(isValidEan('96385075')).toBe(false)
    expect(isValidEan('12345')).toBe(false)
  })
})

describe('dosya adresi', () => {
  it('uygulamada sunucu adresi eklenir', () => {
    setApiBase('https://192.168.1.20:5443/')
    expect(assetUrl('/uploads/a.webp')).toBe('https://192.168.1.20:5443/uploads/a.webp')
    expect(assetUrl('https://cdn.ornek.com/a.webp')).toBe('https://cdn.ornek.com/a.webp')
    expect(assetUrl(null)).toBeUndefined()
    setApiBase('')
    expect(assetUrl('/uploads/a.webp')).toBe('/uploads/a.webp')
  })
})

import { describe, expect, it } from 'vitest'
import { phoneInstallLink } from '@/lib/pwa-install'

describe('telefona yükleme bağlantısı', () => {
  it('https adresinden bağlantı üretir; sondaki / ve yol temizlenir', () => {
    expect(phoneInstallLink('https://dukkan.tail1234.ts.net')).toBe('https://dukkan.tail1234.ts.net/telefona-yukle')
    expect(phoneInstallLink('  https://dukkan.tail1234.ts.net/ ')).toBe('https://dukkan.tail1234.ts.net/telefona-yukle')
    expect(phoneInstallLink('https://dukkan.tail1234.ts.net/portal?x=1')).toBe('https://dukkan.tail1234.ts.net/telefona-yukle')
    expect(phoneInstallLink('https://altayli.example.com:8443')).toBe('https://altayli.example.com:8443/telefona-yukle')
  })

  it('güvenli olmayan ya da eksik adreste bağlantı üretmez', () => {
    expect(phoneInstallLink('http://192.168.1.20:5095')).toBeNull()
    expect(phoneInstallLink('dukkan.tail1234.ts.net')).toBeNull()
    expect(phoneInstallLink('')).toBeNull()
    expect(phoneInstallLink('https://')).toBeNull()
  })
})

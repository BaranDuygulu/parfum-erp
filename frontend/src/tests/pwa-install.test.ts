import { describe, expect, it } from 'vitest'
import { phoneInstallLink } from '@/lib/pwa-install'

describe('telefona yükleme bağlantısı', () => {
  it('https adresinden bağlantı üretir; sondaki / ve yol temizlenir', () => {
    expect(phoneInstallLink('https://erp.dukkan.example.com')).toBe('https://erp.dukkan.example.com/telefona-yukle')
    expect(phoneInstallLink('  https://erp.dukkan.example.com/ ')).toBe('https://erp.dukkan.example.com/telefona-yukle')
    expect(phoneInstallLink('https://erp.dukkan.example.com/portal?x=1')).toBe('https://erp.dukkan.example.com/telefona-yukle')
    expect(phoneInstallLink('https://altayli.example.com:8443')).toBe('https://altayli.example.com:8443/telefona-yukle')
  })

  it('güvenli olmayan ya da eksik adreste bağlantı üretmez', () => {
    expect(phoneInstallLink('http://192.168.1.20:5095')).toBeNull()
    expect(phoneInstallLink('erp.dukkan.example.com')).toBeNull()
    expect(phoneInstallLink('')).toBeNull()
    expect(phoneInstallLink('https://')).toBeNull()
  })
})

import { App } from '@capacitor/app'
import { useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { assetUrl, isNativeApp } from '@/lib/platform'
import { mobileApi } from '@/services'

/**
 * Android uygulaması: sunucudaki APK sürümü telefondakinden yeniyse güncelleme bağlantısı gösterir.
 * Kurulum kullanıcı onayıyla Android'in kendi ekranında yapılır (sessiz güncelleme yoktur).
 */
export function AppUpdateNotice() {
  const native = isNativeApp()
  const installed = useQuery({
    queryKey: ['mobile', 'installed-build'],
    queryFn: async () => Number((await App.getInfo()).build) || 0,
    enabled: native,
    staleTime: Infinity,
  })
  const info = useQuery({ queryKey: ['mobile', 'info'], queryFn: mobileApi.info, enabled: native, staleTime: 10 * 60_000, retry: false })
  const apk = info.data?.apk
  if (!native || !apk || !installed.data || apk.versionCode <= installed.data) return null
  return (
    <div className="flex items-center gap-3 rounded-xl border border-gold/50 bg-gold-soft p-4">
      <Download className="size-5 shrink-0 text-gold" />
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-semibold">Yeni sürüm: {apk.versionName}</div>
        <div className="text-xs text-muted-foreground">İndirip açın; Android güncellemeyi onayınızla kurar. Verileriniz silinmez.</div>
      </div>
      <Button asChild size="sm"><a href={info.data?.publicUrl ? `${info.data.publicUrl}${apk.url}` : assetUrl(apk.url)} target="_blank" rel="noreferrer">İndir</a></Button>
    </div>
  )
}

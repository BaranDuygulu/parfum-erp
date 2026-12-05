/** Android uygulaması açılırken (sunucu adresi seçilirken) gösterilen ekran. */
export function NativeBootScreen() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 bg-[#030912] text-white">
      <img src="/brand/altayli-amblem.png" alt="" className="size-20 rounded-2xl" />
      <div className="text-sm opacity-80">Sunucuya bağlanılıyor…</div>
    </div>
  )
}

import { useEffect, useEffectEvent, useState, useSyncExternalStore } from 'react'

/** Arama kutuları için gecikmeli değer (varsayılan 300 ms). */
export function useDebounce<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delay)
    return () => window.clearTimeout(id)
  }, [value, delay])
  return debounced
}

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (callback) => {
      const mql = window.matchMedia(query)
      mql.addEventListener('change', callback)
      return () => mql.removeEventListener('change', callback)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}

/** md (768px) altı mobil kabul edilir. */
export const useIsMobile = () => !useMediaQuery('(min-width: 768px)')

export function usePageTitle(title: string) {
  useEffect(() => {
    const previous = document.title
    document.title = `${title} · Altaylı Parfüme`
    return () => {
      document.title = previous
    }
  }, [title])
}

type HotkeyHandler = (event: KeyboardEvent) => void

/**
 * Klavye kısayolu. combo: "F1", "ctrl+k", "Escape". Yazı alanındayken (input/textarea) F-tuşları ve ctrl
 * kombinasyonları yine çalışır; tek harf kısayollar çalışmaz.
 */
export function useHotkey(combo: string, handler: HotkeyHandler, enabled = true) {
  // Dinleyici yeniden bağlanmadan her zaman en güncel işleyiciyi çağırır.
  const onHotkey = useEffectEvent(handler)

  useEffect(() => {
    if (!enabled) return
    const parts = combo.toLowerCase().split('+')
    const key = parts.pop()!
    const wantCtrl = parts.includes('ctrl') || parts.includes('mod')
    const wantShift = parts.includes('shift')
    const wantAlt = parts.includes('alt')

    const listener = (event: KeyboardEvent) => {
      const eventKey = event.key.toLowerCase()
      const ctrl = event.ctrlKey || event.metaKey
      if (eventKey !== key || ctrl !== wantCtrl || event.shiftKey !== wantShift || event.altKey !== wantAlt) return
      const target = event.target as HTMLElement | null
      const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      const isFunctionKey = /^f\d{1,2}$/.test(key)
      if (typing && !wantCtrl && !isFunctionKey) return
      event.preventDefault()
      onHotkey(event)
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [combo, enabled])
}

/** Tarayıcı depolaması: yalnızca kullanıcı tercihleri için (tema, seçili depo, daraltılmış menü). */
export function useLocalStorage<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = window.localStorage.getItem(key)
      return raw === null ? initial : (JSON.parse(raw) as T)
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value))
    } catch {
      /* gizli pencere vb. — tercih kaydedilemezse sorun değil */
    }
  }, [key, value])
  return [value, setValue] as const
}

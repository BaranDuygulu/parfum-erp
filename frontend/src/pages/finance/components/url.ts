import { useCallback } from 'react'
import { useSearchParams } from 'react-router'

/**
 * Birden çok URL filtresini tek seferde günceller (ardışık setFilter çağrıları birbirini ezebilir).
 * Boş/null değerler parametreyi siler; sayfa 1'e döner.
 */
export function useSetParams() {
  const [, setParams] = useSearchParams()
  return useCallback(
    (changes: Record<string, string | number | null | undefined>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const [key, value] of Object.entries(changes)) {
            if (value === null || value === undefined || value === '') next.delete(key)
            else next.set(key, String(value))
          }
          next.delete('page')
          return next
        },
        { replace: true },
      )
    },
    [setParams],
  )
}

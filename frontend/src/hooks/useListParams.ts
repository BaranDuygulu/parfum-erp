import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router'

/**
 * Liste durumunu (sayfa, arama, sıralama, filtreler) URL'de tutar: geri dönünce liste aynı yerde kalır,
 * bağlantı paylaşılabilir. Filtre değerleri string'dir; sayıya çevirmek sayfanın işidir.
 */
export function useListParams(defaults: { pageSize?: number; sortBy?: string; desc?: boolean } = {}) {
  const [params, setParams] = useSearchParams()

  const page = Number(params.get('page') ?? 1) || 1
  const pageSize = Number(params.get('pageSize') ?? defaults.pageSize ?? 25) || 25
  const search = params.get('search') ?? ''
  const sortBy = params.get('sortBy') ?? defaults.sortBy
  const desc = params.has('desc') ? params.get('desc') === 'true' : defaults.desc ?? false

  const update = useCallback(
    (changes: Record<string, string | number | boolean | null | undefined>, resetPage = true) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const [key, value] of Object.entries(changes)) {
            if (value === null || value === undefined || value === '' || value === false) next.delete(key)
            else next.set(key, String(value))
          }
          if (resetPage && !('page' in changes)) next.delete('page')
          return next
        },
        { replace: true },
      )
    },
    [setParams],
  )

  const get = useCallback((key: string) => params.get(key) ?? undefined, [params])
  const getNumber = useCallback((key: string) => {
    const value = params.get(key)
    return value ? Number(value) : undefined
  }, [params])

  return useMemo(
    () => ({
      page,
      pageSize,
      search,
      sortBy,
      desc,
      get,
      getNumber,
      setPage: (p: number) => update({ page: p }, false),
      setPageSize: (s: number) => update({ pageSize: s }),
      setSearch: (s: string) => update({ search: s }),
      setSort: (key: string, d: boolean) => update({ sortBy: key, desc: d }),
      setFilter: (key: string, value: string | number | boolean | null | undefined) => update({ [key]: value }),
      query: { page, pageSize, search: search || undefined, sortBy, desc },
    }),
    [page, pageSize, search, sortBy, desc, get, getNumber, update],
  )
}

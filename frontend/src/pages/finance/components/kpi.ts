import { useCallback } from 'react'
import { useIsMobile } from '@/hooks'
import { formatMoney } from '@/lib/format'

/**
 * KPI kartı tutarı: kuruşsuz; telefonda (2 sütunlu KPI ızgarası dar olduğundan) 1 milyon ve üzeri tutarlar kısaltılır
 * (₺1,9 Mn). Kesin tutar ilgili tabloda / tooltip'te görünür.
 */
export function useKpiMoney() {
  const isMobile = useIsMobile()
  return useCallback(
    (value: number | null | undefined) =>
      value !== null && value !== undefined && isMobile && Math.abs(value) >= 1_000_000
        ? formatMoney(value, { compact: true })
        : formatMoney(value, { whole: true }),
    [isMobile],
  )
}

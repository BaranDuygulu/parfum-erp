import { describe, expect, it } from 'vitest'
import { allNavItems, navDescriptions } from '@/components/layout/nav'

describe('sayfa rehberi', () => {
  it('menüdeki her sayfanın dolu bir açıklaması vardır', () => {
    const missing = allNavItems.filter((item) => !navDescriptions[item.to]?.trim()).map((item) => item.to)
    expect(missing).toEqual([])
  })
})

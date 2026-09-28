import { useCallback, useEffect, useMemo, useReducer } from 'react'
import type { VariantLookup } from '@/types'
import { calculateRetail, type CalcResult } from './pos-math'

export interface CartCustomer {
  id: number
  name: string
  phone: string | null
  balance: number | null
  priceListName: string | null
}

export interface CartLine {
  key: string
  variant: VariantLookup
  quantity: number
  /** Sunucunun bu müşteri için verdiği perakende fiyatı (KDV dahil). */
  listPrice: number
  priceSource: string
  /** Yetkili kullanıcının elle girdiği fiyat; null ise liste fiyatı. */
  overridePrice: number | null
  discountPercent: number
  isGift: boolean
}

export interface CartState {
  lines: CartLine[]
  customer: CartCustomer | null
  discountMode: 'amount' | 'percent'
  discountValue: number
  notes: string
}

export interface ParkedCart {
  id: string
  parkedAt: string
  label: string
  cart: CartState
}

const emptyCart: CartState = { lines: [], customer: null, discountMode: 'percent', discountValue: 0, notes: '' }

type Action =
  | { type: 'add'; variant: VariantLookup; quantity: number }
  | { type: 'setQuantity'; key: string; quantity: number }
  | { type: 'update'; key: string; changes: Partial<Pick<CartLine, 'overridePrice' | 'discountPercent' | 'isGift'>> }
  | { type: 'remove'; key: string }
  | { type: 'setCustomer'; customer: CartCustomer | null }
  | { type: 'setDiscount'; mode: 'amount' | 'percent'; value: number }
  | { type: 'setNotes'; notes: string }
  | { type: 'applyPrices'; prices: Map<number, { price: number; source: string }> }
  | { type: 'refreshVariant'; variant: VariantLookup }
  | { type: 'replace'; cart: CartState }
  | { type: 'clear' }

function reducer(state: CartState, action: Action): CartState {
  switch (action.type) {
    case 'add': {
      const existing = state.lines.find((l) => l.variant.id === action.variant.id && !l.isGift)
      if (existing) {
        return {
          ...state,
          lines: state.lines.map((l) => (l === existing ? { ...l, quantity: l.quantity + action.quantity, variant: action.variant } : l)),
        }
      }
      const line: CartLine = {
        key: `${action.variant.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        variant: action.variant,
        quantity: action.quantity,
        listPrice: action.variant.retailPrice,
        priceSource: 'Etiket fiyatı',
        overridePrice: null,
        discountPercent: 0,
        isGift: false,
      }
      return { ...state, lines: [...state.lines, line] }
    }
    case 'setQuantity':
      if (action.quantity <= 0) return { ...state, lines: state.lines.filter((l) => l.key !== action.key) }
      return { ...state, lines: state.lines.map((l) => (l.key === action.key ? { ...l, quantity: Math.floor(action.quantity) } : l)) }
    case 'update':
      return { ...state, lines: state.lines.map((l) => (l.key === action.key ? { ...l, ...action.changes } : l)) }
    case 'remove':
      return { ...state, lines: state.lines.filter((l) => l.key !== action.key) }
    case 'setCustomer':
      return { ...state, customer: action.customer }
    case 'setDiscount':
      return { ...state, discountMode: action.mode, discountValue: Math.max(0, action.value) }
    case 'setNotes':
      return { ...state, notes: action.notes }
    case 'applyPrices': {
      let changed = false
      const lines = state.lines.map((l) => {
        const p = action.prices.get(l.variant.id)
        if (!p || (p.price === l.listPrice && p.source === l.priceSource)) return l
        changed = true
        return { ...l, listPrice: p.price, priceSource: p.source }
      })
      return changed ? { ...state, lines } : state
    }
    case 'refreshVariant':
      return { ...state, lines: state.lines.map((l) => (l.variant.id === action.variant.id ? { ...l, variant: action.variant } : l)) }
    case 'replace':
      return action.cart
    case 'clear':
      return emptyCart
  }
}

const CART_KEY = 'perp.pos.cart'
const PARKED_KEY = 'perp.pos.parked'

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Depolama kapalıysa (gizli pencere vb.) sepet yalnızca bellekte tutulur.
  }
}

export function unitPriceOf(line: CartLine) {
  return line.overridePrice ?? line.listPrice
}

/**
 * POS sepeti: sayfa yenilense de kaybolmasın diye tarayıcıda saklanır (yalnız bu cihaz). Bekletilen sepetler de aynı şekilde.
 */
export function usePosCart() {
  const [cart, dispatch] = useReducer(reducer, undefined, () => {
    const saved = readJson<CartState | null>(CART_KEY, null)
    return saved && Array.isArray(saved.lines) ? { ...emptyCart, ...saved } : emptyCart
  })
  const [parked, setParkedState] = useReducer((_: ParkedCart[], next: ParkedCart[]) => next, undefined, () => readJson<ParkedCart[]>(PARKED_KEY, []))

  useEffect(() => writeJson(CART_KEY, cart), [cart])

  const setParked = useCallback((next: ParkedCart[]) => {
    setParkedState(next)
    writeJson(PARKED_KEY, next)
  }, [])

  const totals: CalcResult = useMemo(
    () =>
      calculateRetail(
        cart.lines.map((l) => ({
          quantity: l.quantity,
          unitPrice: unitPriceOf(l),
          discountPercent: l.isGift ? 100 : l.discountPercent,
          vatRate: l.variant.vatRate,
        })),
        cart.discountMode === 'amount' ? cart.discountValue : 0,
        cart.discountMode === 'percent' ? cart.discountValue : 0,
      ),
    [cart],
  )

  const itemCount = cart.lines.reduce((s, l) => s + l.quantity, 0)

  const park = useCallback(() => {
    if (cart.lines.length === 0) return false
    const label = cart.customer?.name ?? `${cart.lines.length} kalem · ${cart.lines[0].variant.productName}`
    setParked([{ id: crypto.randomUUID(), parkedAt: new Date().toISOString(), label, cart }, ...parked].slice(0, 10))
    dispatch({ type: 'clear' })
    return true
  }, [cart, parked, setParked])

  const restore = useCallback(
    (id: string) => {
      const target = parked.find((p) => p.id === id)
      if (!target) return
      const rest = parked.filter((p) => p.id !== id)
      // Mevcut sepet doluysa onu beklemeye al, seçileni aç.
      if (cart.lines.length > 0) {
        const label = cart.customer?.name ?? `${cart.lines.length} kalem · ${cart.lines[0].variant.productName}`
        rest.unshift({ id: crypto.randomUUID(), parkedAt: new Date().toISOString(), label, cart })
      }
      setParked(rest.slice(0, 10))
      dispatch({ type: 'replace', cart: target.cart })
    },
    [cart, parked, setParked],
  )

  const discardParked = useCallback((id: string) => setParked(parked.filter((p) => p.id !== id)), [parked, setParked])

  return { cart, dispatch, totals, itemCount, parked, park, restore, discardParked }
}

export type PosCart = ReturnType<typeof usePosCart>

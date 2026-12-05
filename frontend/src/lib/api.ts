/**
 * API istemcisi. Tüm istekler /api altındadır (geliştirmede Vite proxy, üretimde nginx aynı origin'e yönlendirir).
 * - Erişim anahtarı (JWT) yalnızca bellekte tutulur; yenileme anahtarı httpOnly çerezdedir.
 * - 401 alınırsa bir kez sessizce yenileme denenir, olmazsa oturum kapatılır.
 * - Hatalar Türkçe mesajlı ApiError olarak fırlatılır; teknik ayrıntı kullanıcıya gösterilmez.
 * - Android uygulamasında istekler seçilen sunucu adresine (yerel ağ / uzak) gider: getApiBase().
 */

import { getApiBase, isNativeApp } from '@/lib/platform'

export interface ProblemDetails {
  title?: string
  status?: number
  code?: string
  traceId?: string
  errors?: Record<string, string[]>
  shortages?: { itemName: string; required: number; available: number; unit: string; missing: number }[]
}

export class ApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly errors?: Record<string, string[]>
  readonly shortages?: ProblemDetails['shortages']
  readonly traceId?: string

  constructor(status: number, problem: ProblemDetails, fallback: string) {
    super(problem.title || fallback)
    this.name = 'ApiError'
    this.status = status
    this.code = problem.code
    this.errors = problem.errors
    this.shortages = problem.shortages
    this.traceId = problem.traceId
  }
}

export const GENERIC_ERROR = 'İşlem sırasında bir hata oluştu. Lütfen tekrar deneyin.'
const NETWORK_ERROR = 'Sunucuya ulaşılamıyor. Bağlantınızı kontrol edip tekrar deneyin.'

let accessToken: string | null = null
let refreshing: Promise<boolean> | null = null
let refreshHandler: (() => Promise<boolean>) | null = null
let unauthorizedHandler: (() => void) | null = null

export function setAccessToken(token: string | null) {
  accessToken = token
}

export function configureAuthHandlers(options: { refresh: () => Promise<boolean>; onUnauthorized: () => void }) {
  refreshHandler = options.refresh
  unauthorizedHandler = options.onUnauthorized
}

export type QueryValue = string | number | boolean | null | undefined | Array<string | number>
export type QueryParams = Record<string, QueryValue>

export function buildQuery(params?: QueryParams): string {
  if (!params) return ''
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    if (Array.isArray(value)) value.forEach((v) => search.append(key, String(v)))
    else search.append(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

interface RequestOptions {
  body?: unknown
  query?: QueryParams
  signal?: AbortSignal
  /** Yanıt gövdesini okumadan Response döndür (dosya indirme). */
  raw?: boolean
  /** Oturum uç noktaları kendi 401'ini yönetir. */
  skipAuthRetry?: boolean
}

async function request<T>(method: string, path: string, options: RequestOptions = {}, retried = false): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  let body: BodyInit | undefined
  if (options.body instanceof FormData) {
    body = options.body
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(options.body)
  }
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`

  let response: Response
  try {
    response = await fetch(`${getApiBase()}/api${path}${buildQuery(options.query)}`, {
      method,
      headers,
      body,
      signal: options.signal,
      // Android uygulaması çerez kullanmaz (yenileme anahtarı gövdede); web'de httpOnly yenileme çerezi gönderilir.
      credentials: isNativeApp() ? 'omit' : 'include',
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError(0, {}, NETWORK_ERROR)
  }

  if (response.status === 401 && !options.skipAuthRetry && !retried && refreshHandler) {
    refreshing ??= refreshHandler().finally(() => {
      refreshing = null
    })
    if (await refreshing) return request<T>(method, path, options, true)
    unauthorizedHandler?.()
  }

  if (!response.ok) {
    let problem: ProblemDetails = {}
    try {
      problem = (await response.json()) as ProblemDetails
    } catch {
      /* gövde JSON değil */
    }
    const fallback =
      response.status === 403
        ? 'Bu işlem için yetkiniz bulunmuyor.'
        : response.status === 404
          ? 'Kayıt bulunamadı.'
          : response.status === 429
            ? 'Çok fazla istek gönderildi. Lütfen biraz bekleyin.'
            : GENERIC_ERROR
    // 5xx durumunda sunucu zaten genel Türkçe mesaj döner; yine de teknik metni gösterme.
    if (response.status >= 500) problem = { ...problem, title: problem.title?.startsWith('İşlem') ? problem.title : GENERIC_ERROR }
    throw new ApiError(response.status, problem, fallback)
  }

  if (options.raw) return response as unknown as T
  if (response.status === 204) return undefined as T
  const text = await response.text()
  return (text ? JSON.parse(text) : undefined) as T
}

export const api = {
  get: <T>(path: string, query?: QueryParams, signal?: AbortSignal) => request<T>('GET', path, { query, signal }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'body'>) => request<T>('POST', path, { ...options, body }),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, { body }),
  delete: <T = void>(path: string) => request<T>('DELETE', path),
  upload: <T>(path: string, file: File, field = 'file') => {
    const form = new FormData()
    form.append(field, file)
    return request<T>('POST', path, { body: form })
  },
  /** Dosyayı indirir (Excel/PDF). */
  async download(path: string, query?: QueryParams, fallbackName = 'rapor') {
    const response = await request<Response>('GET', path, { query, raw: true })
    const blob = await response.blob()
    const disposition = response.headers.get('content-disposition') ?? ''
    const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition)
    const name = match ? decodeURIComponent(match[1]) : fallbackName
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  },
  /** Oturum uç noktaları (401'de yenileme denenmez). */
  auth: <T>(path: string, body?: unknown) => request<T>('POST', path, { body, skipAuthRetry: true }),
}

/** Hata nesnesinden kullanıcıya gösterilecek mesaj. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error && error.name === 'ZodError') return 'Girilen bilgileri kontrol edin.'
  return GENERIC_ERROR
}

/**
 * Masaüstü uygulaması (WebView2) köprüsü. Tarayıcıda çalışırken yoktur; o zaman tarayıcı yazdırması kullanılır.
 * İstek: window.chrome.webview.postMessage(JSON) → yanıt: aynı requestId ile "message" olayı.
 */
interface WebViewBridge {
  postMessage: (message: string) => void
  addEventListener: (type: 'message', listener: (event: { data: unknown }) => void) => void
  removeEventListener: (type: 'message', listener: (event: { data: unknown }) => void) => void
}

function bridge(): WebViewBridge | null {
  const w = window as unknown as { chrome?: { webview?: WebViewBridge } }
  return w.chrome?.webview ?? null
}

export const isDesktopApp = () => bridge() !== null

export interface BridgeReply { requestId: string; type: string; ok: boolean; message?: string; status?: string; printers?: string[]; defaultPrinter?: string }

export function desktopRequest(type: string, payload: Record<string, unknown> = {}, timeoutMs = 120_000): Promise<BridgeReply> {
  const webview = bridge()
  if (!webview) return Promise.reject(new Error('Bu işlem yalnız Altaylı Parfüme masaüstü uygulamasında yapılabilir.'))
  const requestId = crypto.randomUUID()
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      webview.removeEventListener('message', onMessage)
      reject(new Error('Masaüstü uygulaması yanıt vermedi.'))
    }, timeoutMs)
    function onMessage(event: { data: unknown }) {
      const data = (typeof event.data === 'string' ? JSON.parse(event.data) : event.data) as BridgeReply
      if (data?.requestId !== requestId) return
      window.clearTimeout(timer)
      webview!.removeEventListener('message', onMessage)
      resolve(data)
    }
    webview.addEventListener('message', onMessage)
    webview.postMessage(JSON.stringify({ ...payload, type, requestId }))
  })
}

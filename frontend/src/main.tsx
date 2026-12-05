import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { router } from '@/app/router'
import { ConfirmProvider } from '@/components/forms/confirm'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider } from '@/lib/auth'
import { queryClient } from '@/lib/query'
import { ThemeProvider } from '@/lib/theme'
import { captureInstallPrompt } from '@/lib/pwa-install'
import { initConnection } from '@/lib/connection'
import { isNativeApp } from '@/lib/platform'
import { NativeBootScreen } from '@/components/mobile/NativeBootScreen'
import './index.css'

// Chrome'un "uygulamayı yükle" olayı sayfa açılır açılmaz gelir; "Telefona yükle" sayfası için şimdiden yakalanır.
captureInstallPrompt()

const root = createRoot(document.getElementById('root')!)

// Android uygulaması: oturum geri yüklenmeden önce sunucu adresi (mağaza ağı / uzak) seçilir.
if (isNativeApp()) {
  document.documentElement.classList.add('native-app')
  root.render(<NativeBootScreen />)
  void initConnection()
    .catch(() => {})
    .finally(() => renderApp())
} else {
  renderApp()
}

function renderApp() {
  root.render(
  <StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TooltipProvider delayDuration={200}>
            <ConfirmProvider>
              <RouterProvider router={router} />
              <Toaster position="top-right" richColors closeButton />
            </ConfirmProvider>
          </TooltipProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
  )
}

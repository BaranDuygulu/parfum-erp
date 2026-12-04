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
import './index.css'

// Chrome'un "uygulamayı yükle" olayı sayfa açılır açılmaz gelir; "Telefona yükle" sayfası için şimdiden yakalanır.
captureInstallPrompt()

createRoot(document.getElementById('root')!).render(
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

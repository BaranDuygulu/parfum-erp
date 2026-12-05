import type { CapacitorConfig } from '@capacitor/cli'

/**
 * Altaylı Parfüme Android uygulaması. Arayüz uygulamanın içinde gelir (https://localhost); veriler kullanıcının
 * bağlandığı sunucudan (mağaza ağı https://<ip>:5443 ya da Cloudflare uzak adresi) API ile alınır.
 */
const config: CapacitorConfig = {
  appId: 'com.altayliparfume.erp',
  appName: 'Altaylı Parfüme',
  webDir: 'dist',
  android: {
    // Yalnız https: düz http trafiğine izin verilmez.
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  server: {
    androidScheme: 'https',
    hostname: 'localhost',
    cleartext: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 800,
      backgroundColor: '#030912',
      showSpinner: false,
    },
  },
}

export default config

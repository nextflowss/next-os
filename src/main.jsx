import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '@/App.jsx'
import '@/index.css'
import { configureAppInstallManifest } from '@/lib/portal-pwa'

configureAppInstallManifest()

if (window.matchMedia?.('(display-mode: standalone)').matches && window.location.pathname === '/') {
  window.history.replaceState({}, '', '/entrar')
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch(() => {})
  })
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <App />
)

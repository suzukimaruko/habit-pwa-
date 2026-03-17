import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './habit.css'

// PWA Service Worker 登録
import { registerSW } from 'virtual:pwa-register'
registerSW({ immediate: true })

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)

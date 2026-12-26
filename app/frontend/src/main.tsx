import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import { keepAppFresh } from './update'
import '@excalidraw/excalidraw/index.css'
import '@fontsource-variable/figtree'
import './look.css'
import './notebook.css'
import './panels.css'

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Root element not found')
}

keepAppFresh()
ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)

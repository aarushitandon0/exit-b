import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { TYPE } from './game/constants.js'
import './index.css'

// Readability scale: expose the TYPE tokens from constants.js as CSS variables
// (--fs-caption, --fs-label, --fs-body, --fs-heading, --fs-title, ...) so all
// game UI CSS can use them and they can be tuned in one place.
for (const [key, value] of Object.entries(TYPE)) {
  const name = key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)
  document.documentElement.style.setProperty(`--fs-${name}`, value)
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

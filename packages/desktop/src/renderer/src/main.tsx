import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/index.css'
import { initSelectInteractions } from './core/select'
import { initEscapeInteractions } from './core/escape'
import ErrorBoundary from './components/common/ErrorBoundary'
import ConfirmProvider from './components/common/ConfirmProvider'
import App from './App'

initSelectInteractions()
initEscapeInteractions()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <ConfirmProvider>
        <App />
      </ConfirmProvider>
    </ErrorBoundary>
  </StrictMode>
)

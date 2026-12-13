import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { createQueryClient } from '@/lib/queryClient'
import { Toaster } from 'react-hot-toast'
import { motion, AnimatePresence } from 'framer-motion'

import { BottomNav } from '@/components/shared/BottomNav'
import { ProtectedRoute } from '@/components/shared'
import ConsentModal from '@/components/ConsentModal'
import { SincronizadorSeries, IndicadorPendientes } from '@/components/shared/SeriesPendientes'
import { ProveedorConsultas } from '@/components/shared/ProveedorConsultas'
import { IndicadorSinConexion } from '@/components/shared/IndicadorSinConexion'
import { FondoBarraEstado } from '@/components/shared/FondoBarraEstado'
import { useConsentStore } from '@/lib/stores/consentStore'
import { useAuthStore } from '@/lib/stores/authStore'

import AuthPage        from '@/pages/AuthPage'
import HomePage        from '@/pages/HomePage'
import RutinasPage     from '@/pages/RutinasPage'
import RutinaDetailPage from '@/pages/RutinaDetailPage'
import EjercicioPage   from '@/pages/EjercicioPage'
import MesocicloPage   from '@/pages/MesocicloPage'
import PerfilPage      from '@/pages/PerfilPage'
import PrivacyPage     from '@/pages/PrivacyPage'
import TermsPage       from '@/pages/TermsPage'
import LegalPage       from '@/pages/LegalPage'
import { PrecargaSinConexion } from '@/components/shared/PrecargaSinConexion'

const queryClient = createQueryClient()

function AppLayout() {
  const location       = useLocation()
  const isAuth         = location.pathname === '/auth'
  const isPublicLegal  = location.pathname === '/privacy' || location.pathname === '/terms'
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const acceptedTerms  = useConsentStore((s) => s.acceptedTerms)

  // Mostrar ConsentModal solo para usuarios autenticados que no han aceptado aún
  // No mostrar en /auth ni en páginas legales públicas (el usuario puede revisarlas antes de aceptar)
  const showConsent = isAuthenticated && !acceptedTerms && !isAuth && !isPublicLegal

  return (
    <>
      <AnimatePresence mode="wait">
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.2 }}
        >
          <Routes location={location}>
            {/* Rutas públicas — accesibles sin autenticación */}
            <Route path="/auth"    element={<AuthPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/terms"   element={<TermsPage />} />

            {/* Rutas protegidas */}
            <Route path="/"              element={<ProtectedRoute><HomePage /></ProtectedRoute>} />
            <Route path="/mesociclo"     element={<ProtectedRoute><MesocicloPage /></ProtectedRoute>} />
            <Route path="/rutinas"       element={<ProtectedRoute><RutinasPage /></ProtectedRoute>} />
            <Route path="/rutinas/:id"   element={<ProtectedRoute><RutinaDetailPage /></ProtectedRoute>} />
            <Route path="/ejercicio/:id" element={<ProtectedRoute><EjercicioPage /></ProtectedRoute>} />
            <Route path="/perfil"        element={<ProtectedRoute><PerfilPage /></ProtectedRoute>} />
            <Route path="/legal"         element={<ProtectedRoute><LegalPage /></ProtectedRoute>} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </motion.div>
      </AnimatePresence>

      {/* BottomNav — no en /auth ni en páginas legales públicas */}
      {!isAuth && !isPublicLegal && <BottomNav />}

      {/* «Sin conexión · datos de hace X» */}
      {!isAuth && !isPublicLegal && isAuthenticated && <IndicadorSinConexion />}

      {/* Series guardadas en el teléfono pendientes de llegar al servidor */}
      <SincronizadorSeries />
      {/* «La última vez» de todos los ejercicios en el teléfono, para usar la app sin red */}
      {isAuthenticated && <PrecargaSinConexion />}
      <IndicadorPendientes />

      {/* Modal de consentimiento legal obligatorio */}
      {showConsent && <ConsentModal />}
    </>
  )
}

export default function App() {
  return (
    <ProveedorConsultas client={queryClient}>
      <BrowserRouter>
        <div className="max-w-md mx-auto relative min-h-dvh">
          <AppLayout />
        </div>
        <FondoBarraEstado />
        <Toaster
          position="top-center"
          toastOptions={{
            style: {
              background: '#1A1530',
              color: '#F0EEF8',
              border: '1px solid #3A3060',
              borderRadius: '12px',
              fontFamily: 'DM Sans, sans-serif',
              fontSize: '14px',
            },
            success: {
              iconTheme: { primary: '#39FF14', secondary: '#0F0B1E' },
            },
            error: {
              iconTheme: { primary: '#FF4444', secondary: '#0F0B1E' },
            },
          }}
        />
      </BrowserRouter>
    </ProveedorConsultas>
  )
}
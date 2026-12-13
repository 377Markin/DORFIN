import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { createQueryClient } from '@/lib/queryClient'
import { motion, AnimatePresence } from 'framer-motion'

import { BottomNav } from '@/components/shared/BottomNav'
import { ProtectedRoute } from '@/components/shared'
import ConsentModal from '@/components/ConsentModal'
import { SincronizadorSeries } from '@/components/shared/SeriesPendientes'
import { ReanudarAlAbrir } from '@/components/shared/EjercicioAMedias'
import { ProveedorConsultas } from '@/components/shared/ProveedorConsultas'
import { BarraAvisos } from '@/components/shared/BarraAvisos'
import { FondoBarraEstado } from '@/components/shared/FondoBarraEstado'
import { Avisos } from '@/components/shared/Avisos'
import { DialogoConfirmacion } from '@/components/shared/DialogoConfirmacion'
import { ProveedorMovimiento } from '@/components/shared/ProveedorMovimiento'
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

      {/* «Sin conexión · datos de hace X» y series pendientes, bajo la barra de estado */}
      <BarraAvisos conSinConexion={!isAuth && !isPublicLegal && isAuthenticated} />

      {/* Series guardadas en el teléfono pendientes de llegar al servidor */}
      <SincronizadorSeries />
      {/* Si iOS cerró la app a mitad de un ejercicio, se vuelve a él (ejercicio-en-curso.md, 4.1) */}
      <ReanudarAlAbrir />
      {/* «La última vez» de todos los ejercicios en el teléfono, para usar la app sin red */}
      {isAuthenticated && <PrecargaSinConexion />}

      {/* Modal de consentimiento legal obligatorio */}
      {showConsent && <ConsentModal />}
    </>
  )
}

export default function App() {
  return (
    <ProveedorConsultas client={queryClient}>
      <ProveedorMovimiento>
        <BrowserRouter>
          <div className="max-w-md mx-auto relative min-h-dvh">
            <AppLayout />
          </div>
          <FondoBarraEstado />
          <Avisos />
          {/* Avisos de confirmación (confirmar(), docs/arquitectura/dialogos-confirmacion.md) */}
          <DialogoConfirmacion />
        </BrowserRouter>
      </ProveedorMovimiento>
    </ProveedorConsultas>
  )
}
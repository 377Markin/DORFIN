import { useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { Home, BarChart2, Plus, BookOpen, User, Sparkles, CalendarPlus, X } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'

const tabs = [
  { to: '/',          icon: Home,      label: 'Inicio'   },
  { to: '/mesociclo', icon: BarChart2, label: 'Ciclo'    },
  { to: '/rutinas',   icon: BookOpen,  label: 'Rutinas'  },
  { to: '/perfil',    icon: User,      label: 'Perfil'   },
]

export function BottomNav() {
  const navigate = useNavigate()
  const [isOpen, setIsOpen] = useState(false) // Controla el menú flotante premium

  const handleAction = (path: string) => {
    setIsOpen(false)
    navigate(path)
  }

  return (
    <>
      <nav className="fixed bottom-0 left-0 right-0 z-50 bg-dorfin-card border-t border-dorfin-border safe-area-pb">
        <div className="flex items-center justify-around px-2 py-2 max-w-md mx-auto">
          {tabs.slice(0, 2).map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.to === '/'}
              className={({ isActive }) => `nav-tab ${isActive ? 'active' : ''}`}
            >
              {({ isActive }) => (
                <>
                  <tab.icon
                    size={22}
                    strokeWidth={isActive ? 2.5 : 1.8}
                    className={isActive ? 'text-dorfin-green' : 'text-dorfin-faint'}
                  />
                  <span className={`text-[10px] font-medium ${isActive ? 'text-dorfin-green' : 'text-dorfin-faint'}`}>
                    {tab.label}
                  </span>
                </>
              )}
            </NavLink>
          ))}

          {/* Botón Flotante Central con Animación de Rotación si está abierto */}
          <motion.button
            whileTap={{ scale: 0.9 }}
            onClick={() => setIsOpen(!isOpen)}
            className="nav-tab relative z-50"
          >
            <motion.div 
              animate={{ rotate: isOpen ? 135 : 0 }}
              className="w-12 h-12 rounded-2xl bg-gradient-green flex items-center justify-center shadow-glow -mt-5"
            >
              <Plus size={22} className="text-dorfin-bg" strokeWidth={2.5} />
            </motion.div>
          </motion.button>

          {tabs.slice(2).map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.to === '/'}
              className={({ isActive }) => `nav-tab ${isActive ? 'active' : ''}`}
            >
              {({ isActive }) => (
                <>
                  <tab.icon
                    size={22}
                    strokeWidth={isActive ? 2.5 : 1.8}
                    className={isActive ? 'text-dorfin-green' : 'text-dorfin-faint'}
                  />
                  <span className={`text-[10px] font-medium ${isActive ? 'text-dorfin-green' : 'text-dorfin-faint'}`}>
                    {tab.label}
                  </span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>

      {/* Menú de Acceso Rápido (Bottom Sheet) */}
      <AnimatePresence>
        {isOpen && (
          <>
            {/* Fondo oscuro traslúcido */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsOpen(false)}
              className="fixed inset-0 bg-[#0f0e17]/70 backdrop-blur-sm z-40"
            />

            {/* Panel de opciones emergente */}
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="fixed bottom-0 left-0 right-0 bg-[#16161a] border-t border-[#24242e] rounded-t-[2rem] p-6 pb-10 z-45 max-w-md mx-auto shadow-2xl"
            >
              <div className="flex items-center justify-between mb-5">
                <h3 className="text-sm font-bold text-[#fffffe] uppercase tracking-wider">Acceso Rápido</h3>
                <button onClick={() => setIsOpen(false)} className="text-[#94a1b2] hover:text-[#fffffe]">
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-3">
                {/* Opción 1: Crear Rutina */}
                <button
                  onClick={() => handleAction('/rutinas?nuevo=1')}
                  className="w-full flex items-center gap-4 p-4 bg-[#24242e]/50 border border-[#24242e] rounded-xl hover:border-[#2cb67d] transition-all duration-200 text-left"
                >
                  <div className="p-2.5 bg-[#2cb67d]/10 text-[#2cb67d] rounded-lg">
                    <CalendarPlus size={20} />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-[#fffffe]">Nueva Rutina</div>
                    <div className="text-xs text-[#94a1b2]">Registra un nuevo día de entrenamiento</div>
                  </div>
                </button>

                {/* Opción 2: Escáner Biomecánico Inteligente */}
                <button
                  onClick={() => handleAction('/ai-analysis')}
                  className="w-full flex items-center gap-4 p-4 bg-[#24242e]/50 border border-[#24242e] rounded-xl hover:border-[#7f5af0] transition-all duration-200 text-left group"
                >
                  <div className="p-2.5 bg-[#7f5af0]/10 text-[#7f5af0] rounded-lg group-hover:bg-[#7f5af0] group-hover:text-[#fffffe] transition-all duration-300">
                    <Sparkles size={20} />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-[#fffffe] flex items-center gap-1.5">
                      Analizar con IA <span className="text-[10px] bg-[#7f5af0]/20 text-[#7f5af0] px-1.5 py-0.5 rounded font-mono uppercase">Premium</span>
                    </div>
                    <div className="text-xs text-[#94a1b2]">Revisión de postura y rango de movimiento</div>
                  </div>
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  )
}
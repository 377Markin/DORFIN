// ═══════════════════════════════════════════════════════════════
// LegalPage.tsx — Centro Legal de DORFIN
// Ruta protegida: /legal
// Accesible desde Perfil → Ajustes → Legal
// ═══════════════════════════════════════════════════════════════
import { useNavigate, Link } from 'react-router-dom'
import { ArrowLeft, FileText, Shield, ChevronRight, CheckCircle2 } from 'lucide-react'
import { useConsentStore } from '@/lib/stores/consentStore'

export default function LegalPage() {
  const navigate = useNavigate()
  const { acceptedAt } = useConsentStore()

  const fechaAceptacion = acceptedAt
    ? new Date(acceptedAt).toLocaleDateString('es-CO', {
        year: 'numeric', month: 'long', day: 'numeric',
        hour: '2-digit', minute: '2-digit',
      })
    : null

  return (
    <div className="min-h-dvh bg-dorfin-bg flex flex-col">

      {/* Header */}
      <div className="flex-none px-4 pt-cabecera-compacta pb-4 flex items-center gap-3 border-b border-dorfin-border/30">
        <button
          onClick={() => navigate(-1)}
          className="w-9 h-9 rounded-xl bg-dorfin-surface border border-dorfin-border flex items-center justify-center"
        >
          <ArrowLeft size={18} className="text-dorfin-muted" />
        </button>
        <div>
          <h1 className="font-display text-xl text-dorfin-text leading-none">CENTRO LEGAL</h1>
          <p className="text-dorfin-faint text-[10px] mt-0.5">DORFIN · Información legal</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-6 space-y-4 pb-nav">

        {/* Estado del consentimiento */}
        {fechaAceptacion && (
          <div className="card p-4 border-dorfin-green/25 bg-dorfin-green/5">
            <div className="flex items-start gap-3">
              <CheckCircle2 size={18} className="text-dorfin-green flex-none mt-0.5" />
              <div>
                <p className="text-dorfin-text text-xs font-semibold mb-0.5">Consentimiento registrado</p>
                <p className="text-dorfin-faint text-[11px] leading-relaxed">
                  Aceptaste los Términos y la Política de Privacidad el{' '}
                  <span className="text-dorfin-muted">{fechaAceptacion}</span>.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Documentos legales */}
        <div>
          <p className="text-dorfin-muted text-[10px] uppercase tracking-widest mb-3">Documentos</p>
          <div className="space-y-2">
            <LegalLink
              to="/terms"
              icon={<FileText size={18} className="text-dorfin-green" />}
              title="Términos y Condiciones"
              subtitle="Uso del servicio, limitaciones y propiedad intelectual"
            />
            <LegalLink
              to="/privacy"
              icon={<Shield size={18} className="text-dorfin-green" />}
              title="Política de Privacidad"
              subtitle="Datos recopilados, finalidad y tus derechos (Ley 1581/2012)"
            />
          </div>
        </div>

        {/* Aviso médico */}
        <div>
          <p className="text-dorfin-muted text-[10px] uppercase tracking-widest mb-3">Aviso médico</p>
          <div className="card p-4 border-orange-400/20 bg-orange-400/5">
            <p className="text-dorfin-faint text-xs leading-relaxed">
              Los cálculos de composición corporal de DORFIN son <strong className="text-dorfin-text">estimaciones
              antropométricas</strong> basadas en modelos científicos validados (US Navy 1986, YMCA 1989,
              Gallagher 2000, entre otros). Tienen un margen de error de ±2-5% y no constituyen
              diagnóstico médico. Consulta siempre a profesionales de la salud para decisiones médicas.
            </p>
          </div>
        </div>

        {/* Versión y contacto */}
        <div>
          <p className="text-dorfin-muted text-[10px] uppercase tracking-widest mb-3">Información</p>
          <div className="card p-4 space-y-2">
            <Row label="Versión" value="2.0.0" />
            <Row label="Desarrollado en" value="Pereira, Colombia" />
            <Row label="Marco legal" value="Ley 1581/2012 · GDPR" />
            <Row label="Contacto legal" value="legal@dorfin.app" isLink />
            <Row label="Privacidad" value="privacidad@dorfin.app" isLink />
          </div>
        </div>

      </div>
    </div>
  )
}

function LegalLink({
  to, icon, title, subtitle,
}: {
  to: string
  icon: React.ReactNode
  title: string
  subtitle: string
}) {
  return (
    <Link
      to={to}
      className="card p-4 flex items-center gap-3 hover:border-dorfin-green/30 transition-colors active:scale-98"
    >
      <div className="w-10 h-10 rounded-xl bg-dorfin-surface border border-dorfin-border flex items-center justify-center flex-none">
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-dorfin-text text-sm font-medium">{title}</p>
        <p className="text-dorfin-faint text-[11px] mt-0.5 leading-tight">{subtitle}</p>
        </div>
        <ChevronRight size={16} className="text-dorfin-faint flex-none" />
    </Link>
    )
}

function Row({
    label, value, isLink = false,
}: {
    label: string
    value: string
    isLink?: boolean
}) {
    return (
    <div className="flex items-center justify-between py-0.5">
        <span className="text-dorfin-faint text-xs">{label}</span>
        {isLink ? (
        <a href={`mailto:${value}`} className="text-dorfin-green text-xs underline">{value}</a>
        ) : (
        <span className="text-dorfin-muted text-xs">{value}</span>
        )}
    </div>
    )
}
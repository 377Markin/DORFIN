// ═══════════════════════════════════════════════════════════════
// PrivacyPage.tsx — Política de Privacidad de DORFIN
// Ruta pública: /privacy
// Última actualización: 2025-06-29
// ═══════════════════════════════════════════════════════════════
import { useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'

const ULTIMA_ACTUALIZACION = '29 de junio de 2025'
const CORREO_CONTACTO       = 'privacidad@dorfin.app'

export default function PrivacyPage() {
  const navigate = useNavigate()
  // navigate(-1) no tiene history cuando la página se abre en pestaña nueva (target="_blank")
  // Fallback seguro: si no hay history, ir a "/"
  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1)
    } else {
      window.close()
    }
  }

  return (
    <div className="min-h-dvh bg-dorfin-bg flex flex-col">

      {/* Header */}
      <div className="flex-none px-4 pt-cabecera-compacta pb-4 flex items-center gap-3 border-b border-dorfin-border/30">
        <button
          onClick={handleBack}
          className="w-9 h-9 rounded-xl bg-dorfin-surface border border-dorfin-border flex items-center justify-center"
        >
          <ArrowLeft size={18} className="text-dorfin-muted" />
        </button>
        <div>
          <h1 className="font-display text-xl text-dorfin-text leading-none">POLÍTICA DE PRIVACIDAD</h1>
          <p className="text-dorfin-faint text-[10px] mt-0.5">Última actualización: {ULTIMA_ACTUALIZACION}</p>
        </div>
      </div>

      {/* Contenido */}
      <div className="flex-1 overflow-y-auto px-5 py-6 space-y-6 pb-16">

        {/* Aviso introductorio */}
        <div className="card p-4 border-dorfin-green/25 bg-dorfin-green/5">
          <p className="text-dorfin-faint text-xs leading-relaxed">
            DORFIN es una aplicación de seguimiento físico personal. Esta Política de Privacidad explica
            qué información recopilamos, cómo la usamos y cómo la protegemos, en cumplimiento con la
            Ley 1581 de 2012 (Habeas Data, Colombia) y las buenas prácticas internacionales del
            Reglamento General de Protección de Datos (RGPD/GDPR).
          </p>
        </div>

        <Section title="1. Responsable del tratamiento">
          <p>DORFIN App — desarrollado por Mahicol Escobar Arteaga.</p>
          <p>Contacto: <a href={`mailto:${CORREO_CONTACTO}`} className="text-dorfin-green underline">{CORREO_CONTACTO}</a></p>
          <p>País de operación: Colombia.</p>
        </Section>

        <Section title="2. Datos que recopilamos">
          <SubSection title="2.1 Datos de cuenta (obligatorios)">
            <ul>
              <Li>Correo electrónico — identificación y comunicaciones</Li>
              <Li>Contraseña — almacenada cifrada con bcrypt (nunca en texto plano)</Li>
              <Li>Nombre o alias — personalización</Li>
            </ul>
          </SubSection>
          <SubSection title="2.2 Datos físicos y de salud (que tú introduces)">
            <ul>
              <Li>Fecha de nacimiento, sexo biológico, altura, peso</Li>
              <Li>Medidas corporales: cuello, cintura, abdomen, cadera, brazos, muslos, pantorrillas, y otras circunferencias opcionales</Li>
              <Li>Historial de mediciones y evolución corporal</Li>
              <Li>Objetivo de entrenamiento (hipertrofia, definición, etc.)</Li>
            </ul>
            <p className="mt-2 text-dorfin-faint text-[11px] leading-relaxed">
              DORFIN no realiza diagnósticos médicos. Los cálculos de composición corporal son estimaciones
              antropométricas basadas en modelos validados en la literatura científica (US Navy, YMCA,
              Gallagher et al.). No sustituyen evaluación profesional.
            </p>
          </SubSection>
          <SubSection title="2.3 Datos de uso (automáticos)">
            <ul>
              <Li>Mesociclos y rutinas de entrenamiento</Li>
              <Li>Registros de series y ejercicios</Li>
              <Li>Marcas personales (PRs)</Li>
            </ul>
          </SubSection>
          <SubSection title="2.4 Datos técnicos">
            <ul>
              <Li>Tokens de sesión (JWT) — almacenados localmente en tu dispositivo</Li>
              <Li>Historial de composición corporal — almacenado localmente y en servidor</Li>
            </ul>
          </SubSection>
        </Section>

        <Section title="3. Finalidad del tratamiento">
          <ul>
            <Li>Crear y gestionar tu cuenta de usuario</Li>
            <Li>Calcular estimaciones de composición corporal (% grasa, masa muscular)</Li>
            <Li>Registrar y mostrar tu progreso físico a lo largo del tiempo</Li>
            <Li>Enviarte códigos de verificación para recuperar tu contraseña</Li>
            <Li>Mejorar la aplicación y corregir errores</Li>
          </ul>
          <p className="mt-3 text-dorfin-faint text-[11px]">
            No utilizamos tus datos para publicidad, no los vendemos a terceros, y no los compartimos
            con empresas de marketing.
          </p>
        </Section>

        <Section title="4. Base legal del tratamiento">
          <ul>
            <Li><strong className="text-dorfin-text">Consentimiento explícito</strong> — otorgado al crear tu cuenta y aceptar esta política</Li>
            <Li><strong className="text-dorfin-text">Ejecución del contrato</strong> — necesario para prestar el servicio</Li>
            <Li><strong className="text-dorfin-text">Interés legítimo</strong> — mejora del servicio y seguridad</Li>
          </ul>
        </Section>

        <Section title="5. Almacenamiento y seguridad">
          <ul>
            <Li>Las contraseñas se almacenan con cifrado bcrypt. Nunca en texto plano</Li>
            <Li>La comunicación entre app y servidor usa HTTPS</Li>
            <Li>Los tokens de sesión se almacenan en el dispositivo y expiran automáticamente</Li>
            <Li>El acceso a los datos está limitado por autenticación JWT con refresco automático</Li>
            <Li>Los datos de composición corporal se almacenan tanto en tu dispositivo (offline) como en nuestro servidor</Li>
          </ul>
        </Section>

        <Section title="6. Compartición de datos con terceros">
          <p>DORFIN utiliza los siguientes servicios para su funcionamiento:</p>
          <ul>
            <Li><strong className="text-dorfin-text">Resend / Gmail SMTP</strong> — envío de correos de recuperación de contraseña</Li>
            <Li><strong className="text-dorfin-text">Wger API</strong> — catálogo de ejercicios (datos no personales)</Li>
          </ul>
          <p className="mt-2 text-dorfin-faint text-[11px]">
            No compartimos tus datos de salud con ningún tercero. No tenemos integraciones publicitarias.
          </p>
        </Section>

        <Section title="7. Retención de datos">
          <ul>
            <Li>Mientras tu cuenta esté activa</Li>
            <Li>Hasta 30 días después de eliminar tu cuenta (período de recuperación)</Li>
            <Li>Pasados 30 días, los datos se eliminan permanentemente</Li>
          </ul>
        </Section>

        <Section title="8. Tus derechos">
          <p>De acuerdo con la Ley 1581 de 2012 y el RGPD, tienes derecho a:</p>
          <ul>
            <Li><strong className="text-dorfin-text">Acceso</strong> — conocer qué datos tuyos tenemos</Li>
            <Li><strong className="text-dorfin-text">Rectificación</strong> — corregir datos inexactos desde tu perfil</Li>
            <Li><strong className="text-dorfin-text">Eliminación (derecho al olvido)</strong> — eliminar tu cuenta y todos tus datos desde Ajustes → Eliminar cuenta</Li>
            <Li><strong className="text-dorfin-text">Portabilidad</strong> — solicitar una exportación de tus datos</Li>
            <Li><strong className="text-dorfin-text">Oposición</strong> — retirar el consentimiento en cualquier momento</Li>
          </ul>
          <p className="mt-2 text-dorfin-faint text-[11px]">
            Para ejercer estos derechos, escríbenos a{' '}
            <a href={`mailto:${CORREO_CONTACTO}`} className="text-dorfin-green underline">{CORREO_CONTACTO}</a>.
            Responderemos en un plazo máximo de 15 días hábiles.
          </p>
        </Section>

        <Section title="9. Datos de menores">
          <p>
            DORFIN no está dirigida a personas menores de 14 años. Si eres menor de 14 años, no uses
            esta aplicación sin supervisión de un adulto responsable. Si tenemos conocimiento de que
            hemos recopilado datos de un menor sin consentimiento parental, los eliminaremos de
            inmediato.
          </p>
        </Section>

        <Section title="10. Cambios en esta política">
          <p>
            Cuando actualicemos esta política, te informaremos mediante una notificación en la aplicación.
            El uso continuado de DORFIN después de los cambios implica la aceptación de la nueva versión.
          </p>
        </Section>

        <Section title="11. Contacto">
          <p>
            Para cualquier pregunta sobre privacidad o ejercicio de tus derechos, escríbenos a:{' '}
            <a href={`mailto:${CORREO_CONTACTO}`} className="text-dorfin-green underline">{CORREO_CONTACTO}</a>
          </p>
        </Section>

        <p className="text-dorfin-faint text-[10px] text-center pt-4 pb-8">
          DORFIN · Versión 2.0 · {ULTIMA_ACTUALIZACION}
        </p>
      </div>
    </div>
  )
}

// ── Helpers de layout ─────────────────────────────────────────
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="text-dorfin-text font-semibold text-sm mb-2 border-b border-dorfin-border/30 pb-1">
        {title}
      </h2>
      <div className="text-dorfin-faint text-xs leading-relaxed space-y-2">{children}</div>
    </div>
  )
}

function SubSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-2">
      <p className="text-dorfin-muted text-[11px] font-medium mb-1">{title}</p>
      <div className="space-y-1">{children}</div>
    </div>
  )
}

function Li({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <span className="text-dorfin-green mt-0.5 flex-none">·</span>
      <span>{children}</span>
    </li>
  )
}
// ═══════════════════════════════════════════════════════════════
// TermsPage.tsx — Términos y Condiciones de DORFIN
// Ruta pública: /terms
// Última actualización: 2025-06-29
// ═══════════════════════════════════════════════════════════════
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, AlertTriangle } from 'lucide-react'

const ULTIMA_ACTUALIZACION = '29 de junio de 2025'
const CORREO_CONTACTO       = 'legal@dorfin.app'

export default function TermsPage() {
  const navigate = useNavigate()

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
          <h1 className="font-display text-xl text-dorfin-text leading-none">TÉRMINOS Y CONDICIONES</h1>
          <p className="text-dorfin-faint text-[10px] mt-0.5">Última actualización: {ULTIMA_ACTUALIZACION}</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-6 space-y-6 pb-16">

        {/* Aviso médico destacado */}
        <div className="card p-4 border-orange-400/30 bg-orange-400/8">
          <div className="flex items-start gap-3">
            <AlertTriangle size={18} className="text-orange-400 mt-0.5 flex-none" />
            <div>
              <p className="text-orange-400 text-xs font-semibold mb-1">Aviso importante — No es asesoría médica</p>
              <p className="text-dorfin-faint text-xs leading-relaxed">
                DORFIN es una herramienta de seguimiento físico personal. Los cálculos de composición
                corporal son <strong className="text-dorfin-text">estimaciones antropométricas</strong>,
                no diagnósticos médicos. No sustituyen la evaluación de un médico, nutricionista
                ni profesional de la salud titulado. Consulta siempre a un profesional antes de
                tomar decisiones sobre tu salud.
              </p>
            </div>
          </div>
        </div>

        <Section title="1. Aceptación de los términos">
          <p>
            Al crear una cuenta y usar DORFIN, aceptas estos Términos y Condiciones en su totalidad.
            Si no estás de acuerdo con alguno de ellos, no debes usar la aplicación.
          </p>
          <p>
            Estos términos constituyen un acuerdo legal entre tú (el usuario) y DORFIN App
            (desarrollado por Mahicol Escobar Arteaga, Colombia).
          </p>
        </Section>

        <Section title="2. Descripción del servicio">
          <p>DORFIN es una aplicación de fitness personal que permite:</p>
          <ul>
            <Li>Registrar y monitorear medidas antropométricas corporales</Li>
            <Li>Estimar composición corporal mediante modelos científicos validados</Li>
            <Li>Planificar y registrar rutinas de entrenamiento (mesociclos)</Li>
            <Li>Hacer seguimiento de marcas personales y progreso físico</Li>
          </ul>
        </Section>

        <Section title="3. Descargo médico y limitación de responsabilidad">
          <SubSection title="3.1 No es un dispositivo médico">
            <p>
              DORFIN <strong className="text-dorfin-text">no es un dispositivo médico</strong> ni una
              herramienta de diagnóstico clínico. No está aprobada por ningún organismo de salud como
              instrumento diagnóstico. Las estimaciones de porcentaje de grasa corporal, masa muscular
              y composición corporal son aproximaciones matemáticas basadas en modelos antropométricos
              publicados (US Navy DoD 1986, YMCA Golding 1989, Gallagher et al. 2000, entre otros) y
              pueden tener un margen de error de ±2-5%.
            </p>
          </SubSection>
          <SubSection title="3.2 Limitación de responsabilidad">
            <p>
              DORFIN y su desarrollador no se hacen responsables de:
            </p>
            <ul>
              <Li>Decisiones de salud, dieta o ejercicio basadas en los resultados de la app</Li>
              <Li>Lesiones derivadas de rutinas de entrenamiento registradas en la app</Li>
              <Li>Imprecisiones en los cálculos derivadas de medidas incorrectamente tomadas por el usuario</Li>
              <Li>Pérdida de datos por fallo del dispositivo o del servicio</Li>
            </ul>
          </SubSection>
          <SubSection title="3.3 Consejo profesional">
            <p>
              Siempre consulta a un médico, nutricionista o entrenador certificado antes de iniciar
              un programa de entrenamiento o cambiar tu alimentación, especialmente si tienes
              condiciones de salud preexistentes.
            </p>
          </SubSection>
        </Section>

        <Section title="4. Uso aceptable">
          <p>Al usar DORFIN te comprometes a:</p>
          <ul>
            <Li>Proporcionar información verídica en tu perfil y medidas</Li>
            <Li>No intentar acceder a cuentas de otros usuarios</Li>
            <Li>No realizar ingeniería inversa ni intentar vulnerar la seguridad de la aplicación</Li>
            <Li>No usar la aplicación para fines ilegales</Li>
            <Li>No introducir datos de terceros sin su consentimiento</Li>
          </ul>
        </Section>

        <Section title="5. Cuenta de usuario">
          <ul>
            <Li>Eres responsable de mantener la confidencialidad de tu contraseña</Li>
            <Li>Debes notificarnos inmediatamente si sospechas acceso no autorizado a tu cuenta</Li>
            <Li>Puedes eliminar tu cuenta en cualquier momento desde Ajustes → Eliminar cuenta</Li>
            <Li>La eliminación es permanente — tus datos se borrarán tras un período de 30 días</Li>
          </ul>
        </Section>

        <Section title="6. Propiedad intelectual">
          <p>
            Todos los derechos sobre DORFIN —incluyendo el nombre, la marca, el diseño visual,
            el mascot (personaje DORFIN), el código fuente, los algoritmos de composición corporal
            propietarios (Modelo DORFIN v2) y el contenido— son propiedad de DORFIN App y están
            protegidos por las leyes de propiedad intelectual colombianas e internacionales.
          </p>
          <p>
            No puedes reproducir, distribuir, modificar ni crear obras derivadas del contenido de
            DORFIN sin autorización expresa y por escrito.
          </p>
        </Section>

        <Section title="7. Disponibilidad del servicio">
          <p>
            DORFIN se esfuerza por mantener el servicio disponible 24/7, pero no garantiza
            disponibilidad ininterrumpida. Podemos suspender el servicio temporalmente por
            mantenimiento, actualizaciones o causas fuera de nuestro control, sin que esto
            genere derecho a compensación.
          </p>
        </Section>

        <Section title="8. Modificaciones de los términos">
          <p>
            Nos reservamos el derecho de modificar estos términos en cualquier momento. Los cambios
            significativos serán notificados en la aplicación. El uso continuado después de los
            cambios implica aceptación de los nuevos términos.
          </p>
        </Section>

        <Section title="9. Ley aplicable y jurisdicción">
          <p>
            Estos términos se rigen por las leyes de la República de Colombia. Para cualquier
            disputa, las partes se someten a la jurisdicción de los tribunales de Pereira,
            Risaralda, Colombia, salvo disposición contraria aplicable.
          </p>
        </Section>

        <Section title="10. Contacto">
          <p>
            Para consultas legales o sobre estos términos:{' '}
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
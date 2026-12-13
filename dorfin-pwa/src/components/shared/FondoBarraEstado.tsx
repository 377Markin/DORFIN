/**
 * Banda opaca bajo la barra de estado de iOS (docs/arquitectura/visibilidad-movil.md, 3.1).
 *
 * Con apple-mobile-web-app-status-bar-style = black-translucent la web se pinta debajo de la
 * hora y la batería. Sin esta banda, el contenido que sube al hacer scroll se cruza con ellas.
 * Alto = zona segura superior (0 en navegadores sin zona segura). Por encima de páginas,
 * barra inferior y BarraAvisos (z-50/55); por debajo de hojas y modales (z-60+) y avisos.
 */
export function FondoBarraEstado() {
  return (
    <div
      aria-hidden="true"
      data-testid="fondo-barra-estado"
      className="fixed top-0 left-0 right-0 z-[56] h-[env(safe-area-inset-top)] bg-dorfin-bg pointer-events-none"
    />
  )
}

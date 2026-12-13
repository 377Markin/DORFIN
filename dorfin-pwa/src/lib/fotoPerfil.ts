/**
 * Foto de perfil (docs/arquitectura/perfil.md, 2 y 6).
 *
 * Se guarda como data URL en users.foto_url: el teléfono recorta el cuadrado central, lo
 * reduce a 256 × 256 y lo exporta en JPEG de como mucho 150 KB (la API valida lo mismo).
 */

export const LADO_FOTO = 256
/** Caracteres de la data URL completa; el mismo límite que la API (app/utils/foto_perfil.py). */
export const LIMITE_FOTO = 150 * 1024
const CALIDADES = [0.85, 0.7, 0.55, 0.4]

/** La foto que se puede mostrar, o null. Una foto_url antigua (ruta /static/… del disco de
 * Render, que ya no existe) o cualquier otra cosa que no sea una data URL de imagen = sin foto. */
export function fotoVisible(url: string | null | undefined): string | null {
  return url && /^data:image\/(jpeg|png|webp);base64,/.test(url) ? url : null
}

function cargarImagen(archivo: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(archivo)
  return new Promise<HTMLImageElement>((resolver, rechazar) => {
    const img = new Image()
    img.onload = () => resolver(img)
    img.onerror = () => rechazar(new Error('No se pudo leer la imagen'))
    img.src = url
  }).finally(() => URL.revokeObjectURL(url))
}

/** Recorta el cuadrado central de la imagen elegida y lo devuelve como data URL JPEG
 * de LADO_FOTO × LADO_FOTO y como mucho LIMITE_FOTO caracteres. */
export async function prepararFoto(archivo: File): Promise<string> {
  const img = await cargarImagen(archivo)
  const ancho = img.naturalWidth, alto = img.naturalHeight
  const lado = Math.min(ancho, alto)
  if (!lado) throw new Error('No se pudo leer la imagen')

  const lienzo = document.createElement('canvas')
  lienzo.width = LADO_FOTO
  lienzo.height = LADO_FOTO
  const ctx = lienzo.getContext('2d')
  if (!ctx) throw new Error('No se pudo preparar la imagen')
  ctx.drawImage(img, (ancho - lado) / 2, (alto - lado) / 2, lado, lado, 0, 0, LADO_FOTO, LADO_FOTO)

  for (const calidad of CALIDADES) {
    const foto = lienzo.toDataURL('image/jpeg', calidad)
    // Un navegador sin JPEG devolvería PNG: mejor fallar que enviar algo distinto.
    if (foto.startsWith('data:image/jpeg;base64,') && foto.length <= LIMITE_FOTO) return foto
  }
  throw new Error('La foto ocupa demasiado')
}

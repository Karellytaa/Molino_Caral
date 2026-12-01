export interface BorradorLocal<T> {
  clave: string;
  etiqueta: string;
  datos: T;
  guardado_en: string;
}

const PREFIJO_BORRADOR = 'caral_erp_borrador_v1';
const PREFIJO_PENDIENTE = 'caral_erp_envio_pendiente_v1';

function claveFinal(prefijo: string, clave: string): string {
  return `${prefijo}:${clave}`;
}

export function leerBorradorLocal<T>(clave: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(claveFinal(PREFIJO_BORRADOR, clave));
    if (!raw) return fallback;
    const borrador = JSON.parse(raw) as BorradorLocal<T>;
    return borrador.datos ?? fallback;
  } catch {
    return fallback;
  }
}

export function guardarBorradorLocal<T>(clave: string, etiqueta: string, datos: T): void {
  try {
    const borrador: BorradorLocal<T> = {
      clave,
      etiqueta,
      datos,
      guardado_en: new Date().toISOString(),
    };
    localStorage.setItem(claveFinal(PREFIJO_BORRADOR, clave), JSON.stringify(borrador));
  } catch {
    // El formulario sigue disponible aunque el navegador restrinja el almacenamiento.
  }
}

export function eliminarBorradorLocal(clave: string): void {
  try {
    localStorage.removeItem(claveFinal(PREFIJO_BORRADOR, clave));
  } catch {
    // No es necesario bloquear el flujo si el borrador ya no puede eliminarse.
  }
}

export function guardarEnvioPendiente<T>(clave: string, etiqueta: string, datos: T): void {
  try {
    const envio: BorradorLocal<T> = {
      clave,
      etiqueta,
      datos,
      guardado_en: new Date().toISOString(),
    };
    localStorage.setItem(claveFinal(PREFIJO_PENDIENTE, clave), JSON.stringify(envio));
  } catch {
    // El borrador normal conserva los datos aun si falla la cola de reintentos.
  }
}

export function leerEnvioPendiente<T>(clave: string): BorradorLocal<T> | null {
  try {
    const raw = localStorage.getItem(claveFinal(PREFIJO_PENDIENTE, clave));
    return raw ? JSON.parse(raw) as BorradorLocal<T> : null;
  } catch {
    return null;
  }
}

export function eliminarEnvioPendiente(clave: string): void {
  try {
    localStorage.removeItem(claveFinal(PREFIJO_PENDIENTE, clave));
  } catch {
    // No es necesario bloquear el flujo si el borrado falla.
  }
}

export function esFalloDeConexion(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (!(err instanceof Error)) return false;
  const mensaje = err.message.toLowerCase();
  return /network|fetch|conexión|conexion|internet|timeout|failed to fetch|load failed|offline/.test(mensaje);
}

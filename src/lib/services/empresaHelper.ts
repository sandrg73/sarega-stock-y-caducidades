import { configuracionRepository } from '@/db/repositories';

/**
 * Obtiene el ID de la empresa actual desde la configuración.
 * Si no hay empresa configurada, devuelve null.
 */
export async function getCurrentEmpresaId(): Promise<string | null> {
  try {
    const empresaId = await configuracionRepository.getEmpresaDefault();
    return empresaId || null;
  } catch {
    return null;
  }
}

/**
 * Obtiene el ID de la empresa actual de forma síncrona (desde localStorage cache).
 * Útil para casos donde no se puede usar async/await.
 * NOTA: Esta función requiere que la empresa se haya cargado previamente.
 */
export function getCurrentEmpresaIdSync(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const cached = localStorage.getItem('sarega_empresa_default');
    return cached || null;
  } catch {
    return null;
  }
}

/**
 * Establece la empresa actual por defecto.
 */
export async function setCurrentEmpresaId(empresaId: string): Promise<void> {
  await configuracionRepository.setEmpresaDefault(empresaId);
  // Cache en localStorage para acceso síncrono rápido
  if (typeof window !== 'undefined') {
    localStorage.setItem('sarega_empresa_default', empresaId);
  }
}

/**
 * Verifica si hay una empresa configurada.
 */
export async function hasEmpresaConfigured(): Promise<boolean> {
  const empresaId = await getCurrentEmpresaId();
  return !!empresaId;
}
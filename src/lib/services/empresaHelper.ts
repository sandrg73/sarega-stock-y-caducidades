import { getDB } from '@/db/connection';
import { configuracionRepository } from '@/db/repositories';

const CLAVE = 'sarega_ambito';
type Seleccion = { empresaId: string; establecimientoId: string };
let seleccion: Seleccion | undefined;

function leerSeleccion(): Seleccion | undefined {
  if (seleccion) return seleccion;
  try { return JSON.parse(sessionStorage.getItem(CLAVE) ?? 'null') ?? undefined; }
  catch { return undefined; }
}

export function guardarAmbito(empresaId: string, establecimientoId: string) {
  seleccion = { empresaId, establecimientoId };
  try { sessionStorage.setItem(CLAVE, JSON.stringify(seleccion)); } catch { /* La selección sigue disponible en esta pestaña. */ }
}

export async function leerAmbito() {
  const preferencia = leerSeleccion();
  const db = await getDB();
  const [registros, legado] = await Promise.all([db.getAll('empresas'), preferencia ? undefined : configuracionRepository.getEmpresaDefault()]);
  const empresas = registros.filter(e => e.activa && !e.deletedAt).sort((a,b) => a.nombre.localeCompare(b.nombre, 'es'));
  const empresa = preferencia ? empresas.find(e => e.id === preferencia.empresaId) : empresas.find(e => e.id === legado?.replace(/^"|"$/g, '')) ?? empresas[0];
  const establecimientos = empresa ? (await db.getAllFromIndex('establecimientos', 'by-empresa', empresa.id)).filter(e => e.activo && !e.deletedAt).sort((a,b) => a.nombre.localeCompare(b.nombre, 'es')) : [];
  const id = preferencia?.empresaId === empresa?.id ? preferencia?.establecimientoId : undefined;
  const establecimiento = establecimientos.find(e => e.id === id);
  const sedeNoDisponible = !!id && !establecimiento;
  return { empresas, empresa, establecimientos, establecimiento, sedeNoDisponible };
}

export async function ambitoInventario() {
  const { empresa, establecimientos, establecimiento, sedeNoDisponible } = await leerAmbito();
  const ids = new Set(sedeNoDisponible ? [] : establecimiento ? [establecimiento.id] : establecimientos.map(e => e.id));
  const incluye = (r: { empresaId: string; establecimientoId: string }) => r.empresaId === empresa?.id && ids.has(r.establecimientoId);
  return { empresa, establecimientos: establecimientos.filter(e => ids.has(e.id)), incluye };
}

export async function getCurrentEmpresaId(): Promise<string | null> {
  return (await leerAmbito()).empresa?.id ?? null;
}

export function getCurrentEmpresaIdSync(): string | null {
  return leerSeleccion()?.empresaId ?? null;
}

export async function setCurrentEmpresaId(empresaId: string): Promise<void> {
  guardarAmbito(empresaId, '');
}

export async function hasEmpresaConfigured(): Promise<boolean> {
  return !!await getCurrentEmpresaId();
}

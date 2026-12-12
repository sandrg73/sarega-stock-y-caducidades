import { getDB } from '@/db/connection';
import type { Almacen, Empresa, Establecimiento } from '@/db/schema';
import { ubicacionValida } from '@/lib/ubicacionLote';
import { ambitoInventario } from './empresaHelper';

export type DatosEmpresa = Pick<Empresa, 'razonSocial' | 'nombreComercial' | 'cif' | 'direccion' | 'registroSanitario' | 'responsable' | 'telefono' | 'email' | 'logo'>;
export type DatosSede = Pick<Establecimiento, 'nombre' | 'direccion' | 'registroSanitario' | 'responsable' | 'telefono' | 'email' | 'almacenes'>;
export const CAMBIO_ORGANIZACION = 'sarega:organizacion';

export async function guardarEmpresa(datos: DatosEmpresa, id?: string) {
  const razonSocial = datos.razonSocial?.trim(), cif = datos.cif.trim().toUpperCase();
  if (!razonSocial || !cif) throw new Error('Indica la razón social y el CIF/NIF.');
  const db = await getDB();
  const tx = db.transaction('empresas', 'readwrite');
  const registros = await tx.store.getAll();
  const anterior = registros.find(e => e.id === id && !e.deletedAt);
  if (id && !anterior) throw new Error('No se encontró la empresa.');
  const normalizar = (valor: string) => valor.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!normalizar(cif) || registros.some(e => !e.deletedAt && e.id !== id && normalizar(e.cif ?? '') === normalizar(cif))) throw new Error('El CIF/NIF no es válido o ya está registrado.');
  const ahora = new Date().toISOString();
  const empresa: Empresa = { ...anterior, ...datos, razonSocial, cif, nombre: datos.nombreComercial?.trim() || razonSocial, id: anterior?.id ?? crypto.randomUUID(), activa: anterior?.activa ?? true, createdAt: anterior?.createdAt ?? ahora, updatedAt: ahora };
  await Promise.all([tx.store.put(empresa), tx.done]);
  return empresa;
}

function validarNombres<T extends { nombre: string }>(lista: T[]) {
  const vistos = new Set<string>();
  return lista.map(item => {
    const nombre = item.nombre.trim(), clave = nombre.toLocaleLowerCase('es');
    if (!nombre || vistos.has(clave)) throw new Error('Los almacenes y las zonas de cada almacén deben tener nombres distintos y no vacíos.');
    vistos.add(clave);
    return { ...item, nombre };
  });
}

export async function guardarSede(empresaId: string, datos: DatosSede, id?: string) {
  const nombre = datos.nombre.trim();
  if (!nombre) throw new Error('Indica el nombre del establecimiento.');
  const almacenes: Almacen[] = validarNombres(datos.almacenes ?? []).map(a => ({ ...a, zonas: validarNombres(a.zonas) }));
  const db = await getDB();
  const tx = db.transaction(['empresas', 'establecimientos', 'lotes'] as const, 'readwrite');
  const store = tx.objectStore('establecimientos');
  const [empresa, sedes, lotes] = await Promise.all([
    tx.objectStore('empresas').get(empresaId), store.index('by-empresa').getAll(empresaId),
    id ? tx.objectStore('lotes').index('by-establecimiento').getAll(id) : [],
  ]);
  for (const lote of lotes) {
    if (lote.empresaId !== empresaId || lote.deletedAt || !lote.almacenId) continue;
    const anterior = sedes.find(s => s.id === id)?.almacenes ?? [];
    if (ubicacionValida(lote, anterior) && !ubicacionValida(lote, almacenes)) {
      throw new Error('No se puede quitar un almacén o zona asignados a un lote. Reasigna el lote antes de guardar.');
    }
  }
  if (!empresa?.activa || empresa.deletedAt) throw new Error('Selecciona una empresa activa.');
  const anterior = sedes.find(e => e.id === id && !e.deletedAt);
  if (id && !anterior) throw new Error('Ese establecimiento no pertenece a la empresa.');
  if (sedes.some(e => !e.deletedAt && e.id !== id && e.nombre.trim().toLocaleLowerCase('es') === nombre.toLocaleLowerCase('es'))) throw new Error('Ya existe un establecimiento con ese nombre en la empresa.');
  const ahora = new Date().toISOString();
  const sede: Establecimiento = { ...anterior, ...datos, nombre, almacenes, empresaId, id: anterior?.id ?? crypto.randomUUID(), activo: anterior?.activo ?? true, createdAt: anterior?.createdAt ?? ahora, updatedAt: ahora };
  await Promise.all([store.put(sede), tx.done]);
  return sede;
}

export async function crearUbicacion(sede: Pick<Establecimiento, 'id' | 'empresaId'>, nombre: string, almacenId?: string) {
  const { incluye } = await ambitoInventario();
  if (!incluye({ empresaId: sede.empresaId, establecimientoId: sede.id })) throw new Error('El establecimiento no pertenece al ámbito actual.');
  const nuevo = { id: crypto.randomUUID(), nombre: nombre.trim() };
  if (!nuevo.nombre) throw new Error('Escribe un nombre antes de crear la ubicación.');
  const db = await getDB();
  const tx = db.transaction('establecimientos', 'readwrite');
  const actual = await tx.store.get(sede.id);
  if (!actual?.activo || actual.deletedAt || actual.empresaId !== sede.empresaId) throw new Error('El establecimiento ya no está disponible.');
  const almacenes = actual.almacenes ?? [];
  const almacen = almacenes.find(a => a.id === almacenId);
  if (almacenId && !almacen) throw new Error('El almacén ya no está disponible.');
  const existentes = almacen ? almacen.zonas : almacenes;
  if (existentes.some(item => item.nombre.trim().toLocaleLowerCase('es') === nuevo.nombre.toLocaleLowerCase('es'))) {
    throw new Error(almacen ? 'Ya existe una zona con ese nombre en este almacén.' : 'Ya existe un almacén con ese nombre en este establecimiento.');
  }
  const actualizado = { ...actual, updatedAt: new Date().toISOString(), almacenes: almacen
    ? almacenes.map(a => a.id === almacen.id ? { ...a, zonas: [...a.zonas, nuevo] } : a)
    : [...almacenes, { ...nuevo, zonas: [] }] };
  await Promise.all([tx.store.put(actualizado), tx.done]);
  return { sede: actualizado, id: nuevo.id };
}
